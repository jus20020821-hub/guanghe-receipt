/**
 * 廣合木業｜Gemini Flash 進料單極速視覺辨識服務
 * 支援自動查詢 API Key 可用模型、404 自動切換最佳 Flash 模型、與 thinkingConfig 相容降級。
 */
(function (global) {
  'use strict';

  var API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/';
  var API_MODELS_BASE = API_ROOT + 'models/';

  var BASE_EXTRACTION_PROMPT = [
    '你是台灣「廣合木業有限公司」進料單辨識專家，只辨識最上層完整單據（忽略背景重疊單據）並輸出極簡 JSON：',
    '- v：抬頭出貨廠商名，去除尾端「出貨單/送貨單/進料單」，絕不填客戶「廣合」。',
    '- d：單據日期純數字 y/m/d（民國年照實填，無填""）。',
    '- i：每行貨品一筆；忽略空白行、劃線、總計/合計、單價、總價、船號、材積、品牌(巴/IN/M)、級數(#2/#3)與簽收人：',
    '  • c 必選："釘子"(FC/FS/CN/ST捲釘排釘鐵釘，箱/盒)、"合板"(夾板/合板/3分4分6分/4*8/mm，片/張)、"木料"(長寬厚角材板材，木業/木材廠)。',
    '  • 若為木料：L填長(台尺如13.1/16)、W填寬(台寸如2.5/3/4.6)、T填厚(台寸如2/3/1.25)、B優先填「件」純數字(無件欄填"")，且有填L/W/T時s填""即可加速！非木料L/W/T/B全填""。',
    '  • s：釘子/合板型號規格（不含品牌/級數）；q：數量含單位（木料有件欄優先如4件）；f：清晰"h"/略糊"m"/難認"l"。'
  ].join('\n');

  function buildPromptText() {
    var hints =
      global.GuangHeVendorRules && typeof global.GuangHeVendorRules.buildPromptHints === 'function'
        ? global.GuangHeVendorRules.buildPromptHints()
        : '';
    return hints ? BASE_EXTRACTION_PROMPT + '\n' + hints : BASE_EXTRACTION_PROMPT;
  }

  var RESPONSE_SCHEMA = {
    type: 'OBJECT',
    properties: {
      v: { type: 'STRING' },
      d: {
        type: 'OBJECT',
        properties: {
          y: { type: 'STRING' },
          m: { type: 'STRING' },
          d: { type: 'STRING' }
        },
        required: ['y', 'm', 'd']
      },
      i: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            c: {
              type: 'STRING',
              enum: ['木料', '釘子', '合板']
            },
            s: { type: 'STRING' },
            q: { type: 'STRING' },
            L: { type: 'STRING' },
            W: { type: 'STRING' },
            T: { type: 'STRING' },
            B: { type: 'STRING' },
            f: {
              type: 'STRING',
              enum: ['h', 'm', 'l']
            }
          },
          required: ['c', 's', 'q', 'L', 'W', 'T', 'B', 'f']
        }
      }
    },
    required: ['v', 'd', 'i']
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
            // 排除慢速 Pro 模型，自動選取清單只保留極速 Flash / Flash-Lite 系列
            if (id.indexOf('-pro') !== -1 && id.indexOf('flash') === -1) return false;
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

  function cleanVendorName(name) {
    var s = String(name || '').trim();
    s = s.replace(/(?:\s*)(出貨單|送貨單|進料單|銷貨單|估價單|簽收單|驗收單)+$/g, '').trim();
    return s;
  }

  // 台灣行政院人事行政總處 2025–2027（民國114–116年）國定假日與補假清單（非週末）
  var TAIWAN_HOLIDAYS = {
    // 2025 (民國114年)
    '2025-01-01': 1, '2025-01-27': 1, '2025-01-28': 1, '2025-01-29': 1, '2025-01-30': 1, '2025-01-31': 1,
    '2025-02-28': 1, '2025-04-03': 1, '2025-04-04': 1, '2025-05-01': 1, '2025-05-30': 1,
    '2025-09-29': 1, '2025-10-06': 1, '2025-10-10': 1, '2025-10-24': 1, '2025-12-25': 1,
    // 2026 (民國115年)
    '2026-01-01': 1, '2026-02-16': 1, '2026-02-17': 1, '2026-02-18': 1, '2026-02-19': 1, '2026-02-20': 1,
    '2026-02-27': 1, '2026-04-03': 1, '2026-04-06': 1, '2026-05-01': 1, '2026-06-19': 1,
    '2026-09-25': 1, '2026-09-28': 1, '2026-10-09': 1, '2026-10-26': 1, '2026-12-25': 1,
    // 2027 (民國116年)
    '2027-01-01': 1, '2027-02-04': 1, '2027-02-05': 1, '2027-02-08': 1, '2027-02-09': 1, '2027-02-10': 1,
    '2027-03-01': 1, '2027-04-05': 1, '2027-04-06': 1, '2027-04-30': 1, '2027-06-09': 1,
    '2027-09-15': 1, '2027-09-28': 1, '2027-10-11': 1, '2027-10-25': 1, '2027-12-24': 1, '2027-12-31': 1
  };

  var FIXED_SOLAR_HOLIDAYS = ['01-01', '02-28', '04-04', '04-05', '05-01', '09-28', '10-10', '10-25', '12-25'];

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatIsoDate(dateObj) {
    return dateObj.getFullYear() + '-' + pad2(dateObj.getMonth() + 1) + '-' + pad2(dateObj.getDate());
  }

  function isTaiwanNonWorkday(dateObj) {
    var dow = dateObj.getDay();
    if (dow === 0 || dow === 6) return true;

    var iso = formatIsoDate(dateObj);
    if (TAIWAN_HOLIDAYS[iso]) return true;

    var year = dateObj.getFullYear();
    if (year < 2025 || year > 2027) {
      var mmdd = pad2(dateObj.getMonth() + 1) + '-' + pad2(dateObj.getDate());
      if (FIXED_SOLAR_HOLIDAYS.indexOf(mmdd) !== -1) return true;

      // 週五補假（若週六為固定國定假日）或週一補假（若週日為固定國定假日）
      if (dow === 5) {
        var sat = new Date(year, dateObj.getMonth(), dateObj.getDate() + 1);
        var satMmdd = pad2(sat.getMonth() + 1) + '-' + pad2(sat.getDate());
        if (FIXED_SOLAR_HOLIDAYS.indexOf(satMmdd) !== -1) return true;
      } else if (dow === 1) {
        var sun = new Date(year, dateObj.getMonth(), dateObj.getDate() - 1);
        var sunMmdd = pad2(sun.getMonth() + 1) + '-' + pad2(sun.getDate());
        if (FIXED_SOLAR_HOLIDAYS.indexOf(sunMmdd) !== -1) return true;
      }
    }

    return false;
  }

  /**
   * 依收貨日期往前推算指定工作日數（預設前 3 個工作日，自動跳過週末與台灣國定假日）
   */
  function computeOrderDate(receiptDate, workdaysBack) {
    var d = receiptDate || {};
    var y = parseInt(cleanDigits(d.year), 10);
    var m = parseInt(cleanDigits(d.month), 10);
    var day = parseInt(cleanDigits(d.day), 10);
    if (!y || !m || !day || m < 1 || m > 12 || day < 1 || day > 31) {
      return { year: '', month: '', day: '' };
    }

    var isRoc = y < 1911;
    var westYear = isRoc ? y + 1911 : y;
    var cur = new Date(westYear, m - 1, day);
    if (cur.getFullYear() !== westYear || cur.getMonth() !== m - 1 || cur.getDate() !== day) {
      return { year: '', month: '', day: '' };
    }

    var remaining = typeof workdaysBack === 'number' && workdaysBack > 0 ? workdaysBack : 3;
    var safety = 0;
    while (remaining > 0 && safety < 40) {
      cur.setDate(cur.getDate() - 1);
      if (!isTaiwanNonWorkday(cur)) {
        remaining--;
      }
      safety++;
    }

    var outYear = isRoc ? cur.getFullYear() - 1911 : cur.getFullYear();
    return {
      year: String(outYear),
      month: String(cur.getMonth() + 1),
      day: String(cur.getDate())
    };
  }

  function parsePositiveNumber(val) {
    if (val === null || val === undefined) return NaN;
    var match = String(val).trim().match(/(\d+(?:\.\d+)?)/);
    if (!match) return NaN;
    var n = parseFloat(match[1]);
    return isFinite(n) && n > 0 ? n : NaN;
  }

  function formatCleanNum(n) {
    var rounded = Math.round(n * 1000) / 1000;
    return String(rounded);
  }

  /**
   * 木料斷面（厚 x 寬，台寸）換算為業界通稱：
   * - 1.25寸厚系列：2x3 / 2x4 / 2x6 / 2x8 / 2x10 / 2x12
   * - 0.63寸厚系列：1x3 / 1x4 / 1x6 / 1x8 / 1x10 / 1x12
   * - 其餘（如 3x3、2x2.5）：保留原數字，厚在前寬在後
   */
  function formatLumberCrossSection(thicknessNum, widthNum) {
    if (Math.abs(thicknessNum - 1.25) <= 0.08) {
      if (widthNum >= 1.9 && widthNum <= 2.25) return '2x3';
      if (widthNum >= 2.8 && widthNum <= 3.2) return '2x4';
      if (widthNum >= 4.4 && widthNum <= 4.8) return '2x6';
      if (widthNum >= 5.8 && widthNum <= 6.3) return '2x8';
      if (widthNum >= 7.5 && widthNum <= 8.0) return '2x10';
      if (widthNum >= 9.2 && widthNum <= 9.7) return '2x12';
    }
    if (thicknessNum >= 0.58 && thicknessNum <= 0.68) {
      if (widthNum >= 1.9 && widthNum <= 2.25) return '1x3';
      if (widthNum >= 2.8 && widthNum <= 3.2) return '1x4';
      if (widthNum >= 4.4 && widthNum <= 4.8) return '1x6';
      if (widthNum >= 5.8 && widthNum <= 6.3) return '1x8';
      if (widthNum >= 7.5 && widthNum <= 8.0) return '1x10';
      if (widthNum >= 9.2 && widthNum <= 9.7) return '1x12';
    }
    return formatCleanNum(thicknessNum) + 'x' + formatCleanNum(widthNum);
  }

  function formatLumberSpec(lengthVal, widthVal, thicknessVal) {
    var L = parsePositiveNumber(lengthVal);
    var W = parsePositiveNumber(widthVal);
    var T = parsePositiveNumber(thicknessVal);
    if (!isFinite(L) || !isFinite(W) || !isFinite(T)) return '';
    return formatCleanNum(L) + '尺' + formatLumberCrossSection(T, W);
  }

  function worstConfidence(a, b) {
    var rank = { low: 0, medium: 1, high: 2 };
    var ra = rank[a] !== undefined ? rank[a] : 2;
    var rb = rank[b] !== undefined ? rank[b] : 2;
    return ra <= rb ? a : b;
  }

  function expandConfidence(val) {
    if (val === 'l' || val === 'low') return 'low';
    if (val === 'm' || val === 'medium') return 'medium';
    return 'high';
  }

  function normalizeAndMergeItems(rawItems, lockedCategory) {
    if (!Array.isArray(rawItems)) return [];

    var normalized = rawItems
      .filter(function (item) {
        if (!item) return false;
        return Boolean(
          item.s || item.spec || item.q || item.quantity || item.L || item.lumberLength || item.B || item.lumberBundles
        );
      })
      .map(function (item) {
        var rawCat = lockedCategory || item.c || item.category;
        var cat = sanitizeCategory(rawCat);
        var spec = String(item.s !== undefined ? item.s : item.spec || '').trim();
        var qty = String(item.q !== undefined ? item.q : item.quantity || '').trim();
        var conf = expandConfidence(item.f !== undefined ? item.f : item.confidence);

        var rawL = item.L !== undefined ? item.L : item.lumberLength;
        var rawW = item.W !== undefined ? item.W : item.lumberWidth;
        var rawT = item.T !== undefined ? item.T : item.lumberThickness;
        var rawB = item.B !== undefined ? item.B : item.lumberBundles;

        if (cat === '木料') {
          var formattedSpec = formatLumberSpec(rawL, rawW, rawT);
          if (formattedSpec) {
            spec = formattedSpec;
          } else {
            spec = spec.replace(/[×*X]/g, 'x').replace(/\s+/g, '');
          }
          var bundles = parsePositiveNumber(rawB);
          if (isFinite(bundles)) {
            qty = formatCleanNum(bundles) + '件';
          }
        }

        return {
          category: cat,
          spec: spec,
          quantity: qty,
          confidence: conf
        };
      })
      .filter(function (item) {
        return item.spec || item.quantity;
      });

    // 同規格木料自動合併並加總數量（保留首次出現順序）
    var merged = [];
    var lumberIndexByKey = {};

    for (var i = 0; i < normalized.length; i++) {
      var cur = normalized[i];
      if (cur.category === '木料' && cur.spec) {
        var qtyMatch = cur.quantity.match(/^(\d+(?:\.\d+)?)\s*(.+)$/);
        if (qtyMatch) {
          var qtyNum = parseFloat(qtyMatch[1]);
          var qtyUnit = qtyMatch[2].trim();
          var mergeKey = cur.spec.toLowerCase() + '||' + qtyUnit;
          if (lumberIndexByKey[mergeKey] !== undefined) {
            var existing = merged[lumberIndexByKey[mergeKey]];
            var prevMatch = existing.quantity.match(/^(\d+(?:\.\d+)?)\s*(.+)$/);
            var sum = (prevMatch ? parseFloat(prevMatch[1]) : 0) + qtyNum;
            existing.quantity = formatCleanNum(sum) + qtyUnit;
            existing.confidence = worstConfidence(existing.confidence, cur.confidence);
            continue;
          }
          lumberIndexByKey[mergeKey] = merged.length;
        }
      }
      merged.push(cur);
    }

    return merged;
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

  var THINKING_MODE_CACHE_KEY = 'guanghe_thinking_mode_v1';
  var thinkingModeCache = (function loadThinkingCache() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(THINKING_MODE_CACHE_KEY);
        if (raw) return JSON.parse(raw) || {};
      }
    } catch (e) {
      // ignore
    }
    return {};
  })();

  function saveCachedThinkingMode(modelId, mode) {
    if (!modelId || !mode) return;
    thinkingModeCache[modelId] = mode;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THINKING_MODE_CACHE_KEY, JSON.stringify(thinkingModeCache));
      }
    } catch (e) {
      // ignore
    }
  }

  /**
   * 依 Gemini 模型世代決定最快的低／零思考參數順序，避免 Gemini 3 吃 400 後退回長推理（25s+）
   */
  function getPreferredThinkingModes(modelId) {
    var lower = String(modelId || '').toLowerCase();
    var defaults;
    if (lower.indexOf('gemini-2.0') === 0 || lower.indexOf('gemini-1.5') === 0) {
      defaults = ['none'];
    } else if (lower.indexOf('gemini-2.5') === 0) {
      defaults = ['budget0', 'none'];
    } else {
      // Gemini 3.x / 4.x / gemini-flash-latest：優先使用官方 minimal 思考層級
      defaults = ['minimal', 'low', 'budget0', 'none'];
    }

    var cached = thinkingModeCache[modelId];
    if (cached && defaults.indexOf(cached) !== -1 && defaults[0] !== cached) {
      return [cached].concat(
        defaults.filter(function (m) {
          return m !== cached;
        })
      );
    }
    return defaults;
  }

  function postGenerateContent(apiKey, modelId, payload, timeoutMs, externalSignal) {
    var url = API_MODELS_BASE + encodeURIComponent(modelId) + ':generateContent';
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var abortedByExternal = false;
    var onExternalAbort = null;

    if (controller && externalSignal) {
      if (externalSignal.aborted) {
        abortedByExternal = true;
        controller.abort();
      } else if (typeof externalSignal.addEventListener === 'function') {
        onExternalAbort = function () {
          abortedByExternal = true;
          controller.abort();
        };
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    var timeoutId = controller
      ? setTimeout(function () {
          controller.abort();
        }, timeoutMs || 12000)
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
          if (abortedByExternal) {
            var cancelErr = new Error('已由更快的備援模型搶先完成');
            cancelErr.name = 'AbortError';
            cancelErr.isCancelled = true;
            throw cancelErr;
          }
          var timeoutErr = new Error('模型回應逾時（超過 ' + Math.round((timeoutMs || 12000) / 1000) + ' 秒），已自動嘗試其他更快的模型。');
          timeoutErr.name = 'AbortError';
          timeoutErr.isTimeout = true;
          throw timeoutErr;
        }
        throw err;
      })
      .finally(function () {
        if (timeoutId) clearTimeout(timeoutId);
        if (externalSignal && onExternalAbort && typeof externalSignal.removeEventListener === 'function') {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      });
  }

  function buildExtractionPayload(base64Image, mimeType, thinkingMode) {
    var genConfig = {
      temperature: 0.1,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA
    };
    if (thinkingMode === 'minimal') {
      genConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    } else if (thinkingMode === 'low') {
      genConfig.thinkingConfig = { thinkingLevel: 'low' };
    } else if (thinkingMode === 'budget0') {
      genConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    return {
      contents: [
        {
          role: 'user',
          parts: [
            { text: buildPromptText() },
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

  function invokeWithCompatFallback(apiKey, modelId, base64Image, mimeType, externalSignal) {
    var modes = getPreferredThinkingModes(modelId);
    var idx = 0;

    function attempt() {
      var mode = modes[idx++];
      var payload = buildExtractionPayload(base64Image, mimeType, mode);
      return postGenerateContent(apiKey, modelId, payload, 12000, externalSignal).then(
        function (data) {
          saveCachedThinkingMode(modelId, mode);
          return data;
        },
        function (err) {
          if (err && err.isCancelled) throw err;
          if (err && err.httpStatus === 400 && !isApiKeyError(err) && idx < modes.length) {
            return attempt();
          }
          throw err;
        }
      );
    }

    return attempt();
  }

  /**
   * 4.5 秒並發備援搶快執行器：
   * - 立即送出主模型；若主模型秒回 503/429/404 則立刻無縫切換下一個模型。
   * - 若主模型超過 4.5 秒仍未回應，自動並發派出備援模型搶跑，誰先成功即採用並取消慢的那個。
   */
  function runHedgedExtraction(candidates, runnerFn, hedgeDelayMs) {
    return new Promise(function (resolve, reject) {
      if (!candidates || candidates.length === 0) {
        reject(new Error('無可用模型'));
        return;
      }

      var settled = false;
      var nextIdx = 0;
      var inFlight = 0;
      var errors = [];
      var controllers = [];
      var hedgeTimer = null;

      function abortOthers(winnerCtrl) {
        if (hedgeTimer) {
          clearTimeout(hedgeTimer);
          hedgeTimer = null;
        }
        for (var i = 0; i < controllers.length; i++) {
          if (controllers[i] && controllers[i] !== winnerCtrl) {
            try {
              controllers[i].abort();
            } catch (e) {
              // ignore
            }
          }
        }
      }

      function launchNext() {
        if (settled || nextIdx >= candidates.length) return;
        var modelId = candidates[nextIdx++];
        var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        controllers.push(ctrl);
        inFlight++;

        runnerFn(modelId, ctrl ? ctrl.signal : undefined).then(
          function (result) {
            if (settled) return;
            settled = true;
            abortOthers(ctrl);
            resolve({ modelId: modelId, result: result });
          },
          function (err) {
            inFlight--;
            if (settled || (err && err.isCancelled)) return;

            if (isApiKeyError(err)) {
              settled = true;
              abortOthers(null);
              reject(err);
              return;
            }

            var code = err && err.httpStatus ? err.httpStatus : err && err.isTimeout ? 'TIMEOUT' : 'ERR';
            errors.push(modelId + ': ' + code);

            if (isRetryableModelError(err) && nextIdx < candidates.length) {
              launchNext();
              return;
            }

            if (inFlight === 0) {
              settled = true;
              if (hedgeTimer) clearTimeout(hedgeTimer);
              var finalErr = err || new Error('所有模型皆忙碌');
              if (errors.length > 0 && finalErr.message && finalErr.message.indexOf('已嘗試') === -1) {
                finalErr.message = finalErr.message + '（已嘗試：' + errors.join('、') + '）';
              }
              reject(finalErr);
            }
          }
        );
      }

      launchNext();

      if (candidates.length > 1) {
        hedgeTimer = setTimeout(function () {
          if (!settled && nextIdx < candidates.length) {
            launchNext();
          }
        }, hedgeDelayMs || 4500);
      }
    });
  }

  function buildHedgedCandidates(requestedModel, modelsList) {
    var raw = uniqueCandidateList(requestedModel, modelsList, 6);
    if (raw.length <= 2) return raw;

    // 讓備援第 2 順位優先選取與主模型不同且具 flash-lite 的極速模型，避免同家族一起塞車
    var primary = raw[0];
    var rest = raw.slice(1);
    var liteIdx = -1;
    for (var i = 0; i < rest.length; i++) {
      if (rest[i].toLowerCase().indexOf('flash-lite') !== -1) {
        liteIdx = i;
        break;
      }
    }
    if (liteIdx > 0) {
      var liteModel = rest.splice(liteIdx, 1)[0];
      rest.unshift(liteModel);
    }
    return [primary].concat(rest).slice(0, 4);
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

    var rawVendor = parsed.v !== undefined ? parsed.v : parsed.vendorName;
    var vendorName = cleanVendorName(rawVendor);

    var rawDateSrc = parsed.d || parsed.receiptDate || {};
    var normalizedReceiptDate = normalizeDate(
      {
        year: rawDateSrc.y !== undefined ? rawDateSrc.y : rawDateSrc.year,
        month: rawDateSrc.m !== undefined ? rawDateSrc.m : rawDateSrc.month,
        day: rawDateSrc.d !== undefined ? rawDateSrc.d : rawDateSrc.day
      },
      dateMode
    );

    var matchedRule =
      global.GuangHeVendorRules && typeof global.GuangHeVendorRules.findMatchingRule === 'function'
        ? global.GuangHeVendorRules.findMatchingRule(vendorName)
        : null;
    var lockedCategory =
      matchedRule && matchedRule.lockCategory && matchedRule.defaultCategory ? matchedRule.defaultCategory : '';

    var rawItems = Array.isArray(parsed.i) ? parsed.i : parsed.items;
    var items = normalizeAndMergeItems(rawItems, lockedCategory);

    return {
      vendorName: vendorName,
      receiptDate: normalizedReceiptDate,
      orderDate: computeOrderDate(normalizedReceiptDate, 3),
      items: items,
      matchedRule: matchedRule ? matchedRule.vendorName : null,
      apiDurationMs: apiMs,
      resolvedModel: resolvedModel,
      availableModels: availableModels || null
    };
  }

  /**
   * 呼叫 Gemini Flash 辨識進料單圖片（分代 minimal/zero thinking ＋ 4.5 秒並發備援搶快）
   */
  function analyzeDeliverySlip(params) {
    var apiKey = (params.apiKey || '').trim();
    var requestedModel = (params.model || 'auto').trim();
    var dateMode = params.dateMode || 'roc';
    var base64Image = params.base64Image;
    var mimeType = params.mimeType || 'image/jpeg';
    var cachedModels = Array.isArray(params.cachedModels) ? params.cachedModels : [];

    if (!apiKey) {
      return Promise.reject(new Error('尚未設定 Gemini API Key，請先點擊右上角「設定 API Key」。'));
    }

    var startedAt = performance.now();
    var discoveredModels = null;

    var runHedged = function (candidates) {
      return runHedgedExtraction(
        candidates,
        function (modelId, signal) {
          return invokeWithCompatFallback(apiKey, modelId, base64Image, mimeType, signal);
        },
        4500
      ).then(function (outcome) {
        var apiMs = Math.round(performance.now() - startedAt);
        return parseExtractionResponse(outcome.result, dateMode, apiMs, outcome.modelId, discoveredModels);
      });
    };

    var prepareCandidatesPromise;
    if (!requestedModel || requestedModel === 'auto') {
      if (cachedModels.length > 0) {
        prepareCandidatesPromise = Promise.resolve(buildHedgedCandidates(null, cachedModels));
      } else {
        prepareCandidatesPromise = listAvailableModels(apiKey).then(function (info) {
          discoveredModels = info.models;
          return buildHedgedCandidates(null, info.models);
        });
      }
    } else {
      prepareCandidatesPromise = Promise.resolve(buildHedgedCandidates(requestedModel, cachedModels));
    }

    return prepareCandidatesPromise
      .then(function (candidates) {
        return runHedged(candidates).catch(function (err) {
          // 若本地快取模型全部失敗且尚未查過最新清單，即時拉取一次帳號模型重試
          if (isRetryableModelError(err) && !discoveredModels) {
            return listAvailableModels(apiKey).then(function (info) {
              discoveredModels = info.models;
              var freshBackups = info.models
                .map(function (m) {
                  return m.id;
                })
                .filter(function (id) {
                  return candidates.indexOf(id) === -1;
                })
                .slice(0, 3);
              if (freshBackups.length === 0) throw err;
              return runHedged(freshBackups);
            });
          }
          throw err;
        });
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
    normalizeDate: normalizeDate,
    computeOrderDate: computeOrderDate,
    formatLumberCrossSection: formatLumberCrossSection,
    formatLumberSpec: formatLumberSpec,
    normalizeAndMergeItems: normalizeAndMergeItems,
    cleanVendorName: cleanVendorName,
    getPreferredThinkingModes: getPreferredThinkingModes
  };
})(window);
