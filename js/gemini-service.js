/**
 * 廣合木業｜Gemini Flash 進料單極速視覺辨識服務
 * 支援自動查詢 API Key 可用模型、404 自動切換最佳 Flash 模型、與 thinkingConfig 相容降級。
 */
(function (global) {
  'use strict';

  var API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/';
  var API_MODELS_BASE = API_ROOT + 'models/';

  var EXTRACTION_PROMPT = [
    '你是台灣木業公司「廣合木業有限公司」的資深進料單／送貨單辨識專家。',
    '請仔細辨識這張進料單（含印刷與手寫繁體中文／英數字），並嚴格輸出 JSON。',
    '',
    '【欄位擷取規則】',
    '1. vendorName（廠商名稱）：',
    '   - 擷取單據最上方抬頭印製或蓋章的「出貨廠商名稱」（例如：榮廷工業社）。',
    '   - 絕對不要填客戶名稱「廣合」或「廣合木業」。',
    '2. receiptDate（收貨日期）：',
    '   - 擷取單據上的日期，分別填入 year、month、day（純數字字串，例如 115、9、30）。',
    '   - 台灣手寫單常為民國年（如 114、115），請照實擷取；若無日期則留空字串。',
    '3. items（進料明細陣列）：',
    '   - 每一行有填寫貨品的明細輸出一筆，忽略空白行、劃掉空白的斜線、合計列、單價與總價、以及底部簽收人姓名（例如「陳相光」）。',
    '   - category（品名）必須且只能從以下三類擇一自動判斷：',
    '     • "釘子"：氣動釘、捲釘、排釘、碼釘、蚊釘、鐵釘、鋼釘、螺絲等五金緊固件；常見型號前綴如 FC、FS、CN、ST、F、N、T、J、K（例：FC38、FS51、CN55、CN70）；單位常為箱、盒、捲、支、公斤；或出貨廠商為工業社／五金／製釘廠。',
    '     • "合板"：夾板、合板、木心板、OSB、密底板、塑合板；常見規格含「分」（如 3分、4分、6分）、厚度 mm（9mm、12mm、15mm、18mm）或板面尺寸 4*8、3*6、4×8；單位常為片、張、件、棧板。',
    '     • "木料"：原木、角材、板材、棧板料、枕木、松木、杉木、柳安、雜木等實木料；常見三維尺寸（長×寬×厚）或尺吋標示；單位常為才、支、根、塊、束、M3。',
    '   - spec（規格）：保留單據上填寫的型號或尺寸規格（例如 FC38、FS51、4*8*12mm、3.5*3.5*120）。若單據品名欄直接寫規格型號，請放入 spec。',
    '   - quantity（數量）：完整保留數量與單位（例如 6箱、10箱、50支、20片）。',
    '   - confidence：若筆跡清晰無疑問填 "high"，略有模糊填 "medium"，難以辨認填 "low"。'
  ].join('\n');

  var RESPONSE_SCHEMA = {
    type: 'OBJECT',
    properties: {
      vendorName: { type: 'STRING' },
      receiptDate: {
        type: 'OBJECT',
        properties: {
          year: { type: 'STRING' },
          month: { type: 'STRING' },
          day: { type: 'STRING' }
        },
        required: ['year', 'month', 'day']
      },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            category: {
              type: 'STRING',
              enum: ['木料', '釘子', '合板']
            },
            spec: { type: 'STRING' },
            quantity: { type: 'STRING' },
            confidence: {
              type: 'STRING',
              enum: ['high', 'medium', 'low']
            }
          },
          required: ['category', 'spec', 'quantity', 'confidence']
        }
      }
    },
    required: ['vendorName', 'receiptDate', 'items']
  };

  var EXCLUDED_KEYWORDS = [
    'embedding',
    'aqa',
    'imagen',
    'veo',
    'tts',
    'audio',
    'image-generation',
    'image-preview',
    'robotics',
    'computer-use',
    'deep-research',
    'lyria',
    'live',
    'native-audio'
  ];

  function extractErrorDetail(bodyText) {
    if (!bodyText) return '';
    try {
      var parsed = JSON.parse(bodyText);
      if (parsed && parsed.error && parsed.error.message) {
        return String(parsed.error.message);
      }
    } catch (e) {
      // ignore
    }
    return String(bodyText).slice(0, 180);
  }

  function buildFriendlyError(status, bodyText) {
    var detail = extractErrorDetail(bodyText);
    if (status === 400) {
      if (detail && /API.?KEY/i.test(detail)) {
        return 'Gemini API Key 無效，請到「設定 API Key」檢查是否有多餘空白或貼錯。';
      }
      return '請求參數錯誤（400）：' + (detail || '請檢查圖片或更換模型重試。');
    }
    if (status === 401 || status === 403) {
      return 'API Key 權限無效或未啟用 Gemini API（' + status + '）：' + (detail || '請確認金鑰是否有效。');
    }
    if (status === 404) {
      return '找不到模型（404）：' + (detail || '請點擊「重新讀取可用模型」改選可用模型。');
    }
    if (status === 429) {
      if (detail && /limit:\s*0/i.test(detail)) {
        return '此模型在免費方案額度為 0（429），正在改試其他有免費額度的模型：' + detail;
      }
      var retryMatch = detail && detail.match(/retry in\s+([\d.]+s)/i);
      var retryHint = retryMatch ? '（建議等待 ' + retryMatch[1] + '）' : '';
      return '已達 API 免費速率上限（429）' + retryHint + (detail ? '：' + detail : '，請稍候幾秒後再試。');
    }
    if (status >= 500) {
      return 'Google AI 伺服器暫時忙碌（' + status + '）' + (detail ? '：' + detail : '，請稍後或改選清單中的其他 Flash-Lite 模型重試。');
    }
    return '辨識失敗（HTTP ' + status + '）' + (detail ? '：' + detail : '');
  }

  function isApiKeyError(err) {
    var txt = (err && (err.rawBody || err.message)) || '';
    return /API.?KEY/i.test(txt);
  }

  function isRetryableModelError(err) {
    if (!err) return false;
    if (err.name === 'AbortError' || err.isTimeout) return true;
    if (!err.httpStatus) return false;
    var s = err.httpStatus;
    if (s === 400 && !isApiKeyError(err)) return true;
    return s === 404 || s === 429 || s === 500 || s === 502 || s === 503 || s === 504;
  }

  function uniqueCandidateList(preferredId, models, maxCount) {
    var list = [];
    if (preferredId && preferredId !== 'auto') {
      list.push(preferredId);
    }
    if (Array.isArray(models)) {
      for (var i = 0; i < models.length; i++) {
        var id = models[i] && models[i].id;
        if (id && list.indexOf(id) === -1) {
          list.push(id);
        }
      }
    }
    return list.slice(0, maxCount || 4);
  }

  function tryModelsSequentially(candidateIds, runnerFn) {
    var index = 0;
    var tried = [];
    var lastError = null;

    function next() {
      if (index >= candidateIds.length) {
        if (lastError && tried.length > 0) {
          lastError.message = lastError.message + '（已自動嘗試：' + tried.join(' → ') + '）';
        }
        return Promise.reject(lastError || new Error('無可用模型'));
      }

      var currentId = candidateIds[index++];
      tried.push(currentId);

      return runnerFn(currentId).then(
        function (result) {
          return { modelId: currentId, result: result };
        },
        function (err) {
          lastError = err;
          if (isRetryableModelError(err)) {
            if (index < candidateIds.length) {
              return next();
            }
            if (tried.length > 0) {
              err.message = err.message + '（已自動嘗試：' + tried.join(' → ') + '）';
            }
          }
          throw err;
        }
      );
    }

    return next();
  }

  /**
   * 並發測試多個候選模型，誰第一個成功就立刻回傳（大幅閃避 503 塞車模型）
   */
  function raceFirstWorkingModel(candidateIds, runnerFn) {
    return new Promise(function (resolve, reject) {
      if (!candidateIds || candidateIds.length === 0) {
        reject(new Error('無可用模型'));
        return;
      }
      var settled = false;
      var failedCount = 0;
      var errors = [];

      candidateIds.forEach(function (modelId) {
        runnerFn(modelId).then(
          function (result) {
            if (!settled) {
              settled = true;
              resolve({ modelId: modelId, result: result });
            }
          },
          function (err) {
            failedCount++;
            errors.push(modelId + ': ' + (err && err.httpStatus ? err.httpStatus : 'ERR'));
            if (!settled && failedCount === candidateIds.length) {
              var msg = (err && err.message ? err.message : '所有模型皆忙碌') + '（已同時測試：' + errors.join('、') + '）';
              reject(new Error(msg));
            }
          }
        );
      });
    });
  }

  function scoreModelForFastOCR(id) {
    var lower = id.toLowerCase();
    var score = 0;

    // 優先選取最新穩定 Flash 家族
    if (lower === 'gemini-flash-latest') score += 900;
    if (lower.indexOf('flash') !== -1) score += 500;
    if (lower.indexOf('flash-lite') !== -1) score -= 15; // Flash-Lite 穩定度高且極速，僅微調略低於同代 Flash

    // 解析版本號（如 gemini-3.8-flash -> 3.8, gemini-2.5-flash -> 2.5）
    var verMatch = lower.match(/gemini-(\d+(?:\.\d+)?)/);
    if (verMatch) {
      score += parseFloat(verMatch[1]) * 100;
    }

    // 大幅偏好正式穩定版，避免免費額度容易 503 的 preview / exp 模型排在第一位
    if (lower.indexOf('preview') !== -1) score -= 180;
    if (lower.indexOf('exp') !== -1) score -= 220;
    if (/\d{2}-\d{2}$/.test(lower) || /-\d{3}$/.test(lower)) score -= 25;
    if (lower.indexOf('thinking') !== -1) score -= 200;
    if (lower.indexOf('pro') !== -1 && lower.indexOf('flash') === -1) score -= 120;

    return score;
  }

  /**
   * 查詢此 API Key 實際支援 generateContent 的 Gemini 模型清單
   */
  function listAvailableModels(apiKey) {
    var key = (apiKey || '').trim();
    if (!key) {
      return Promise.reject(new Error('請先輸入 Gemini API Key'));
    }

    var url = API_ROOT + 'models?pageSize=100';
    return fetch(url, {
      method: 'GET',
      headers: {
        'x-goog-api-key': key
      }
    })
      .then(function (res) {
        if (!res.ok) {
          return res.text().then(function (txt) {
            throw new Error(buildFriendlyError(res.status, txt));
          });
        }
        return res.json();
      })
      .then(function (data) {
        var rawList = Array.isArray(data && data.models) ? data.models : [];
        var filtered = rawList
          .filter(function (m) {
            if (!m || !m.name) return false;
            var methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
            if (methods.indexOf('generateContent') === -1) return false;
            var id = m.name.replace(/^models\//, '').toLowerCase();
            if (id.indexOf('gemini-') !== 0) return false;
            for (var i = 0; i < EXCLUDED_KEYWORDS.length; i++) {
              if (id.indexOf(EXCLUDED_KEYWORDS[i]) !== -1) return false;
            }
            return true;
          })
          .map(function (m) {
            var id = m.name.replace(/^models\//, '');
            return {
              id: id,
              displayName: m.displayName || id,
              score: scoreModelForFastOCR(id)
            };
          });

        filtered.sort(function (a, b) {
          return b.score - a.score;
        });

        var models = filtered.map(function (item) {
          return { id: item.id, displayName: item.displayName };
        });

        if (models.length === 0) {
          throw new Error('此 API Key 查無可用的 Gemini 視覺模型，請確認 Google AI Studio 專案權限。');
        }

        return {
          models: models,
          recommendedId: models[0].id
        };
      })
      .catch(function (err) {
        if (err && err.message === 'Failed to fetch') {
          throw new Error('無法連線至 Google Gemini API，請確認網路連線是否正常。');
        }
        throw err;
      });
  }

  function cleanDigits(val) {
    if (val === null || val === undefined) return '';
    var digits = String(val).replace(/[^\d]/g, '');
    if (!digits) return '';
    return String(parseInt(digits, 10));
  }

  function normalizeDate(rawDate, dateMode) {
    var d = rawDate || {};
    var year = cleanDigits(d.year);
    var month = cleanDigits(d.month);
    var day = cleanDigits(d.day);

    if (dateMode === 'roc' && year) {
      var numYear = parseInt(year, 10);
      if (numYear >= 1912) {
        year = String(numYear - 1911);
      }
    }

    return { year: year, month: month, day: day };
  }

  function sanitizeCategory(cat) {
    var allowed = ['木料', '釘子', '合板'];
    if (allowed.indexOf(cat) !== -1) return cat;
    var text = String(cat || '');
    if (text.indexOf('釘') !== -1) return '釘子';
    if (text.indexOf('合板') !== -1 || text.indexOf('夾板') !== -1) return '合板';
    if (text.indexOf('木') !== -1) return '木料';
    return '木料';
  }

  function postGenerateContent(apiKey, modelId, payload, timeoutMs) {
    var url = API_MODELS_BASE + encodeURIComponent(modelId) + ':generateContent';
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeoutId = controller
      ? setTimeout(function () {
          controller.abort();
        }, timeoutMs || 18000)
      : null;

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined
    })
      .then(function (res) {
        if (!res.ok) {
          return res.text().then(function (txt) {
            var err = new Error(buildFriendlyError(res.status, txt));
            err.httpStatus = res.status;
            err.rawBody = txt;
            throw err;
          });
        }
        return res.json();
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') {
          var timeoutErr = new Error('模型回應逾時（超過 ' + Math.round((timeoutMs || 18000) / 1000) + ' 秒），已自動嘗試其他更快的模型。');
          timeoutErr.name = 'AbortError';
          timeoutErr.isTimeout = true;
          throw timeoutErr;
        }
        throw err;
      })
      .finally(function () {
        if (timeoutId) clearTimeout(timeoutId);
      });
  }

  function buildExtractionPayload(base64Image, mimeType, includeThinkingBudgetZero) {
    var genConfig = {
      temperature: 0.1,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA
    };
    if (includeThinkingBudgetZero) {
      genConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    return {
      contents: [
        {
          role: 'user',
          parts: [
            { text: EXTRACTION_PROMPT },
            {
              inlineData: {
                mimeType: mimeType,
                data: base64Image
              }
            }
          ]
        }
      ],
      generationConfig: genConfig
    };
  }

  function invokeWithCompatFallback(apiKey, modelId, base64Image, mimeType) {
    var payloadWithThinkingOff = buildExtractionPayload(base64Image, mimeType, true);
    return postGenerateContent(apiKey, modelId, payloadWithThinkingOff, 18000).catch(function (err) {
      // 任何非 API Key 錯誤的 400，皆先移除 thinkingConfig 用標準相容格式重試一次
      if (err && err.httpStatus === 400 && !isApiKeyError(err)) {
        var plainPayload = buildExtractionPayload(base64Image, mimeType, false);
        return postGenerateContent(apiKey, modelId, plainPayload, 18000);
      }
      throw err;
    });
  }

  function parseExtractionResponse(data, dateMode, apiMs, resolvedModel, availableModels) {
    var candidate = data && data.candidates && data.candidates[0];
    var parts = candidate && candidate.content && candidate.content.parts;
    var rawText = '';

    if (Array.isArray(parts)) {
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].text && !parts[i].thought) {
          rawText += parts[i].text;
        }
      }
    }

    if (!rawText) {
      throw new Error('AI 未回傳有效資料，請確認照片是否清晰並重試。');
    }

    var parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      var cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    }

    var items = Array.isArray(parsed.items)
      ? parsed.items
          .filter(function (item) {
            return item && (item.spec || item.quantity);
          })
          .map(function (item) {
            return {
              category: sanitizeCategory(item.category),
              spec: String(item.spec || '').trim(),
              quantity: String(item.quantity || '').trim(),
              confidence: item.confidence || 'high'
            };
          })
      : [];

    return {
      vendorName: String(parsed.vendorName || '').trim(),
      receiptDate: normalizeDate(parsed.receiptDate, dateMode),
      items: items,
      apiDurationMs: apiMs,
      resolvedModel: resolvedModel,
      availableModels: availableModels || null
    };
  }

  /**
   * 呼叫 Gemini Flash 辨識進料單圖片（支援自動偵測與 404/429/503 自動切換備援模型）
   */
  function analyzeDeliverySlip(params) {
    var apiKey = (params.apiKey || '').trim();
    var requestedModel = (params.model || 'auto').trim();
    var dateMode = params.dateMode || 'roc';
    var base64Image = params.base64Image;
    var mimeType = params.mimeType || 'image/jpeg';

    if (!apiKey) {
      return Promise.reject(new Error('尚未設定 Gemini API Key，請先點擊右上角「設定 API Key」。'));
    }

    var startedAt = performance.now();
    var discoveredModels = null;

    var runOnCandidates = function (candidates) {
      return tryModelsSequentially(candidates, function (modelId) {
        return invokeWithCompatFallback(apiKey, modelId, base64Image, mimeType);
      }).then(function (outcome) {
        var apiMs = Math.round(performance.now() - startedAt);
        return parseExtractionResponse(outcome.result, dateMode, apiMs, outcome.modelId, discoveredModels);
      });
    };

    if (!requestedModel || requestedModel === 'auto') {
      return listAvailableModels(apiKey)
        .then(function (info) {
          discoveredModels = info.models;
          return runOnCandidates(uniqueCandidateList(null, info.models, 8));
        })
        .catch(function (err) {
          if (err && err.name === 'AbortError') {
            throw new Error('連線逾時，請檢查網路狀態或改選較小解析度重試。');
          }
          if (err && err.message === 'Failed to fetch') {
            throw new Error('無法連線至 Google Gemini API，請確認網路連線是否正常。');
          }
          throw err;
        });
    }

    return invokeWithCompatFallback(apiKey, requestedModel, base64Image, mimeType)
      .then(function (data) {
        var apiMs = Math.round(performance.now() - startedAt);
        return parseExtractionResponse(data, dateMode, apiMs, requestedModel, discoveredModels);
      })
      .catch(function (err) {
        // 若目前模型回傳 404 / 429 / 503，自動改試金鑰內其他可用的 Flash 備援模型
        if (isRetryableModelError(err)) {
          return listAvailableModels(apiKey).then(function (info) {
            discoveredModels = info.models;
            var backups = info.models
              .map(function (m) {
                return m.id;
              })
              .filter(function (id) {
                return id !== requestedModel;
              })
              .slice(0, 7);
            if (backups.length === 0) throw err;
            return runOnCandidates(backups);
          });
        }
        throw err;
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') {
          throw new Error('連線逾時，請檢查網路狀態或改選較小解析度重試。');
        }
        if (err && err.message === 'Failed to fetch') {
          throw new Error('無法連線至 Google Gemini API，請確認網路連線是否正常。');
        }
        throw err;
      });
  }

  /**
   * 測試 API Key：先查詢實際可用模型，若遇到 503/429 自動輪詢備援模型直到連通
   */
  function testConnection(apiKey, requestedModel) {
    var key = (apiKey || '').trim();
    if (!key) {
      return Promise.reject(new Error('請先輸入 Gemini API Key'));
    }

    return listAvailableModels(key).then(function (info) {
      var availableIds = info.models.map(function (m) {
        return m.id;
      });
      var preferred =
        requestedModel && requestedModel !== 'auto' && availableIds.indexOf(requestedModel) !== -1
          ? requestedModel
          : info.recommendedId;

      var candidates = uniqueCandidateList(preferred, info.models, 6);
      var startedAt = performance.now();

      var pingPayload = {
        contents: [{ role: 'user', parts: [{ text: 'OK' }] }]
      };

      return raceFirstWorkingModel(candidates, function (modelId) {
        return postGenerateContent(key, modelId, pingPayload, 8000);
      }).then(function (outcome) {
        var elapsedMs = Math.round(performance.now() - startedAt);
        var switched = Boolean(requestedModel && requestedModel !== 'auto' && requestedModel !== outcome.modelId);
        return {
          ok: true,
          elapsedMs: elapsedMs,
          model: outcome.modelId,
          switchedFrom: switched ? requestedModel : null,
          availableModels: info.models
        };
      });
    });
  }

  global.GuangHeGemini = {
    listAvailableModels: listAvailableModels,
    analyzeDeliverySlip: analyzeDeliverySlip,
    testConnection: testConnection,
    normalizeDate: normalizeDate
  };
})(window);
