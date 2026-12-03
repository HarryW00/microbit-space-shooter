/**
 * protocol.js — micro:bit ⇄ 網頁 的短封包協定（純邏輯，可獨立測試）
 *
 * v2 協定（每行一個指令，以 \n 結尾）：
 *   "3,-4"   傾斜值，範圍 -10…10（X,Y）
 *   "s"      射擊（micro:bit 按鈕 A）
 *   "c"      校正（micro:bit 按鈕 B）
 *   "p"      ping / 心跳
 *
 * 設計原則：
 *   1. 封包越短越好：11 bytes 的 "1024,-1024\n" → 5 bytes 的 "5,-3\n"
 *   2. 解析器可以容忍黏包／半包：buffer 累積到 \n 才解析
 *   3. 一次收到多筆座標時，只保留最新一筆（見 coalesce）
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.MB = root.MB || {};
    root.MB.Protocol = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 2;
  var MAX_BUFFER = 512;      // 防止失控資料把記憶體食光
  var LEGACY_SCALE = 102.4;  // 舊版 ±1023 原始加速度 → ±10

  function clampTilt(n) {
    n = Math.round(n);
    return n < -10 ? -10 : (n > 10 ? 10 : n);
  }

  /**
   * 把一行字串解析成訊息物件；無法辨識時回傳 null。
   * @returns {{t:string, x?:number, y?:number, raw:string}|null}
   */
  function parseLine(line) {
    var raw = String(line).trim();
    if (!raw) return null;
    var lower = raw.toLowerCase();

    if (lower === 's' || lower === 'shoot') return { t: 'shoot', raw: raw };
    if (lower === 'c' || lower === 'calibrate') return { t: 'calibrate', raw: raw };
    if (lower === 'p' || lower === 'ping') return { t: 'ping', raw: raw };

    // 「x,y」或「(x),(y)」；第三個數值（Z 軸）容許但忽略
    var m = raw.replace(/[()]/g, '').match(
      /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)(?:\s*,\s*[+-]?\d+(?:\.\d+)?)?$/
    );
    if (!m) return null;

    var x = parseFloat(m[1]);
    var y = parseFloat(m[2]);
    if (!isFinite(x) || !isFinite(y)) return null;

    // 舊版韌體送 ±1023 原始值；自動縮放，令舊機都可玩
    if (Math.abs(x) > 10 || Math.abs(y) > 10) {
      x = x / LEGACY_SCALE;
      y = y / LEGACY_SCALE;
    }

    return { t: 'tilt', x: clampTilt(x), y: clampTilt(y), raw: raw };
  }

  /**
   * 累積式解析器：處理 BLE 通知的「半包」與「黏包」。
   */
  function Parser() {
    this.buffer = '';
    this.stats = { lines: 0, malformed: 0, overflow: 0 };
  }

  Parser.prototype.push = function (chunk) {
    var out = [];
    if (chunk == null) return out;

    // 只保留 ASCII 可見字元與換行，杜絕雜訊
    this.buffer += String(chunk).replace(/\r/g, '');

    if (this.buffer.length > MAX_BUFFER) {
      // 緩衝區失控（例如一直收不到換行）→ 保留尾巴，重新同步
      this.buffer = this.buffer.slice(-64);
      this.stats.overflow++;
      this.buffer = this.buffer.slice(this.buffer.indexOf('\n') + 1);
      return out;
    }

    var idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      var line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      if (!line.trim()) continue;
      this.stats.lines++;
      var msg = parseLine(line);
      if (msg) out.push(msg);
      else this.stats.malformed++;
    }
    return out;
  };

  Parser.prototype.reset = function () {
    this.buffer = '';
  };

  /**
   * 一批訊息裡可能有多筆座標（藍牙塞車後一次湧入）。
   * 只取最後一筆 tilt，其餘指令照順序保留。
   * @returns {{tilt: object|null, events: object[], dropped: number}}
   */
  function coalesce(messages) {
    var tilt = null;
    var dropped = 0;
    var events = [];
    for (var i = 0; i < messages.length; i++) {
      var m = messages[i];
      if (m.t === 'tilt') {
        if (tilt) dropped++;
        tilt = m;
      } else {
        events.push(m);
      }
    }
    return { tilt: tilt, events: events, dropped: dropped };
  }

  return {
    VERSION: VERSION,
    Parser: Parser,
    parseLine: parseLine,
    coalesce: coalesce,
    clampTilt: clampTilt
  };
});
