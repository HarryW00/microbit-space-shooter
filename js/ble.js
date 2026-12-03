/**
 * ble.js — Web Bluetooth UART 連線管理
 *
 * 重點：
 *   • 自動辨認 notify / write 特性，不硬編 UUID 方向（micro:bit 與 Nordic 命名相反）
 *   • 通知一到就丟給 Parser，容忍半包／黏包
 *   • 同一批資料如果有多筆座標，只取最新一筆（避免「追舊數」）
 *   • 統計封包頻率、間隔、丟棄數量，方便課堂觀察延遲
 */
(function (root) {
  'use strict';
  var MB = root.MB = root.MB || {};
  var P = MB.Protocol;

  var UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  var FALLBACK_TX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  var FALLBACK_RX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

  var Ble = {
    device: null,
    tx: null,
    rx: null,
    connected: false,
    parser: new P.Parser(),
    listeners: {},
    stats: {
      packets: 0,
      samples: 0,
      dropped: 0,
      malformed: 0,
      lastRaw: '',
      gapMs: 0,
      hz: 0,
      lastAt: 0
    },
    _times: [],
    _connecting: false,

    on: function (evt, fn) {
      (this.listeners[evt] = this.listeners[evt] || []).push(fn);
      return this;
    },

    emit: function (evt, data) {
      var list = this.listeners[evt];
      if (!list) return;
      for (var i = 0; i < list.length; i++) {
        try { list[i](data); } catch (e) { console.error('[ble] listener', e); }
      }
    },

    supported: function () {
      return !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
    },

    connect: async function () {
      if (this._connecting) return false;
      if (!this.supported()) {
        this.emit('status', {
          tone: 'error',
          text: '此瀏覽器不支援 Web Bluetooth，請用 Chrome 或 Edge（桌面 / Android）'
        });
        return false;
      }

      this._connecting = true;
      try {
        this.emit('status', { tone: 'busy', text: '搜尋 micro:bit 中…請在彈出視窗選擇裝置' });

        this.device = await navigator.bluetooth.requestDevice({
          filters: [
            { namePrefix: 'BBC micro:bit' },
            { namePrefix: 'micro:bit' }
          ],
          optionalServices: [UART_SERVICE]
        });

        var self = this;
        this.device.addEventListener('gattserverdisconnected', function () {
          self.handleDisconnect();
        });

        this.emit('status', { tone: 'busy', text: '配對中…建立 GATT 連線' });
        var server = await this.device.gatt.connect();
        var service = await server.getPrimaryService(UART_SERVICE);

        // 用 properties 判斷方向，比死記 UUID 可靠
        var chars = await service.getCharacteristics();
        var tx = null, rx = null;
        for (var i = 0; i < chars.length; i++) {
          var c = chars[i];
          var p = c.properties || {};
          if (!tx && (p.notify || p.indicate)) tx = c;
          if (!rx && (p.write || p.writeWithoutResponse)) rx = c;
        }
        if (!tx) tx = await service.getCharacteristic(FALLBACK_TX);
        if (!rx) {
          try { rx = await service.getCharacteristic(FALLBACK_RX); } catch (e) { rx = null; }
        }
        if (!tx) throw new Error('找不到可接收的 UART 特性');

        this.tx = tx;
        this.rx = rx;
        this.parser.reset();
        this._times = [];
        this.stats.lastAt = performance.now();
        this.stats.packets = 0;
        this.stats.samples = 0;
        this.stats.dropped = 0;
        this.stats.malformed = 0;
        this.stats.hz = 0;
        this.stats.gapMs = 0;

        tx.addEventListener('characteristicvaluechanged', function (e) {
          self.handleNotification(e.target.value);
        });
        await tx.startNotifications();

        this.connected = true;
        this.emit('connected', { name: this.device.name || 'micro:bit' });
        this.emit('status', {
          tone: 'ok',
          text: '已連接：' + (this.device.name || 'micro:bit') + ' — 傾斜手掣開始遊戲'
        });
        return true;
      } catch (err) {
        // 使用者按取消亦會入嚟：只顯示簡短訊息
        var msg = (err && err.message) ? err.message : String(err);
        if (/cancel|chooser|user/i.test(msg)) {
          this.emit('status', { tone: 'idle', text: '已取消連接' });
        } else {
          this.emit('status', { tone: 'error', text: '連接失敗：' + msg });
        }
        console.error('[ble] connect', err);
        return false;
      } finally {
        this._connecting = false;
      }
    },

    disconnect: function () {
      if (this.device && this.device.gatt && this.device.gatt.connected) {
        this.device.gatt.disconnect();
      } else {
        this.handleDisconnect();
      }
    },

    handleDisconnect: function () {
      this.connected = false;
      this.tx = null;
      this.rx = null;
      this.emit('disconnected', {});
      this.emit('status', { tone: 'idle', text: 'micro:bit 已斷開，可改用鍵盤或重新連接' });
    },

    /** 收到一包 BLE 通知（DataView） */
    handleNotification: function (value) {
      if (!value) return;
      var text = new TextDecoder('utf-8').decode(value);
      this.feed(text);
    },

    /** 把字串餵入解析器；抽出來令單元測試 / 模擬器可以重用 */
    feed: function (text) {
      var now = performance.now();
      var gap = this.stats.lastAt ? now - this.stats.lastAt : 0;
      this.stats.lastAt = now;
      this.stats.packets++;
      this.stats.gapMs = gap;
      this.stats.lastRaw = String(text).trim();

      // 封包頻率：用最近 24 個時間戳計算
      this._times.push(now);
      if (this._times.length > 24) this._times.shift();
      if (this._times.length > 1) {
        var span = (this._times[this._times.length - 1] - this._times[0]) / 1000;
        this.stats.hz = span > 0 ? Math.round((this._times.length - 1) / span) : 0;
      }

      var messages = this.parser.push(text);
      this.stats.malformed = this.parser.stats.malformed;

      var batch = P.coalesce(messages);
      if (batch.tilt) {
        this.stats.samples++;
        this.emit('tilt', batch.tilt);
      }
      if (batch.dropped) this.stats.dropped += batch.dropped;

      for (var i = 0; i < batch.events.length; i++) {
        var ev = batch.events[i];
        if (ev.t === 'shoot') this.emit('shoot', ev);
        else if (ev.t === 'calibrate') this.emit('calibrate', ev);
        else if (ev.t === 'ping') this.emit('ping', ev);
      }

      this.emit('packet', this.stats);
    },

    /** 網頁 → micro:bit（本遊戲暫時只用於除錯） */
    send: async function (line) {
      if (!this.rx) return false;
      try {
        var bytes = new TextEncoder().encode(line + '\n');
        if (this.rx.properties && this.rx.properties.writeWithoutResponse && this.rx.writeValueWithoutResponse) {
          await this.rx.writeValueWithoutResponse(bytes);
        } else {
          await this.rx.writeValue(bytes);
        }
        return true;
      } catch (e) {
        console.warn('[ble] send failed', e);
        return false;
      }
    }
  };

  MB.Ble = Ble;
})(typeof self !== 'undefined' ? self : this);
