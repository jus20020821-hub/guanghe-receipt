/**
 * 廣合木業｜前端 SHA-256 專屬連結與通行碼鎖
 * 僅存放不可逆的 SHA-256 雜湊值（絕不包含明文密鑰），確保公開託管下外人無法反推進入。
 */
(function (global) {
  'use strict';

  var EXPECTED_SHA256 = '53995b60e03b87a9c3d6c8d1f8bb8bf345436141045c4ff99bfae3eb15dfbb5d';
  var STORAGE_VERIFIED_KEY = 'guanghe_verified_key_v1';

  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function rotr(n, x) {
    return (x >>> n) | (x << (32 - n));
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder === 'function') {
      return Array.from(new TextEncoder().encode(str));
    }
    var utf8 = unescape(encodeURIComponent(str));
    var arr = [];
    for (var i = 0; i < utf8.length; i++) arr.push(utf8.charCodeAt(i));
    return arr;
  }

  function sha256Hex(str) {
    var msg = utf8Bytes(String(str || ''));
    var bitLen = msg.length * 8;
    msg.push(0x80);
    while (msg.length % 64 !== 56) msg.push(0);

    var highBits = Math.floor(bitLen / 0x100000000);
    var lowBits = bitLen >>> 0;
    msg.push((highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff);
    msg.push((lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff);

    var H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    var W = new Uint32Array(64);

    for (var offset = 0; offset < msg.length; offset += 64) {
      for (var i = 0; i < 16; i++) {
        W[i] =
          ((msg[offset + i * 4] << 24) |
            (msg[offset + i * 4 + 1] << 16) |
            (msg[offset + i * 4 + 2] << 8) |
            msg[offset + i * 4 + 3]) >>>
          0;
      }
      for (var t = 16; t < 64; t++) {
        var s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
        var s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
      }

      var a = H[0], b = H[1], c = H[2], d = H[3];
      var e = H[4], f = H[5], g = H[6], h = H[7];

      for (var r = 0; r < 64; r++) {
        var S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + S1 + ch + K[r] + W[r]) >>> 0;
        var S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) >>> 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }

      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }

    var hex = '';
    for (var j = 0; j < 8; j++) {
      hex += ('00000000' + H[j].toString(16)).slice(-8);
    }
    return hex;
  }

  function isLocalBypass() {
    return (
      location.protocol === 'file:' ||
      location.hostname === '127.0.0.1' ||
      location.hostname === 'localhost'
    );
  }

  function parseHashKey() {
    var rawHash = (location.hash || '').replace(/^#/, '').replace(/^\?/, '');
    if (rawHash) {
      var pairs = rawHash.split('&');
      for (var i = 0; i < pairs.length; i++) {
        var kv = pairs[i].split('=');
        if (kv[0] === 'k' || kv[0] === 'key') {
          try {
            return decodeURIComponent(kv.slice(1).join('=')).trim();
          } catch (e) {
            return kv.slice(1).join('=').trim();
          }
        }
      }
    }
    // 兼容 ?key= 查詢參數（例如從 Tailscale / 區網連入）
    try {
      var params = new URLSearchParams(location.search || '');
      var qk = params.get('k') || params.get('key');
      if (qk) return qk.trim();
    } catch (e) {
      // ignore
    }
    return '';
  }

  function getSavedKey() {
    try {
      return localStorage.getItem(STORAGE_VERIFIED_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function saveKey(k) {
    try {
      localStorage.setItem(STORAGE_VERIFIED_KEY, k);
    } catch (e) {
      // ignore
    }
  }

  var unlocked = false;
  var verifiedKey = '';

  function verifyCandidate(candidate) {
    var trimmed = String(candidate || '').trim();
    if (!trimmed) return false;
    return sha256Hex(trimmed) === EXPECTED_SHA256;
  }

  function setLockedUI(isLocked) {
    var screen = document.getElementById('auth-lock-screen');
    if (isLocked) {
      document.body.classList.add('auth-locked');
      if (screen) screen.classList.remove('hidden');
    } else {
      document.body.classList.remove('auth-locked');
      if (screen) screen.classList.add('hidden');
    }
  }

  function evaluateAccess() {
    var hashKey = parseHashKey();
    if (hashKey && verifyCandidate(hashKey)) {
      verifiedKey = hashKey;
      unlocked = true;
      saveKey(hashKey);
      setLockedUI(false);
      return true;
    }

    var saved = getSavedKey();
    if (saved && verifyCandidate(saved)) {
      verifiedKey = saved;
      unlocked = true;
      setLockedUI(false);
      return true;
    }

    if (isLocalBypass()) {
      unlocked = true;
      setLockedUI(false);
      return true;
    }

    unlocked = false;
    setLockedUI(true);
    return false;
  }

  function tryUnlock(candidate) {
    var trimmed = String(candidate || '').trim();
    if (verifyCandidate(trimmed)) {
      verifiedKey = trimmed;
      unlocked = true;
      saveKey(trimmed);
      setLockedUI(false);
      return true;
    }
    return false;
  }

  function initGate() {
    evaluateAccess();

    var form = document.getElementById('auth-unlock-form');
    var input = document.getElementById('input-auth-passcode');
    var errEl = document.getElementById('auth-lock-error');

    if (form && input) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (tryUnlock(input.value)) {
          if (errEl) errEl.classList.add('hidden');
          input.value = '';
          window.dispatchEvent(new CustomEvent('guanghe:unlocked'));
        } else {
          if (errEl) errEl.classList.remove('hidden');
          input.focus();
          input.select();
        }
      });
    }

    window.addEventListener('hashchange', function () {
      if (evaluateAccess()) {
        window.dispatchEvent(new CustomEvent('guanghe:unlocked'));
      }
    });
  }

  document.addEventListener('DOMContentLoaded', initGate);

  global.GuangHeAuth = {
    isUnlocked: function () {
      return unlocked;
    },
    getVerifiedKey: function () {
      return verifiedKey || getSavedKey();
    },
    tryUnlock: tryUnlock,
    parseHashKey: parseHashKey,
    sha256Hex: sha256Hex
  };
})(window);
