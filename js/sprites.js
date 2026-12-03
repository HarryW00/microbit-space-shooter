/**
 * sprites.js — 像素圖資料 + 預烘焙（off-screen canvas）
 *
 * 為何要「烘焙」？
 *   原本每幀用幾百次 fillRect 逐格畫圖，係最花 CPU 的一步。
 *   遊戲開始時把每個精靈畫入一個 off-screen canvas，
 *   之後每幀只需一次 drawImage()，快好幾倍。
 */
(function (root) {
  'use strict';
  var MB = root.MB = root.MB || {};

  var PALETTE = {
    W: '#ffffff',
    S: '#cbd5e1',
    G: '#7c8ba1',
    D: '#4a3b69',
    C: '#3fd0ff',
    O: '#ff9e00',
    R: '#ff3b6b',
    Y: '#ffc83d',
    A: '#c98a12',
    L: '#fff3a8',
    M: '#d8b4fe',
    P: '#7e22ce',
    E: '#70e000',
    K: '#2b9348',
    B: '#1a0926',
    N: '#243b6b',
    X: '#ff5c74'
  };

  var SPRITES = {
    // 主角戰機 15×13
    player: [
      '.......W.......',
      '......SCS......',
      '......SGS......',
      '.....SSGSS.....',
      '....SSGGGSS....',
      '...SSGGGGGSS...',
      '..SSSGGGGGSSS..',
      '.SSSSGDDDGSSSS.',
      'SSGG.RRRRR.GGSS',
      'SGG..OOOOO..GGS',
      'D....DDDDD....D',
      '.....RRRRR.....',
      '......OOO......'
    ],
    // 左右僚機 7×7
    wingman: [
      '...W...',
      '..SCS..',
      '.SSGSS.',
      'SSGGGSS',
      'D.RRR.D',
      '..OOO..',
      '...R...'
    ],
    // 黃色三眼飛碟 12×11
    ufoYellow: [
      '...MMMMMM...',
      '..M..YY..M..',
      '.M.YYYYYY.M.',
      '.M.WBWBWB.M.',
      '.M.YYYYYY.M.',
      '.M.YAAAAY.M.',
      '..SSSSSSSS..',
      '.GGGGGGGGGG.',
      '..PPPPPPPP..',
      '..P..PP..P..',
      '.P........P.'
    ],
    // 綠色獨眼外星人 12×11
    alienGreen: [
      '...MMMMMM...',
      '..M.EEEE.M..',
      '.M.EEEEEE.M.',
      '.M.EEWWEE.M.',
      '.M.EWBBWE.M.',
      '.M.EEWWEE.M.',
      '..KKKKKKKK..',
      '.PPPPPPPPPP.',
      '.E.EE..EE.E.',
      'E..K....K..E',
      '..E......E..'
    ],
    // 首領飛碟 20×12
    boss: [
      '.....MMMMMMMMMM.....',
      '....MMM.YYYY.MMM....',
      '...MM.YYYYYYYY.MM...',
      '..M.YY.WBWBWB.YY.M..',
      '..M.YYYYYYYYYYYY.M..',
      '..M.YYAAAAAAYYY.M...',
      '...M.SSSSSSSSS.M....',
      '..GGGGGGGGGGGGGGG...',
      '.GGPPPPPPPPPPPPPGG..',
      '..GGGGGGGGGGGGGG....',
      '...PP..PPPP..PP.....',
      '..P......PP......P..'
    ],
    // 金幣 8×8
    coin: [
      '..YYYY..',
      '.YLLLLY.',
      'YLYAAYLY',
      'YLYAAYLY',
      'YLYAAYLY',
      'YLYAAYLY',
      '.YAAAAY.',
      '..YYYY..'
    ]
  };

  // 快取：key = 名稱@縮放，value = 已烘焙 canvas
  var cache = {};

  function spriteSize(name) {
    var m = SPRITES[name];
    return m ? { w: m[0].length, h: m.length, matrix: m } : null;
  }

  function bake(name, scale, flatColor) {
    var key = name + '@' + scale + (flatColor ? '!' + flatColor : '');
    if (cache[key]) return cache[key];

    var def = spriteSize(name);
    if (!def) return null;

    var c = document.createElement('canvas');
    c.width = def.w * scale;
    c.height = def.h * scale;
    var g = c.getContext('2d');
    g.imageSmoothingEnabled = false;

    for (var r = 0; r < def.h; r++) {
      var row = def.matrix[r];
      for (var col = 0; col < def.w; col++) {
        var ch = row[col];
        if (ch === '.' || ch === undefined) continue;
        var color = flatColor || PALETTE[ch];
        if (!color) continue;
        g.fillStyle = color;
        g.fillRect(col * scale, r * scale, scale, scale);
      }
    }
    cache[key] = c;
    return c;
  }

  /**
   * 以中心點繪製；可傳 alpha 與白色閃光。
   */
  function draw(ctx, name, cx, cy, scale, alpha, flash) {
    var img = bake(name, scale, flash ? '#ffffff' : null);
    if (!img) return;
    var prevAlpha = ctx.globalAlpha;
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.drawImage(img, Math.round(cx - img.width / 2), Math.round(cy - img.height / 2));
    ctx.globalAlpha = prevAlpha;
  }

  function drawMatrix(ctx, matrix, cx, cy, scale) {
    var w = matrix[0].length, h = matrix.length;
    var x = Math.round(cx - (w * scale) / 2);
    var y = Math.round(cy - (h * scale) / 2);
    for (var r = 0; r < h; r++) {
      for (var c = 0; c < w; c++) {
        var ch = matrix[r][c];
        if (ch === '.' || !PALETTE[ch]) continue;
        ctx.fillStyle = PALETTE[ch];
        ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
      }
    }
  }

  /** 把精靈畫入指定 canvas（商店圖示用） */
  function paintInto(canvas, name, scale) {
    var def = spriteSize(name);
    if (!def) return;
    canvas.width = def.w * scale;
    canvas.height = def.h * scale;
    var g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawMatrix(g, def.matrix, canvas.width / 2, canvas.height / 2, scale);
  }

  MB.Sprites = {
    PALETTE: PALETTE,
    SPRITES: SPRITES,
    bake: bake,
    draw: draw,
    drawMatrix: drawMatrix,
    paintInto: paintInto,
    size: spriteSize
  };
})(typeof self !== 'undefined' ? self : this);
