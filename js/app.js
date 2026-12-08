/**
 * 廣合木業｜進料單 AI 辨識系統 - 主流程控制器
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'guanghe_ai_settings_v1';
  var MODELS_CACHE_KEY = 'guanghe_ai_models_cache_v1';
  var DEFAULT_SETTINGS = {
    apiKey: '',
    model: 'auto',
    dateMode: 'roc',
    maxDim: 1152,
    userPickedDim: false,
    cropBeforeScan: false
  };

  var state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    cachedModels: [],
    originalFile: null,
    currentFile: null,
    rotationDeg: 0,
    lastPrepared: null,
    isScanning: false,
    timerInterval: null
  };

  var ui = {};

  function cacheUI() {
    ui.btnMobileConnect = document.getElementById('btn-mobile-connect');
    ui.btnApiStatus = document.getElementById('btn-api-status');
    ui.apiStatusDot = document.getElementById('api-status-dot');
    ui.apiStatusText = document.getElementById('api-status-text');
    ui.btnDemo = document.getElementById('btn-demo');
    ui.btnPrint = document.getElementById('btn-print');

    ui.dropZone = document.getElementById('drop-zone');
    ui.inputCamera = document.getElementById('input-camera');
    ui.inputFile = document.getElementById('input-file');
    ui.chkCropBeforeScan = document.getElementById('chk-crop-before-scan');

    ui.statusBanner = document.getElementById('status-banner');
    ui.statusSpinner = document.getElementById('status-spinner');
    ui.statusMessage = document.getElementById('status-message');
    ui.statusTimer = document.getElementById('status-timer');

    ui.previewCard = document.getElementById('preview-card');
    ui.previewImageWrap = document.getElementById('preview-image-wrap');
    ui.previewImage = document.getElementById('preview-image');
    ui.compressionMeta = document.getElementById('compression-meta');
    ui.btnCrop = document.getElementById('btn-crop');
    ui.btnRotate = document.getElementById('btn-rotate');
    ui.btnRescan = document.getElementById('btn-rescan');

    ui.btnLearnVendor = document.getElementById('btn-learn-vendor');
    ui.btnAddRow = document.getElementById('btn-add-row');
    ui.btnClearForm = document.getElementById('btn-clear-form');

    ui.vendorRuleModal = document.getElementById('vendor-rule-modal');
    ui.btnCloseVendorRule = document.getElementById('btn-close-vendor-rule');
    ui.btnCancelVendorRule = document.getElementById('btn-cancel-vendor-rule');
    ui.btnSaveVendorRule = document.getElementById('btn-save-vendor-rule');
    ui.inputRuleVendor = document.getElementById('input-rule-vendor');
    ui.inputRuleKeyword = document.getElementById('input-rule-keyword');
    ui.selectRuleCategory = document.getElementById('select-rule-category');
    ui.inputRuleSample = document.getElementById('input-rule-sample');
    ui.inputRuleNote = document.getElementById('input-rule-note');
    ui.vendorRuleNotice = document.getElementById('vendor-rule-notice');
    ui.vendorRulesList = document.getElementById('vendor-rules-list');

    ui.settingsModal = document.getElementById('settings-modal');
    ui.btnCloseSettings = document.getElementById('btn-close-settings');
    ui.btnCancelSettings = document.getElementById('btn-cancel-settings');
    ui.btnSaveSettings = document.getElementById('btn-save-settings');
    ui.btnTestApi = document.getElementById('btn-test-api');
    ui.btnToggleKey = document.getElementById('btn-toggle-key');
    ui.btnRefreshModels = document.getElementById('btn-refresh-models');
    ui.inputApiKey = document.getElementById('input-api-key');
    ui.selectModel = document.getElementById('select-model');
    ui.modelListHint = document.getElementById('model-list-hint');
    ui.selectDateMode = document.getElementById('select-date-mode');
    ui.selectMaxDim = document.getElementById('select-max-dim');
    ui.testResult = document.getElementById('test-result');

    ui.lightboxModal = document.getElementById('lightbox-modal');
    ui.lightboxImage = document.getElementById('lightbox-image');
    ui.btnCloseLightbox = document.getElementById('btn-close-lightbox');

    ui.mobileModal = document.getElementById('mobile-modal');
    ui.mobileModalIntro = document.getElementById('mobile-modal-intro');
    ui.connectGrid = document.getElementById('connect-grid');
    ui.lanConnectCard = document.getElementById('lan-connect-card');
    ui.publicCardTitle = document.getElementById('public-card-title');
    ui.publicUrlHelp = document.getElementById('public-url-help');
    ui.btnCloseMobile = document.getElementById('btn-close-mobile');
    ui.btnDoneMobile = document.getElementById('btn-done-mobile');
    ui.btnRefreshConnect = document.getElementById('btn-refresh-connect');
    ui.btnRotateKey = document.getElementById('btn-rotate-key');
    ui.badgePublicStatus = document.getElementById('badge-public-status');
    ui.badgeLanStatus = document.getElementById('badge-lan-status');
    ui.publicReadyBox = document.getElementById('public-ready-box');
    ui.publicSetupBox = document.getElementById('public-setup-box');
    ui.qrPublic = document.getElementById('qr-public');
    ui.inputPublicUrl = document.getElementById('input-public-url');
    ui.btnCopyPublic = document.getElementById('btn-copy-public');
    ui.lanReadyBox = document.getElementById('lan-ready-box');
    ui.lanUnavailableBox = document.getElementById('lan-unavailable-box');
    ui.qrLan = document.getElementById('qr-lan');
    ui.inputLanUrl = document.getElementById('input-lan-url');
    ui.btnCopyLan = document.getElementById('btn-copy-lan');
    ui.mobileModalNotice = document.getElementById('mobile-modal-notice');
  }

  function loadSettings() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        state.settings = Object.assign({}, DEFAULT_SETTINGS, parsed);
        if (!parsed.userPickedDim && state.settings.maxDim === 1280) {
          state.settings.maxDim = 1152;
        }
      }
      var rawModels = localStorage.getItem(MODELS_CACHE_KEY);
      if (rawModels) {
        var parsedModels = JSON.parse(rawModels);
        if (Array.isArray(parsedModels)) {
          state.cachedModels = parsedModels;
        }
      }
    } catch (e) {
      state.settings = Object.assign({}, DEFAULT_SETTINGS);
      state.cachedModels = [];
    }
    populateModelSelect(state.cachedModels, state.settings.model);
    if (ui.chkCropBeforeScan) {
      ui.chkCropBeforeScan.checked = Boolean(state.settings.cropBeforeScan);
    }
    updateApiStatusUI();
  }

  function saveSettingsToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
    } catch (e) {
      // 忽略私密瀏覽模式下的儲存限制
    }
    updateApiStatusUI();
  }

  function saveModelsCache(models) {
    if (!Array.isArray(models) || models.length === 0) return;
    state.cachedModels = models;
    try {
      localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(models));
    } catch (e) {
      // ignore
    }
  }

  function populateModelSelect(models, selectedValue) {
    var select = ui.selectModel;
    if (!select) return;

    var currentVal = selectedValue || select.value || 'auto';
    select.innerHTML = '';

    var autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = '自動偵測此金鑰最快的 Flash 模型（推薦）';
    select.appendChild(autoOpt);

    var list =
      Array.isArray(models) && models.length > 0
        ? models
        : [
            { id: 'gemini-flash-latest', displayName: 'Gemini Flash Latest' },
            { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
            { id: 'gemini-2.5-flash-lite', displayName: 'Gemini 2.5 Flash-Lite' }
          ];

    var foundCurrent = currentVal === 'auto';
    list.forEach(function (m, idx) {
      var opt = document.createElement('option');
      opt.value = m.id;
      var suffix = idx === 0 && Array.isArray(models) && models.length > 0 ? '（推薦）' : '';
      opt.textContent = m.id + (m.displayName && m.displayName !== m.id ? ' — ' + m.displayName : '') + suffix;
      select.appendChild(opt);
      if (m.id === currentVal) foundCurrent = true;
    });

    if (!foundCurrent && currentVal) {
      var customOpt = document.createElement('option');
      customOpt.value = currentVal;
      customOpt.textContent = currentVal + '（目前設定）';
      select.appendChild(customOpt);
    }

    select.value = currentVal;
  }

  function updateApiStatusUI() {
    var hasKey = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
    if (hasKey) {
      ui.apiStatusDot.classList.add('connected');
      var label = !state.settings.model || state.settings.model === 'auto' ? '自動模型' : state.settings.model;
      ui.apiStatusText.textContent = '已就緒（' + label + '）';
    } else {
      ui.apiStatusDot.classList.remove('connected');
      ui.apiStatusText.textContent = '設定 API Key';
    }
  }

  function setStatus(type, message, timerText) {
    ui.statusBanner.classList.remove('hidden', 'loading', 'success', 'warning', 'error');
    ui.statusBanner.classList.add(type);
    ui.statusMessage.textContent = message;
    ui.statusTimer.textContent = timerText || '';
    if (type === 'loading') {
      ui.statusSpinner.classList.remove('hidden');
    } else {
      ui.statusSpinner.classList.add('hidden');
    }
  }

  function stopLiveTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function startLiveTimer(startedAt) {
    stopLiveTimer();
    ui.statusTimer.textContent = '0.0s';
    state.timerInterval = setInterval(function () {
      var sec = ((performance.now() - startedAt) / 1000).toFixed(1);
      ui.statusTimer.textContent = sec + 's';
    }, 100);
  }

  function openCropperForFile(sourceFile) {
    if (!sourceFile || !global.GuangHeCropper) {
      processCurrentFile(true);
      return;
    }
    global.GuangHeCropper.open(sourceFile, {
      onConfirm: function (croppedBlob) {
        state.currentFile = croppedBlob;
        state.rotationDeg = 0;
        processCurrentFile(true);
      },
      onSkip: function () {
        state.currentFile = sourceFile;
        state.rotationDeg = 0;
        processCurrentFile(true);
      }
    });
  }

  function handleIncomingFile(file, shouldScan) {
    var isImageMime = file && file.type && file.type.indexOf('image/') === 0;
    var isImageExt = file && file.name && /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
    if (!file || (!isImageMime && !isImageExt)) {
      setStatus('error', '請上傳圖片格式（JPG、PNG、WebP）的進料單照片。', '');
      return;
    }
    state.originalFile = file;
    state.currentFile = file;
    state.rotationDeg = 0;

    if (shouldScan !== false && state.settings.cropBeforeScan && global.GuangHeCropper) {
      openCropperForFile(file);
    } else {
      processCurrentFile(shouldScan !== false);
    }
  }

  function processCurrentFile(runAI) {
    if (!state.currentFile || state.isScanning) return;

    var totalStart = performance.now();
    state.isScanning = true;
    setStatus('loading', '壓縮圖片中...', '0.0s');
    startLiveTimer(totalStart);

    global.GuangHeImageUtils.compressAndPrepareImage(state.currentFile, {
      maxDimension: state.settings.maxDim,
      quality: 0.78,
      rotationDeg: state.rotationDeg
    })
      .then(function (prepared) {
        state.lastPrepared = prepared;

        ui.previewImage.src = prepared.dataUrl;
        ui.lightboxImage.src = prepared.dataUrl;
        ui.previewCard.classList.remove('hidden');
        ui.compressionMeta.textContent =
          '尺寸 ' +
          prepared.width +
          '×' +
          prepared.height +
          '｜原始 ' +
          global.GuangHeImageUtils.formatBytes(prepared.originalBytes) +
          ' → 壓縮後 ' +
          global.GuangHeImageUtils.formatBytes(prepared.compressedBytes) +
          '（' +
          prepared.durationMs +
          'ms）';

        if (!runAI) {
          stopLiveTimer();
          state.isScanning = false;
          setStatus('warning', '圖片已旋轉更新，點擊「重新辨識」即可送出辨識。', '');
          return null;
        }

        if (!state.settings.apiKey || !state.settings.apiKey.trim()) {
          stopLiveTimer();
          state.isScanning = false;
          setStatus('warning', '圖片已載入！請先設定 Gemini API Key，儲存後將自動辨識。', '');
          openSettingsModal();
          return null;
        }

        ui.statusMessage.textContent = 'AI 極速辨識中（自動判斷木料／釘子／合板）...';

        return global.GuangHeGemini.analyzeDeliverySlip({
          apiKey: state.settings.apiKey,
          model: state.settings.model,
          dateMode: state.settings.dateMode,
          cachedModels: state.cachedModels,
          base64Image: prepared.base64,
          mimeType: prepared.mimeType
        }).then(function (result) {
          stopLiveTimer();
          state.isScanning = false;
          var totalSec = ((performance.now() - totalStart) / 1000).toFixed(2);
          var count = result.items.length;

          // 若本次自動偵測或 404 自動切換了可用模型，直接記住它以加速下次辨識
          if (result.availableModels) {
            saveModelsCache(result.availableModels);
          }
          if (result.resolvedModel && result.resolvedModel !== state.settings.model) {
            state.settings.model = result.resolvedModel;
            populateModelSelect(state.cachedModels, state.settings.model);
            saveSettingsToStorage();
          }

          global.GuangHeForm.fillFromRecognition(result);

          var lowCount = result.items.filter(function (it) {
            return it.confidence === 'low';
          }).length;

          if (count === 0) {
            setStatus(
              'warning',
              '已完成辨識，但未偵測到明細列；請確認圖片方向是否正確或手動填寫。',
              totalSec + 's'
            );
          } else if (lowCount > 0) {
            setStatus(
              'warning',
              '辨識完成（共 ' + count + ' 筆），其中 ' + lowCount + ' 筆筆跡較模糊已標黃，請核對。',
              totalSec + 's'
            );
          } else {
            var extras = [];
            if (result.matchedRule) extras.push('已套用廠商規則');
            if (result.resolvedModel) extras.push(result.resolvedModel);
            var extraNote = extras.length > 0 ? '（' + extras.join('｜') + '）' : '';
            setStatus(
              'success',
              '辨識完成！已自動填入「' + (result.vendorName || '未識別廠商') + '」共 ' + count + ' 筆明細' + extraNote + '。',
              totalSec + 's'
            );
          }
        });
      })
      .catch(function (err) {
        stopLiveTimer();
        state.isScanning = false;
        setStatus('error', err && err.message ? err.message : '辨識過程發生未知錯誤，請重試。', '');
      });
  }

  function loadDemoData() {
    var demoResult = {
      vendorName: '榮廷工業社',
      receiptDate: { year: '115', month: '9', day: '30' },
      items: [
        { category: '釘子', spec: 'FC38', quantity: '6箱', confidence: 'high' },
        { category: '釘子', spec: 'FS51', quantity: '10箱', confidence: 'high' }
      ]
    };
    global.GuangHeForm.fillFromRecognition(demoResult);
    setStatus('success', '已載入範例資料（榮廷工業社：FC38 / FS51 → 自動歸類為「釘子」），可直接微調或列印。', 'Demo');
  }

  function openSettingsModal() {
    ui.inputApiKey.value = state.settings.apiKey || '';
    ui.inputApiKey.type = 'password';
    ui.btnToggleKey.textContent = '顯示';
    populateModelSelect(state.cachedModels, state.settings.model || 'auto');
    ui.selectDateMode.value = state.settings.dateMode || 'roc';
    ui.selectMaxDim.value = String(state.settings.maxDim || 1152);
    ui.testResult.classList.add('hidden');
    ui.settingsModal.classList.remove('hidden');
    setTimeout(function () {
      ui.inputApiKey.focus();
    }, 30);
  }

  function closeSettingsModal() {
    ui.settingsModal.classList.add('hidden');
  }

  function saveSettingsFromModal() {
    var hadKeyBefore = Boolean(state.settings.apiKey && state.settings.apiKey.trim());
    state.settings.apiKey = ui.inputApiKey.value.trim();
    state.settings.model = ui.selectModel.value || 'auto';
    state.settings.dateMode = ui.selectDateMode.value;
    state.settings.maxDim = parseInt(ui.selectMaxDim.value, 10) || 1152;
    state.settings.userPickedDim = true;
    saveSettingsToStorage();
    closeSettingsModal();

    if (!hadKeyBefore && state.settings.apiKey && state.currentFile) {
      processCurrentFile(true);
    }
  }

  function handleRefreshModels() {
    var key = ui.inputApiKey.value.trim();
    if (!key) {
      ui.testResult.classList.remove('hidden', 'ok', 'fail');
      ui.testResult.classList.add('fail');
      ui.testResult.textContent = '✕ 請先在上方貼上 Gemini API Key 再載入模型清單。';
      return;
    }

    ui.btnRefreshModels.disabled = true;
    ui.btnRefreshModels.textContent = '讀取中...';
    ui.testResult.classList.add('hidden');

    global.GuangHeGemini.listAvailableModels(key)
      .then(function (info) {
        saveModelsCache(info.models);
        populateModelSelect(info.models, info.recommendedId);
        ui.modelListHint.textContent =
          '已成功同步 ' + info.models.length + ' 個可用模型，並已自動選取推薦的 ' + info.recommendedId + '。';
        ui.testResult.classList.remove('hidden', 'fail');
        ui.testResult.classList.add('ok');
        ui.testResult.textContent =
          '✓ 已載入此金鑰的 ' + info.models.length + ' 個可用模型，推薦使用：' + info.recommendedId + '（記得點「儲存設定」）。';
      })
      .catch(function (err) {
        ui.testResult.classList.remove('hidden', 'ok');
        ui.testResult.classList.add('fail');
        ui.testResult.textContent = '✕ ' + (err && err.message ? err.message : '無法讀取模型清單');
      })
      .finally(function () {
        ui.btnRefreshModels.disabled = false;
        ui.btnRefreshModels.textContent = '載入清單';
      });
  }

  function handleTestConnection() {
    var key = ui.inputApiKey.value.trim();
    var model = ui.selectModel.value || 'auto';
    ui.testResult.classList.remove('hidden', 'ok', 'fail');
    ui.testResult.textContent = '正在查詢可用模型並測試連線...';
    ui.btnTestApi.disabled = true;

    global.GuangHeGemini.testConnection(key, model)
      .then(function (res) {
        if (res.availableModels) {
          saveModelsCache(res.availableModels);
          populateModelSelect(res.availableModels, res.model);
          ui.modelListHint.textContent =
            '已同步 ' + res.availableModels.length + ' 個可用模型，目前選用：' + res.model + '。';
        }
        ui.testResult.classList.add('ok');
        var switchNote = res.switchedFrom
          ? '（原選的 ' + res.switchedFrom + ' 此金鑰無法使用，已自動幫您切換為 ' + res.model + '）'
          : '';
        ui.testResult.textContent =
          '✓ 連線成功！使用模型 ' +
          res.model +
          '，回應時間 ' +
          (res.elapsedMs / 1000).toFixed(2) +
          ' 秒' +
          switchNote +
          '。請按「儲存設定」。';
      })
      .catch(function (err) {
        ui.testResult.classList.add('fail');
        ui.testResult.textContent = '✕ ' + (err && err.message ? err.message : '連線失敗');
      })
      .finally(function () {
        ui.btnTestApi.disabled = false;
      });
  }

  function handlePrint() {
    var originalTitle = document.title;
    document.title = global.GuangHeForm.buildSuggestedFilename();
    window.print();
    setTimeout(function () {
      document.title = originalTitle;
    }, 800);
  }

  function isLocalServerContext() {
    return (
      (location.protocol === 'http:' || location.protocol === 'https:') &&
      (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
    );
  }

  function showMobileNotice(type, text) {
    ui.mobileModalNotice.classList.remove('hidden', 'ok', 'fail');
    ui.mobileModalNotice.classList.add(type);
    ui.mobileModalNotice.textContent = text;
  }

  function renderConnectionInfo(info) {
    // 永久固定 HTTPS 網址
    if (info.publicUrl) {
      ui.badgePublicStatus.className = 'badge badge-success';
      ui.badgePublicStatus.textContent = '已開通';
      ui.publicReadyBox.classList.remove('hidden');
      ui.publicSetupBox.classList.add('hidden');
      ui.inputPublicUrl.value = info.publicUrl;
      if (global.GuangHeQR) {
        global.GuangHeQR.renderToCanvas(ui.qrPublic, info.publicUrl, 168);
      }
    } else {
      ui.badgePublicStatus.className = 'badge badge-warn';
      ui.badgePublicStatus.textContent = info.tailscaleInstalled ? '待啟用 Funnel' : '尚未開通';
      ui.publicReadyBox.classList.add('hidden');
      ui.publicSetupBox.classList.remove('hidden');
    }

    // 同 Wi-Fi 區網網址
    if (info.lanUrl) {
      ui.badgeLanStatus.className = 'badge badge-success';
      ui.badgeLanStatus.textContent = '可用';
      ui.lanReadyBox.classList.remove('hidden');
      ui.lanUnavailableBox.classList.add('hidden');
      ui.inputLanUrl.value = info.lanUrl;
      if (global.GuangHeQR) {
        global.GuangHeQR.renderToCanvas(ui.qrLan, info.lanUrl, 168);
      }
    } else {
      ui.badgeLanStatus.className = 'badge badge-warn';
      ui.badgeLanStatus.textContent = '未偵測';
      ui.lanReadyBox.classList.add('hidden');
      ui.lanUnavailableBox.classList.remove('hidden');
    }
  }

  function fetchConnectionInfo(silent) {
    return fetch('/api/connection-info', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('無法讀取本機連線資訊');
        return res.json();
      })
      .then(function (info) {
        ui.btnMobileConnect.classList.remove('hidden');
        renderConnectionInfo(info);
        if (!silent) {
          showMobileNotice('ok', '✓ 已更新最新連線狀態與 QR Code。');
        }
        return info;
      })
      .catch(function (err) {
        if (!silent) {
          showMobileNotice('fail', '✕ ' + (err && err.message ? err.message : '請確認是透過 start.bat 啟動本機伺服器。'));
        }
        return null;
      });
  }

  function renderCloudShareMode() {
    var verifiedKey = global.GuangHeAuth ? global.GuangHeAuth.getVerifiedKey() : '';
    var baseUrl = location.origin + location.pathname.replace(/index\.html$/i, '');
    var shareUrl = verifiedKey ? baseUrl + '#k=' + encodeURIComponent(verifiedKey) : baseUrl;

    ui.btnMobileConnect.classList.remove('hidden');
    ui.mobileModalIntro.textContent =
      '本系統已部署於 24 小時免費雲端（GitHub Pages），即使電腦關機手機也能隨時開啟；僅限持有下方完整分享連結或通行密鑰的人才能進入。';
    ui.connectGrid.classList.add('single-col');
    ui.lanConnectCard.classList.add('hidden');
    ui.btnRotateKey.classList.add('hidden');
    ui.btnRefreshConnect.classList.add('hidden');

    ui.publicCardTitle.textContent = '24 小時永久免費雲端網址（免開電腦）';
    ui.badgePublicStatus.className = 'badge badge-success';
    ui.badgePublicStatus.textContent = '24 小時雲端永久有效';
    ui.publicReadyBox.classList.remove('hidden');
    ui.publicSetupBox.classList.add('hidden');
    ui.inputPublicUrl.value = shareUrl;
    ui.publicUrlHelp.textContent = '電腦關機也能 24 小時開啟；支援 iPhone Safari / Android Chrome 加入主畫面變成 App。';

    if (global.GuangHeQR) {
      global.GuangHeQR.renderToCanvas(ui.qrPublic, shareUrl, 168);
    }
  }

  function openMobileModal() {
    ui.mobileModalNotice.classList.add('hidden');
    ui.mobileModal.classList.remove('hidden');
    if (isLocalServerContext()) {
      ui.connectGrid.classList.remove('single-col');
      ui.lanConnectCard.classList.remove('hidden');
      ui.btnRotateKey.classList.remove('hidden');
      ui.btnRefreshConnect.classList.remove('hidden');
      fetchConnectionInfo(true);
    } else {
      renderCloudShareMode();
    }
  }

  function closeMobileModal() {
    ui.mobileModal.classList.add('hidden');
  }

  function copyUrlInput(inputEl, label) {
    var val = inputEl.value;
    if (!val) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(val)
        .then(function () {
          showMobileNotice('ok', '✓ 已複製「' + label + '」，可直接貼到 LINE 傳給手機！');
        })
        .catch(function () {
          inputEl.select();
          document.execCommand('copy');
          showMobileNotice('ok', '✓ 已複製「' + label + '」');
        });
    } else {
      inputEl.select();
      document.execCommand('copy');
      showMobileNotice('ok', '✓ 已複製「' + label + '」');
    }
  }

  function renderVendorRulesList() {
    if (!ui.vendorRulesList || !global.GuangHeVendorRules) return;
    var rules = global.GuangHeVendorRules.getAllRules();
    ui.vendorRulesList.innerHTML = '';

    rules.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'vendor-rule-item';

      var main = document.createElement('div');
      main.className = 'vendor-rule-item-main';

      var title = document.createElement('div');
      title.className = 'vendor-rule-title';
      var strong = document.createElement('strong');
      strong.textContent = r.vendorName;
      title.appendChild(strong);

      var catBadge = document.createElement('span');
      catBadge.className = 'badge ' + (r.defaultCategory ? 'badge-success' : 'badge-neutral');
      catBadge.textContent = r.defaultCategory ? '固定：' + r.defaultCategory : '混合品項';
      title.appendChild(catBadge);

      if (r.builtin) {
        var bBadge = document.createElement('span');
        bBadge.className = 'badge badge-neutral';
        bBadge.textContent = '系統內建';
        title.appendChild(bBadge);
      }

      var meta = document.createElement('div');
      meta.className = 'vendor-rule-meta';
      var parts = ['關鍵字：「' + r.matchKeyword + '」'];
      if (r.sampleSpec) parts.push('範例：' + r.sampleSpec);
      if (r.note) parts.push('提醒：' + r.note);
      meta.textContent = parts.join('｜');

      main.appendChild(title);
      main.appendChild(meta);
      row.appendChild(main);

      if (!r.builtin) {
        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-sm btn-danger-ghost';
        delBtn.textContent = '刪除';
        delBtn.addEventListener('click', function () {
          global.GuangHeVendorRules.deleteRule(r.id);
          renderVendorRulesList();
          showVendorRuleNotice('ok', '✓ 已移除「' + r.vendorName + '」自訂規則。');
        });
        row.appendChild(delBtn);
      }

      ui.vendorRulesList.appendChild(row);
    });
  }

  function showVendorRuleNotice(type, text) {
    if (!ui.vendorRuleNotice) return;
    ui.vendorRuleNotice.classList.remove('hidden', 'ok', 'fail');
    ui.vendorRuleNotice.classList.add(type);
    ui.vendorRuleNotice.textContent = text;
  }

  function openVendorRuleModal() {
    var snap = global.GuangHeForm && global.GuangHeForm.getFormSnapshot ? global.GuangHeForm.getFormSnapshot() : {};
    var existing =
      snap.vendorName && global.GuangHeVendorRules
        ? global.GuangHeVendorRules.findMatchingRule(snap.vendorName)
        : null;

    ui.inputRuleVendor.value = snap.vendorName || '';
    ui.inputRuleKeyword.value = existing
      ? existing.matchKeyword
      : global.GuangHeVendorRules && snap.vendorName
      ? global.GuangHeVendorRules.deriveKeyword(snap.vendorName)
      : '';
    ui.selectRuleCategory.value = snap.dominantCategory || (existing && existing.defaultCategory) || '木料';

    var sampleText = (snap.sampleItems || [])
      .slice(0, 2)
      .map(function (it) {
        return it.spec + (it.quantity ? ' (' + it.quantity + ')' : '');
      })
      .filter(Boolean)
      .join('、');
    ui.inputRuleSample.value = sampleText || (existing ? existing.sampleSpec : '');
    ui.inputRuleNote.value = existing ? existing.note : '';

    ui.vendorRuleNotice.classList.add('hidden');
    renderVendorRulesList();
    ui.vendorRuleModal.classList.remove('hidden');
  }

  function closeVendorRuleModal() {
    if (ui.vendorRuleModal) ui.vendorRuleModal.classList.add('hidden');
  }

  function handleSaveVendorRule() {
    if (!global.GuangHeVendorRules) return;
    try {
      global.GuangHeVendorRules.upsertRule({
        vendorName: ui.inputRuleVendor.value,
        matchKeyword: ui.inputRuleKeyword.value,
        defaultCategory: ui.selectRuleCategory.value,
        lockCategory: Boolean(ui.selectRuleCategory.value),
        sampleSpec: ui.inputRuleSample.value,
        note: ui.inputRuleNote.value
      });
      renderVendorRulesList();
      showVendorRuleNotice(
        'ok',
        '✓ 已記住「' + ui.inputRuleVendor.value.trim() + '」專屬規則！下次不論用哪個模型辨識都會自動套用。'
      );
    } catch (err) {
      showVendorRuleNotice('fail', '✕ ' + (err && err.message ? err.message : '儲存失敗'));
    }
  }

  function handleRotateAccessKey() {
    if (!window.confirm('確定要產生新的專屬密鑰嗎？\n舊的分享連結與已登入的手機都會立刻失效，需要重新掃描新的 QR Code。')) {
      return;
    }
    ui.btnRotateKey.disabled = true;
    fetch('/api/rotate-key', { method: 'POST', cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('更換密鑰失敗');
        return res.json();
      })
      .then(function (info) {
        renderConnectionInfo(info);
        showMobileNotice('ok', '✓ 已更換新密鑰並更新 QR Code，舊網址已全部作廢。');
      })
      .catch(function (err) {
        showMobileNotice('fail', '✕ ' + (err && err.message ? err.message : '更換密鑰失敗'));
      })
      .finally(function () {
        ui.btnRotateKey.disabled = false;
      });
  }

  function bindEvents() {
    ui.inputCamera.addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) {
        handleIncomingFile(e.target.files[0], true);
        e.target.value = '';
      }
    });

    ui.inputFile.addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) {
        handleIncomingFile(e.target.files[0], true);
        e.target.value = '';
      }
    });

    ui.dropZone.addEventListener('click', function () {
      ui.inputFile.click();
    });

    ui.dropZone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        ui.inputFile.click();
      }
    });

    ['dragenter', 'dragover'].forEach(function (evtName) {
      ui.dropZone.addEventListener(evtName, function (e) {
        e.preventDefault();
        e.stopPropagation();
        ui.dropZone.classList.add('drag-over');
      });
    });

    ['dragleave', 'drop'].forEach(function (evtName) {
      ui.dropZone.addEventListener(evtName, function (e) {
        e.preventDefault();
        e.stopPropagation();
        ui.dropZone.classList.remove('drag-over');
      });
    });

    ui.dropZone.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (files && files[0]) {
        handleIncomingFile(files[0], true);
      }
    });

    document.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            handleIncomingFile(file, true);
            break;
          }
        }
      }
    });

    if (ui.chkCropBeforeScan) {
      ui.chkCropBeforeScan.addEventListener('change', function () {
        state.settings.cropBeforeScan = ui.chkCropBeforeScan.checked;
        saveSettingsToStorage();
      });
    }

    ui.btnCrop.addEventListener('click', function () {
      var src = state.originalFile || state.currentFile;
      if (!src || state.isScanning) return;
      openCropperForFile(src);
    });

    ui.btnRotate.addEventListener('click', function () {
      if (!state.currentFile || state.isScanning) return;
      state.rotationDeg = (state.rotationDeg + 90) % 360;
      processCurrentFile(false);
    });

    ui.btnRescan.addEventListener('click', function () {
      if (!state.currentFile || state.isScanning) return;
      processCurrentFile(true);
    });

    ui.previewImageWrap.addEventListener('click', function () {
      if (ui.previewImage.src) {
        ui.lightboxModal.classList.remove('hidden');
      }
    });

    ui.btnCloseLightbox.addEventListener('click', function () {
      ui.lightboxModal.classList.add('hidden');
    });

    ui.lightboxModal.addEventListener('click', function (e) {
      if (e.target === ui.lightboxModal) {
        ui.lightboxModal.classList.add('hidden');
      }
    });

    ui.btnMobileConnect.addEventListener('click', openMobileModal);
    ui.btnCloseMobile.addEventListener('click', closeMobileModal);
    ui.btnDoneMobile.addEventListener('click', closeMobileModal);
    ui.btnRefreshConnect.addEventListener('click', function () {
      fetchConnectionInfo(false);
    });
    ui.btnRotateKey.addEventListener('click', handleRotateAccessKey);
    ui.btnCopyPublic.addEventListener('click', function () {
      copyUrlInput(ui.inputPublicUrl, '永久固定 HTTPS 網址');
    });
    ui.btnCopyLan.addEventListener('click', function () {
      copyUrlInput(ui.inputLanUrl, '同 Wi-Fi 區網網址');
    });

    ui.mobileModal.addEventListener('click', function (e) {
      if (e.target === ui.mobileModal) {
        closeMobileModal();
      }
    });

    ui.btnApiStatus.addEventListener('click', openSettingsModal);
    ui.btnDemo.addEventListener('click', loadDemoData);
    ui.btnPrint.addEventListener('click', handlePrint);
    ui.btnLearnVendor.addEventListener('click', openVendorRuleModal);
    ui.btnCloseVendorRule.addEventListener('click', closeVendorRuleModal);
    ui.btnCancelVendorRule.addEventListener('click', closeVendorRuleModal);
    ui.btnSaveVendorRule.addEventListener('click', handleSaveVendorRule);
    ui.vendorRuleModal.addEventListener('click', function (e) {
      if (e.target === ui.vendorRuleModal) closeVendorRuleModal();
    });

    ui.btnAddRow.addEventListener('click', function () {
      global.GuangHeForm.addRow();
    });
    ui.btnClearForm.addEventListener('click', function () {
      if (window.confirm('確定要清空目前採購驗收單的所有欄位嗎？')) {
        global.GuangHeForm.clearForm();
        ui.statusBanner.classList.add('hidden');
      }
    });

    ui.btnCloseSettings.addEventListener('click', closeSettingsModal);
    ui.btnCancelSettings.addEventListener('click', closeSettingsModal);
    ui.btnSaveSettings.addEventListener('click', saveSettingsFromModal);
    ui.btnTestApi.addEventListener('click', handleTestConnection);
    ui.btnRefreshModels.addEventListener('click', handleRefreshModels);

    ui.btnToggleKey.addEventListener('click', function () {
      if (ui.inputApiKey.type === 'password') {
        ui.inputApiKey.type = 'text';
        ui.btnToggleKey.textContent = '隱藏';
      } else {
        ui.inputApiKey.type = 'password';
        ui.btnToggleKey.textContent = '顯示';
      }
    });

    ui.settingsModal.addEventListener('click', function (e) {
      if (e.target === ui.settingsModal) {
        closeSettingsModal();
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeSettingsModal();
        closeMobileModal();
        closeVendorRuleModal();
        if (global.GuangHeCropper) global.GuangHeCropper.close();
        ui.lightboxModal.classList.add('hidden');
      }
    });
  }

  function registerServiceWorker() {
    if (
      'serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ) {
      navigator.serviceWorker.register('sw.js').catch(function () {
        // 離線快取註冊失敗不影響主功能
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheUI();
    global.GuangHeForm.init();
    loadSettings();
    bindEvents();
    registerServiceWorker();
    if (isLocalServerContext()) {
      fetchConnectionInfo(true);
    } else if (location.protocol === 'https:' || location.protocol === 'http:') {
      if (global.GuangHeAuth && global.GuangHeAuth.isUnlocked()) {
        renderCloudShareMode();
      }
      window.addEventListener('guanghe:unlocked', function () {
        renderCloudShareMode();
      });
    }
  });
})(window);
