/**
 * sfx.js — 8-bit 音效合成（WebAudio，無外部音檔）
 * 全部即時合成，所以 GitHub Pages 唔需要載入任何 mp3。
 */
(function (root) {
  'use strict';
  var MB = root.MB = root.MB || {};

  var STORAGE_KEY = 'sms.sound';

  var Sfx = {
    ctx: null,
    master: null,
    enabled: true,

    init: function () {
      if (!this.ctx) {
        var Ctx = root.AudioContext || root.webkitAudioContext;
        if (!Ctx) return false;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    },

    setEnabled: function (on) {
      this.enabled = !!on;
      try { localStorage.setItem(STORAGE_KEY, this.enabled ? '1' : '0'); } catch (e) {}
      if (this.master) this.master.gain.value = this.enabled ? 0.5 : 0;
      if (this.enabled) this.init();
    },

    load: function () {
      try {
        var v = localStorage.getItem(STORAGE_KEY);
        if (v === '0') this.enabled = false;
      } catch (e) {}
      return this.enabled;
    },

    tone: function (f0, f1, dur, type, vol, delay) {
      if (!this.enabled) return;
      if (!this.init()) return;
      var t0 = this.ctx.currentTime + (delay || 0);
      var osc = this.ctx.createOscillator();
      var env = this.ctx.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(f0, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(vol || 0.06, t0 + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(env);
      env.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    },

    noise: function (dur, vol) {
      if (!this.enabled) return;
      if (!this.init()) return;
      var ctx = this.ctx;
      var len = Math.floor(ctx.sampleRate * dur);
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
      var src = ctx.createBufferSource();
      var g = ctx.createGain();
      g.gain.value = vol || 0.16;
      src.buffer = buf;
      src.connect(g);
      g.connect(this.master);
      src.start();
    },

    shoot: function (tier) {
      this.tone(880 + (tier || 1) * 60, 300, 0.07, 'square', 0.035);
    },
    coin: function () {
      this.tone(1180, 1560, 0.06, 'triangle', 0.05);
      this.tone(1560, 1880, 0.06, 'triangle', 0.03, 0.05);
    },
    hit: function () {
      this.tone(180, 60, 0.2, 'sawtooth', 0.08);
      this.noise(0.18, 0.12);
    },
    explode: function () {
      this.noise(0.3, 0.2);
      this.tone(160, 40, 0.28, 'sawtooth', 0.06);
    },
    bossDown: function () {
      this.noise(0.5, 0.25);
      [180, 140, 110, 70].forEach(function (f, i) {
        setTimeout(function () { Sfx.tone(f, f * 0.5, 0.22, 'sawtooth', 0.07); }, i * 90);
      });
    },
    buy: function () {
      this.tone(520, 780, 0.07, 'square', 0.05);
      this.tone(780, 1040, 0.09, 'square', 0.04, 0.06);
    },
    deny: function () {
      this.tone(200, 140, 0.12, 'square', 0.04);
    },
    levelUp: function () {
      var self = this;
      [523, 659, 784, 1046].forEach(function (f, i) {
        self.tone(f, f * 1.01, 0.1, 'square', 0.04, i * 0.075);
      });
    },
    victory: function () {
      var self = this;
      [523, 659, 784, 1046, 1318].forEach(function (f, i) {
        self.tone(f, f * 1.01, 0.16, 'square', 0.05, i * 0.13);
      });
      this.tone(131, 262, 0.7, 'triangle', 0.06, 0.1);
      this.noise(0.35, 0.08);
    },
    powerUp: function () {
      this.tone(660, 990, 0.1, 'triangle', 0.06);
      this.tone(990, 1320, 0.12, 'triangle', 0.05, 0.08);
    },
    gameOver: function () {
      var self = this;
      [440, 330, 262, 196].forEach(function (f, i) {
        self.tone(f, f * 0.98, 0.24, 'square', 0.05, i * 0.14);
      });
    }
  };

  MB.Sfx = Sfx;
})(typeof self !== 'undefined' ? self : this);
