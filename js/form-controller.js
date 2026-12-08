/**
 * 廣合木業｜採購驗收單 1:1 表單控制器
 */
(function (global) {
  'use strict';

  var DEFAULT_ROW_COUNT = 10;
  var CATEGORIES = ['', '木料', '釘子', '合板'];

  var els = {};

  function cacheElements() {
    els.vendorName = document.getElementById('field-vendor-name');
    els.vendorContact = document.getElementById('field-vendor-contact');
    els.orderYear = document.getElementById('field-order-year');
    els.orderMonth = document.getElementById('field-order-month');
    els.orderDay = document.getElementById('field-order-day');
    els.receiptYear = document.getElementById('field-receipt-year');
    els.receiptMonth = document.getElementById('field-receipt-month');
    els.receiptDay = document.getElementById('field-receipt-day');
    els.replyYear = document.getElementById('field-reply-year');
    els.replyMonth = document.getElementById('field-reply-month');
    els.replyDay = document.getElementById('field-reply-day');
    els.signApprove = document.getElementById('field-sign-approve');
    els.signReview = document.getElementById('field-sign-review');
    els.signBuyer = document.getElementById('field-sign-buyer');
    els.signReceiver = document.getElementById('field-sign-receiver');
    els.tbody = document.getElementById('items-tbody');
  }

  function createItemRow(item) {
    var data = item || {};
    var needsReview = data.confidence === 'low';
    var tr = document.createElement('tr');

    // 1. 品名（下拉選擇：木料 / 釘子 / 合板）
    var tdCat = document.createElement('td');
    tdCat.className = 'cell-input';
    var select = document.createElement('select');
    select.className = 'sheet-select' + (needsReview ? ' needs-review' : '');
    select.setAttribute('aria-label', '品名');
    CATEGORIES.forEach(function (cat) {
      var opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      select.appendChild(opt);
    });
    select.value = CATEGORIES.indexOf(data.category) !== -1 ? data.category : '';
    select.addEventListener('change', function () {
      select.classList.remove('needs-review');
    });
    tdCat.appendChild(select);
    tr.appendChild(tdCat);

    // 2. 規格
    tr.appendChild(createInputCell('規格', data.spec || '', true, needsReview));

    // 3. 數量
    tr.appendChild(createInputCell('數量', data.quantity || '', true, needsReview));

    // 4. 進料檢驗 ○/╳
    tr.appendChild(createInputCell('進料檢驗結果', data.inspectResult || '', true, false));

    // 5. 進料檢驗 數據
    tr.appendChild(createInputCell('進料檢驗數據', data.inspectData || '', true, false));

    // 6. 備註
    tr.appendChild(createInputCell('備註', data.note || '', false, false));

    return tr;
  }

  function createInputCell(label, value, center, needsReview) {
    var td = document.createElement('td');
    td.className = 'cell-input';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'sheet-input' + (center ? ' text-center' : '') + (needsReview ? ' needs-review' : '');
    input.value = value;
    input.setAttribute('aria-label', label);
    input.autocomplete = 'off';
    input.addEventListener('input', function () {
      input.classList.remove('needs-review');
    });
    td.appendChild(input);
    return td;
  }

  function renderRows(items) {
    var list = Array.isArray(items) ? items : [];
    var totalRows = Math.max(DEFAULT_ROW_COUNT, list.length);
    els.tbody.innerHTML = '';

    for (var i = 0; i < totalRows; i++) {
      els.tbody.appendChild(createItemRow(list[i] || null));
    }
  }

  function syncOrderDateFromReceipt() {
    if (!global.GuangHeGemini || typeof global.GuangHeGemini.computeOrderDate !== 'function') return;
    var y = (els.receiptYear.value || '').trim();
    var m = (els.receiptMonth.value || '').trim();
    var d = (els.receiptDay.value || '').trim();
    if (!y || !m || !d) return;
    var order = global.GuangHeGemini.computeOrderDate({ year: y, month: m, day: d }, 3);
    if (order && order.year && order.month && order.day) {
      els.orderYear.value = order.year;
      els.orderMonth.value = order.month;
      els.orderDay.value = order.day;
    }
  }

  function init() {
    cacheElements();
    renderRows([]);
    [els.receiptYear, els.receiptMonth, els.receiptDay].forEach(function (inputEl) {
      if (inputEl) {
        inputEl.addEventListener('input', syncOrderDateFromReceipt);
      }
    });
  }

  function fillFromRecognition(result) {
    var data = result || {};
    els.vendorName.value = data.vendorName || '';

    var date = data.receiptDate || {};
    els.receiptYear.value = date.year || '';
    els.receiptMonth.value = date.month || '';
    els.receiptDay.value = date.day || '';

    var orderDate =
      data.orderDate ||
      (global.GuangHeGemini && typeof global.GuangHeGemini.computeOrderDate === 'function'
        ? global.GuangHeGemini.computeOrderDate(date, 3)
        : null) ||
      {};
    els.orderYear.value = orderDate.year || '';
    els.orderMonth.value = orderDate.month || '';
    els.orderDay.value = orderDate.day || '';

    renderRows(data.items || []);
  }

  function addRow() {
    var row = createItemRow(null);
    els.tbody.appendChild(row);
    var firstSelect = row.querySelector('select');
    if (firstSelect) firstSelect.focus();
  }

  function clearForm() {
    els.vendorName.value = '';
    els.vendorContact.value = '';
    els.orderYear.value = '';
    els.orderMonth.value = '';
    els.orderDay.value = '';
    els.receiptYear.value = '';
    els.receiptMonth.value = '';
    els.receiptDay.value = '';
    els.replyYear.value = '';
    els.replyMonth.value = '';
    els.replyDay.value = '';
    els.signApprove.value = '';
    els.signReview.value = '';
    els.signBuyer.value = '';
    els.signReceiver.value = '';
    renderRows([]);
  }

  function buildSuggestedFilename() {
    var vendor = (els.vendorName.value || '').trim().replace(/[\\/:*?"<>|\s]+/g, '');
    var y = (els.receiptYear.value || '').trim();
    var m = (els.receiptMonth.value || '').trim().padStart(2, '0');
    var d = (els.receiptDay.value || '').trim().padStart(2, '0');
    var datePart = y ? y + (els.receiptMonth.value ? m : '') + (els.receiptDay.value ? d : '') : '';
    var parts = ['採購驗收單'];
    if (vendor) parts.push(vendor);
    if (datePart) parts.push(datePart);
    return parts.join('_');
  }

  function getFormSnapshot() {
    var vendorName = (els.vendorName.value || '').trim();
    var rows = els.tbody ? els.tbody.querySelectorAll('tr') : [];
    var sampleItems = [];
    var catCounts = {};

    for (var i = 0; i < rows.length; i++) {
      var select = rows[i].querySelector('select');
      var inputs = rows[i].querySelectorAll('input');
      var cat = select ? select.value.trim() : '';
      var spec = inputs[0] ? inputs[0].value.trim() : '';
      var qty = inputs[1] ? inputs[1].value.trim() : '';
      if (cat || spec || qty) {
        if (cat) catCounts[cat] = (catCounts[cat] || 0) + 1;
        if (sampleItems.length < 3 && (spec || qty)) {
          sampleItems.push({ category: cat, spec: spec, quantity: qty });
        }
      }
    }

    var dominantCategory = '';
    var maxCount = 0;
    Object.keys(catCounts).forEach(function (k) {
      if (catCounts[k] > maxCount) {
        maxCount = catCounts[k];
        dominantCategory = k;
      }
    });

    return {
      vendorName: vendorName,
      dominantCategory: dominantCategory,
      sampleItems: sampleItems
    };
  }

  global.GuangHeForm = {
    init: init,
    fillFromRecognition: fillFromRecognition,
    addRow: addRow,
    clearForm: clearForm,
    buildSuggestedFilename: buildSuggestedFilename,
    getFormSnapshot: getFormSnapshot
  };
})(window);
