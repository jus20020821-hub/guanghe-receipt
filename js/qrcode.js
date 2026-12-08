/**
 * 廣合木業｜純本機離線 QR Code 繪製模組（ISO/IEC 18004, EC Level M, V1–V10）
 * 零外部網路請求，避免將專屬授權網址傳送給第三方 QR API。
 */
(function (global) {
  'use strict';

  // GF(256) 指數與對數表（多項式 0x11D）
  var EXP = new Uint8Array(512);
  var LOG = new Uint8Array(256);
  (function initGF() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) {
      EXP[j] = EXP[j - 255];
    }
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1).fill(0);
      var factor = EXP[i];
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(data, ecCount) {
    var gen = rsGeneratorPoly(ecCount);
    var res = new Uint8Array(ecCount);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      for (var j = 0; j < ecCount - 1; j++) {
        res[j] = res[j + 1] ^ gfMul(gen[j + 1], factor);
      }
      res[ecCount - 1] = gfMul(gen[ecCount], factor);
    }
    return res;
  }

  // Versions 1..10, Error Correction Level M: [totalDataBytes, ecPerBlock, [[blockCount, dataPerBlock], ...], alignmentCoords]
  var VERSION_TABLE = [
    null,
    { dataBytes: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
    { dataBytes: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
    { dataBytes: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
    { dataBytes: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
    { dataBytes: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
    { dataBytes: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
    { dataBytes: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
    { dataBytes: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
    { dataBytes: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
    { dataBytes: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
  ];

  // Format info bits for EC Level M (00) + mask 0..7 (precomputed ISO 18004 BCH(15,5) ^ 0x5412)
  var FORMAT_BITS_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0
  ];

  // Version info bits for V7..V10 (ISO 18004 BCH(18,6))
  var VERSION_BITS = {
    7: 0x07c94,
    8: 0x085bc,
    9: 0x09a99,
    10: 0x0a4d3
  };

  function toUtf8Bytes(str) {
    if (typeof TextEncoder === 'function') {
      return Array.from(new TextEncoder().encode(str));
    }
    var utf8 = unescape(encodeURIComponent(str));
    var out = [];
    for (var i = 0; i < utf8.length; i++) out.push(utf8.charCodeAt(i));
    return out;
  }

  function chooseVersion(byteLen) {
    for (var v = 1; v <= 10; v++) {
      var charCountBits = v <= 9 ? 8 : 16;
      var neededBits = 4 + charCountBits + byteLen * 8;
      if (neededBits <= VERSION_TABLE[v].dataBytes * 8) {
        return v;
      }
    }
    throw new Error('網址過長，超出 QR Code V10 容量');
  }

  function buildCodewords(bytes, version) {
    var spec = VERSION_TABLE[version];
    var bits = [];

    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Byte mode indicator (0100)
    pushBits(0x4, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    var capacityBits = spec.dataBytes * 8;
    // Terminator (up to 4 zero bits)
    var termLen = Math.min(4, capacityBits - bits.length);
    pushBits(0, termLen);
    // Byte alignment
    while (bits.length % 8 !== 0) bits.push(0);

    // Pad bytes 0xEC, 0x11
    var padToggle = true;
    while (bits.length < capacityBits) {
      pushBits(padToggle ? 0xec : 0x11, 8);
      padToggle = !padToggle;
    }

    var data = new Uint8Array(spec.dataBytes);
    for (var b = 0; b < spec.dataBytes; b++) {
      var val = 0;
      for (var k = 0; k < 8; k++) {
        val = (val << 1) | bits[b * 8 + k];
      }
      data[b] = val;
    }

    // Split into RS blocks & interleave
    var dataBlocks = [];
    var ecBlocks = [];
    var offset = 0;
    for (var g = 0; g < spec.blocks.length; g++) {
      var count = spec.blocks[g][0];
      var dLen = spec.blocks[g][1];
      for (var n = 0; n < count; n++) {
        var block = data.slice(offset, offset + dLen);
        offset += dLen;
        dataBlocks.push(block);
        ecBlocks.push(rsComputeEC(block, spec.ecPerBlock));
      }
    }

    var maxDataLen = 0;
    for (var m = 0; m < dataBlocks.length; m++) {
      if (dataBlocks[m].length > maxDataLen) maxDataLen = dataBlocks[m].length;
    }

    var interleaved = [];
    for (var c = 0; c < maxDataLen; c++) {
      for (var blk = 0; blk < dataBlocks.length; blk++) {
        if (c < dataBlocks[blk].length) interleaved.push(dataBlocks[blk][c]);
      }
    }
    for (var e = 0; e < spec.ecPerBlock; e++) {
      for (var eblk = 0; eblk < ecBlocks.length; eblk++) {
        interleaved.push(ecBlocks[eblk][e]);
      }
    }

    return interleaved;
  }

  function createMatrix(size) {
    var m = [];
    for (var y = 0; y < size; y++) {
      m.push(new Int8Array(size)); // 0=empty, 1=white, 2=black, -1=reserved white, -2=reserved black
    }
    return m;
  }

  function setFunctionModule(matrix, x, y, isDark) {
    if (y >= 0 && y < matrix.length && x >= 0 && x < matrix.length) {
      matrix[y][x] = isDark ? -2 : -1;
    }
  }

  function drawFinder(matrix, cx, cy) {
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx;
        var y = cy + dy;
        if (x < 0 || y < 0 || x >= matrix.length || y >= matrix.length) continue;
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        var dark = dist !== 2 && dist !== 4;
        setFunctionModule(matrix, x, y, dark);
      }
    }
  }

  function drawAlignment(matrix, cx, cy) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunctionModule(matrix, cx + dx, cy + dy, dist !== 1);
      }
    }
  }

  function drawFormatBits(matrix, maskIndex) {
    var size = matrix.length;
    var bits = FORMAT_BITS_M[maskIndex];

    // Around top-left finder
    for (var i = 0; i <= 5; i++) setFunctionModule(matrix, 8, i, ((bits >>> i) & 1) !== 0);
    setFunctionModule(matrix, 8, 7, ((bits >>> 6) & 1) !== 0);
    setFunctionModule(matrix, 8, 8, ((bits >>> 7) & 1) !== 0);
    setFunctionModule(matrix, 7, 8, ((bits >>> 8) & 1) !== 0);
    for (var j = 9; j < 15; j++) setFunctionModule(matrix, 14 - j, 8, ((bits >>> j) & 1) !== 0);

    // Split between top-right & bottom-left
    for (var k = 0; k < 8; k++) setFunctionModule(matrix, size - 1 - k, 8, ((bits >>> k) & 1) !== 0);
    for (var m = 8; m < 15; m++) setFunctionModule(matrix, 8, size - 15 + m, ((bits >>> m) & 1) !== 0);
    // Dark module
    setFunctionModule(matrix, 8, size - 8, true);
  }

  function drawVersionBits(matrix, version) {
    if (version < 7) return;
    var size = matrix.length;
    var bits = VERSION_BITS[version];
    for (var i = 0; i < 18; i++) {
      var dark = ((bits >>> i) & 1) !== 0;
      var a = size - 11 + (i % 3);
      var b = Math.floor(i / 3);
      setFunctionModule(matrix, a, b, dark);
      setFunctionModule(matrix, b, a, dark);
    }
  }

  function maskCondition(maskIndex, x, y) {
    switch (maskIndex) {
      case 0: return (y + x) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (y + x) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return ((y * x) % 2) + ((y * x) % 3) === 0;
      case 6: return (((y * x) % 2) + ((y * x) % 3)) % 2 === 0;
      case 7: return (((y + x) % 2) + ((y * x) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function buildQrMatrix(text) {
    var bytes = toUtf8Bytes(String(text || ''));
    var version = chooseVersion(bytes.length);
    var size = version * 4 + 17;
    var codewords = buildCodewords(bytes, version);

    var base = createMatrix(size);

    // Timing patterns
    for (var i = 0; i < size; i++) {
      setFunctionModule(base, 6, i, i % 2 === 0);
      setFunctionModule(base, i, 6, i % 2 === 0);
    }

    // Finder patterns
    drawFinder(base, 3, 3);
    drawFinder(base, size - 4, 3);
    drawFinder(base, 3, size - 4);

    // Alignment patterns
    var coords = VERSION_TABLE[version].align;
    for (var r = 0; r < coords.length; r++) {
      for (var c = 0; c < coords.length; c++) {
        var isCorner =
          (r === 0 && c === 0) ||
          (r === 0 && c === coords.length - 1) ||
          (r === coords.length - 1 && c === 0);
        if (!isCorner) {
          drawAlignment(base, coords[c], coords[r]);
        }
      }
    }

    // Reserve format & version areas
    drawFormatBits(base, 0);
    drawVersionBits(base, version);

    // Place data bits in zigzag columns
    var bitIndex = 0;
    var totalBits = codewords.length * 8;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        var y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        for (var dx = 0; dx < 2; dx++) {
          var x = right - dx;
          if (base[y][x] === 0) {
            var bit = false;
            if (bitIndex < totalBits) {
              bit = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
              bitIndex++;
            }
            base[y][x] = bit ? 2 : 1;
          }
        }
      }
    }

    // Evaluate masks 0..7 and pick lowest dark-balance / run-length penalty
    var bestMask = 0;
    var bestPenalty = Infinity;
    var bestGrid = null;

    for (var mask = 0; mask < 8; mask++) {
      var grid = [];
      for (var gy = 0; gy < size; gy++) {
        var row = new Uint8Array(size);
        for (var gx = 0; gx < size; gx++) {
          var cell = base[gy][gx];
          if (cell < 0) {
            row[gx] = cell === -2 ? 1 : 0;
          } else {
            var dark = cell === 2;
            if (maskCondition(mask, gx, gy)) dark = !dark;
            row[gx] = dark ? 1 : 0;
          }
        }
        grid.push(row);
      }

      // Overwrite exact format bits for this mask
      var tmp = createMatrix(size);
      drawFormatBits(tmp, mask);
      for (var fy = 0; fy < size; fy++) {
        for (var fx = 0; fx < size; fx++) {
          if (tmp[fy][fx] < 0) {
            grid[fy][fx] = tmp[fy][fx] === -2 ? 1 : 0;
          }
        }
      }

      // Penalty score (runs + 2x2 blocks + balance)
      var penalty = 0;
      var darkCount = 0;
      for (var py = 0; py < size; py++) {
        var runColor = grid[py][0];
        var runLen = 1;
        for (var px = 1; px < size; px++) {
          if (grid[py][px] === runColor) {
            runLen++;
          } else {
            if (runLen >= 5) penalty += 3 + (runLen - 5);
            runColor = grid[py][px];
            runLen = 1;
          }
        }
        if (runLen >= 5) penalty += 3 + (runLen - 5);

        for (var bx = 0; bx < size; bx++) {
          if (grid[py][bx]) darkCount++;
          if (
            py < size - 1 &&
            bx < size - 1 &&
            grid[py][bx] === grid[py][bx + 1] &&
            grid[py][bx] === grid[py + 1][bx] &&
            grid[py][bx] === grid[py + 1][bx + 1]
          ) {
            penalty += 3;
          }
        }
      }
      for (var cx2 = 0; cx2 < size; cx2++) {
        var colColor = grid[0][cx2];
        var colLen = 1;
        for (var cy2 = 1; cy2 < size; cy2++) {
          if (grid[cy2][cx2] === colColor) {
            colLen++;
          } else {
            if (colLen >= 5) penalty += 3 + (colLen - 5);
            colColor = grid[cy2][cx2];
            colLen = 1;
          }
        }
        if (colLen >= 5) penalty += 3 + (colLen - 5);
      }
      var pct = Math.abs((darkCount * 100) / (size * size) - 50);
      penalty += Math.floor(pct / 5) * 10;

      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = mask;
        bestGrid = grid;
      }
    }

    return bestGrid;
  }

  /**
   * 將指定文字繪製到 <canvas> 成清晰 QR Code
   */
  function renderToCanvas(canvas, text, pixelSize) {
    var grid = buildQrMatrix(text);
    var modules = grid.length;
    var quiet = 4;
    var totalModules = modules + quiet * 2;
    var targetPx = pixelSize || 200;
    var scale = Math.max(2, Math.floor(targetPx / totalModules));
    var finalSize = totalModules * scale;

    canvas.width = finalSize;
    canvas.height = finalSize;

    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, finalSize, finalSize);
    ctx.fillStyle = '#0f172a';

    for (var y = 0; y < modules; y++) {
      for (var x = 0; x < modules; x++) {
        if (grid[y][x]) {
          ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
        }
      }
    }
  }

  global.GuangHeQR = {
    renderToCanvas: renderToCanvas,
    buildQrMatrix: buildQrMatrix
  };
})(window);
