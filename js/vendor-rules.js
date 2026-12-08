/**
 * 廣合木業｜廠商規則記憶庫（適用所有 AI 模型）
 * 提供：
 * 1. 內建常用廠商規則（松敬木業有限公司、榮廷工業社）
 * 2. 一鍵從修正後的表單學習新廠商規則，永久保存於瀏覽器 localStorage
 * 3. 自動產生極簡 Few-Shot Prompt 引導 + AI 回傳後強制校正品名分類
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'guanghe_vendor_rules_v1';

  var BUILTIN_RULES = [
    {
      id: 'builtin-songjing',
      vendorName: '松敬木業有限公司',
      matchKeyword: '松敬',
      defaultCategory: '木料',
      lockCategory: true,
      sampleSpec: '13.1尺2x2.5 (3件)、16尺2x4 (4件)',
      note: '橫式表格只取規格(長→L,寬→W,厚→T)與數量「件」→B，忽略船號/片/材積/品牌/級數/總計',
      builtin: true
    },
    {
      id: 'builtin-rongting',
      vendorName: '榮廷工業社',
      matchKeyword: '榮廷',
      defaultCategory: '釘子',
      lockCategory: true,
      sampleSpec: 'FC38 (6箱)、FS51 (10箱)',
      note: '品名欄手寫代號(如FC38/FS51)填入規格s，數量看箱數填q，忽略簽收人',
      builtin: true
    }
  ];

  function loadCustomRules() {
    try {
      if (typeof localStorage === 'undefined') return [];
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveCustomRules(list) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      }
    } catch (e) {
      // ignore
    }
  }

  function deriveKeyword(vendorName) {
    var v = String(vendorName || '').trim();
    if (!v) return '';
    var shortened = v.replace(/(股份有限公司|有限公司|工業社|企業社|木業|木材行|五金行|實業|商行|工廠)+$/g, '').trim();
    return shortened.length >= 2 ? shortened : v;
  }

  function getAllRules() {
    var custom = loadCustomRules();
    var merged = [];
    var overriddenKeys = {};

    for (var i = 0; i < custom.length; i++) {
      var c = custom[i];
      if (!c || !c.vendorName) continue;
      merged.push(c);
      overriddenKeys[String(c.matchKeyword || c.vendorName).toLowerCase()] = true;
      overriddenKeys[String(c.vendorName).toLowerCase()] = true;
    }

    for (var j = 0; j < BUILTIN_RULES.length; j++) {
      var b = BUILTIN_RULES[j];
      var bk = b.matchKeyword.toLowerCase();
      var bv = b.vendorName.toLowerCase();
      if (!overriddenKeys[bk] && !overriddenKeys[bv]) {
        merged.push(b);
      }
    }

    return merged;
  }

  function upsertRule(ruleObj) {
    var vendorName = String((ruleObj && ruleObj.vendorName) || '').trim();
    if (!vendorName) {
      throw new Error('請填寫廠商名稱');
    }

    var keyword = String((ruleObj && ruleObj.matchKeyword) || '').trim() || deriveKeyword(vendorName);
    var defaultCategory = String((ruleObj && ruleObj.defaultCategory) || '').trim();
    var allowedCats = ['木料', '釘子', '合板'];
    if (allowedCats.indexOf(defaultCategory) === -1) {
      defaultCategory = '';
    }

    var entry = {
      id: (ruleObj && ruleObj.id) || 'custom-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      vendorName: vendorName,
      matchKeyword: keyword,
      defaultCategory: defaultCategory,
      lockCategory: Boolean(defaultCategory && (ruleObj.lockCategory !== false)),
      sampleSpec: String((ruleObj && ruleObj.sampleSpec) || '').trim().slice(0, 80),
      note: String((ruleObj && ruleObj.note) || '').trim().slice(0, 120),
      builtin: false,
      updatedAt: new Date().toISOString()
    };

    var custom = loadCustomRules();
    var replaced = false;
    var kwLower = keyword.toLowerCase();
    var vnLower = vendorName.toLowerCase();

    for (var i = 0; i < custom.length; i++) {
      var cur = custom[i];
      if (
        cur.id === entry.id ||
        String(cur.matchKeyword || '').toLowerCase() === kwLower ||
        String(cur.vendorName || '').toLowerCase() === vnLower
      ) {
        entry.id = cur.id;
        custom[i] = entry;
        replaced = true;
        break;
      }
    }

    if (!replaced) {
      custom.unshift(entry);
    }

    saveCustomRules(custom);
    return getAllRules();
  }

  function deleteRule(id) {
    var custom = loadCustomRules().filter(function (r) {
      return r && r.id !== id;
    });
    saveCustomRules(custom);
    return getAllRules();
  }

  function findMatchingRule(vendorName) {
    var target = String(vendorName || '').trim().toLowerCase();
    if (!target) return null;

    var all = getAllRules();
    var best = null;
    var bestLen = 0;

    for (var i = 0; i < all.length; i++) {
      var r = all[i];
      var kw = String(r.matchKeyword || '').trim().toLowerCase();
      var vn = String(r.vendorName || '').trim().toLowerCase();

      if (kw && target.indexOf(kw) !== -1 && kw.length > bestLen) {
        best = r;
        bestLen = kw.length;
      } else if (vn && (target.indexOf(vn) !== -1 || vn.indexOf(target) !== -1) && vn.length > bestLen) {
        best = r;
        bestLen = vn.length;
      }
    }

    return best;
  }

  function buildPromptHints() {
    var rules = getAllRules().slice(0, 15);
    if (rules.length === 0) return '';

    var lines = ['【已知廠商專屬規則】'];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var parts = [];
      if (r.lockCategory && r.defaultCategory) {
        parts.push('品名c必填"' + r.defaultCategory + '"');
      }
      if (r.note) {
        parts.push(r.note);
      }
      if (r.sampleSpec) {
        parts.push('範例:' + r.sampleSpec);
      }
      if (parts.length > 0) {
        lines.push('- 廠商含「' + r.matchKeyword + '」：' + parts.join('；'));
      }
    }
    return lines.length > 1 ? lines.join('\n') : '';
  }

  function applyPostRules(vendorName, items) {
    var rule = findMatchingRule(vendorName);
    var list = Array.isArray(items) ? items : [];
    if (!rule || !rule.lockCategory || !rule.defaultCategory) {
      return { rule: rule, items: list };
    }

    var updated = list.map(function (it) {
      return {
        category: rule.defaultCategory,
        spec: it.spec,
        quantity: it.quantity,
        confidence: it.confidence
      };
    });

    return { rule: rule, items: updated };
  }

  global.GuangHeVendorRules = {
    getAllRules: getAllRules,
    upsertRule: upsertRule,
    deleteRule: deleteRule,
    findMatchingRule: findMatchingRule,
    buildPromptHints: buildPromptHints,
    applyPostRules: applyPostRules,
    deriveKeyword: deriveKeyword
  };
})(window);
