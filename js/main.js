/**
 * main.js — 介面接線、主迴圈、遙測面板
 *
 * 主迴圈用「固定時間步 + accumulator」：
 *   • 遊戲邏輯永遠以 1/60 秒前進，120Hz 螢幕唔會令遊戲快一倍
 *   • 畫面每幀重畫，玩家位置用 alpha 插值 → 藍牙 25Hz 都順滑
 */
(function (root) {
  'use strict';
  var MB = root.MB;
  var Game = MB.Game;
  var Ble = MB.Ble;
  var Shop = MB.Shop;
  var Sfx = MB.Sfx;

  var STEP = 1 / 60;
  var RECORD_KEY = 'sms.records.v1';

  var $ = function (id) { return document.getElementById(id); };

  var els = {
    layerTitle: $('layer-title'),
    layerOver: $('layer-over'),
    layerWin: $('layer-win'),
    layerPause: $('layer-pause'),
    pauseBtn: $('btn-pause'),
    status: $('status'),
    linkState: $('link-state'),
    linkText: $('link-text'),
    liveTag: $('live-tag'),
    axVal: $('ax-val'), ayVal: $('ay-val'),
    axBar: $('ax-bar'), ayBar: $('ay-bar'),
    rate: $('rate-val'), gap: $('gap-val'), drop: $('drop-val'),
    fps: $('fps-val'), fpsReadout: $('fps-readout'),
    raw: $('raw-val'),
    sens: $('sens'), sensLabel: $('sens-val'),
    soundBtn: $('btn-sound'),
    canvas: $('game')
  };

  var records = loadRecords();
  var quitArmed = false;
  var quitTimer = null;

  function loadRecords() {
    try {
      var raw = localStorage.getItem(RECORD_KEY);
      var r = raw ? JSON.parse(raw) : null;
      if (r && typeof r.best === 'number') {
        return { best: r.best, wave: r.wave || 0, cleared: !!r.cleared };
      }
    } catch (e) {}
    return { best: 0, wave: 0, cleared: false };
  }

  function saveRecords() {
    try { localStorage.setItem(RECORD_KEY, JSON.stringify(records)); } catch (e) {}
  }

  function setStatus(text, tone) {
    els.status.textContent = text;
    els.status.dataset.tone = tone || 'idle';
  }

  function setLink(on, text) {
    els.linkState.dataset.state = on ? 'on' : 'off';
    els.linkText.textContent = text;
  }

  function showTitle() {
    els.layerTitle.hidden = false;
    els.layerOver.hidden = true;
    els.layerWin.hidden = true;
    els.layerPause.hidden = true;
    els.pauseBtn.hidden = true;
    resetQuit();
    $('title-best').textContent = records.best;
    $('title-wave').textContent = records.wave;
    $('title-cleared').hidden = !records.cleared;
    Game.state = 'title';
  }

  function startGame() {
    Sfx.init();
    els.layerTitle.hidden = true;
    els.layerOver.hidden = true;
    els.layerWin.hidden = true;
    els.layerPause.hidden = true;
    els.pauseBtn.hidden = false;
    resetQuit();
    Shop.close();
    Game.start();
    els.canvas.focus({ preventScroll: true });
  }

  function resetQuit() {
    quitArmed = false;
    clearTimeout(quitTimer);
    var b = $('btn-quit');
    if (!b) return;
    b.textContent = '放棄任務';
    b.classList.remove('is-armed');
  }

  function pauseGame() {
    if (Game.state !== 'playing') return;
    Game.state = 'paused';
    Game.setPointer(Game.pointer.x, Game.pointer.y, false);
    els.layerPause.hidden = false;
    els.pauseBtn.hidden = true;
    resetQuit();
  }

  function resumeGame() {
    if (Game.state !== 'paused') return;
    Game.state = 'playing';
    els.layerPause.hidden = true;
    els.pauseBtn.hidden = false;
    resetQuit();
    els.canvas.focus({ preventScroll: true });
  }

  function quitGame() {
    els.layerPause.hidden = true;
    resetQuit();
    Game.abandon();
    showTitle();
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  function commitRecord(data) {
    var isRecord = data.score > records.best;
    if (isRecord) {
      records.best = data.score;
      records.wave = Math.max(records.wave, data.wave);
    } else if (data.wave > records.wave) {
      records.wave = data.wave;
    }
    saveRecords();
    $('title-best').textContent = records.best;
    $('title-wave').textContent = records.wave;
    return isRecord;
  }

  function showGameOver(data) {
    $('over-score').textContent = data.score;
    $('over-wave').textContent = data.wave;
    $('over-coins').textContent = data.coins;
    $('over-kills').textContent = data.kills;

    var isRecord = commitRecord(data);
    $('over-new').hidden = !isRecord;
    $('over-best').textContent = records.best;

    els.pauseBtn.hidden = true;
    els.layerPause.hidden = true;
    els.layerOver.hidden = false;
  }

  function showVictory(data) {
    records.cleared = true;
    var isRecord = commitRecord(data);

    $('win-score').textContent = data.score;
    $('win-wave').textContent = data.wave;
    $('win-kills').textContent = data.kills;
    $('win-time').textContent = formatTime(data.time);
    $('win-rank').textContent = data.rank;
    $('win-reason').textContent = data.reason === 'upgrades'
      ? '全部裝備滿級 — 火力全開'
      : '第 ' + data.wave + ' 波完成 — 星域已清空';
    $('win-best').textContent = '最佳 ' + records.best + ' 分' + (isRecord ? ' · 新紀錄' : '');
    $('title-cleared').hidden = false;

    els.pauseBtn.hidden = true;
    els.layerPause.hidden = true;
    els.layerWin.hidden = false;
  }

  /* ------------------------------------------------------------------ */
  /* 遙測：每 125ms 才寫一次 DOM（唔好每個藍牙封包都改 DOM）             */
  /* ------------------------------------------------------------------ */

  function drawAxis(bar, value) {
    var v = Math.max(-10, Math.min(10, value || 0));
    var pct = Math.abs(v) * 5; // 50% = 滿刻度
    bar.style.width = pct + '%';
    bar.style.left = v >= 0 ? '50%' : (50 - pct) + '%';
    bar.classList.toggle('neg', v < 0);
  }

  setInterval(function () {
    var s = Ble.stats;
    var fresh = s.lastAt && (performance.now() - s.lastAt < 1500);
    drawAxis(els.axBar, Game.tiltX - Game.offX);
    drawAxis(els.ayBar, Game.tiltY - Game.offY);
    els.axVal.textContent = (Game.tiltX - Game.offX) || 0;
    els.ayVal.textContent = (Game.tiltY - Game.offY) || 0;
    els.rate.textContent = fresh ? s.hz : 0;
    els.gap.textContent = fresh ? Math.round(s.gapMs) : '—';
    els.drop.textContent = s.dropped;
    els.fps.textContent = Game.fps || 0;
    els.raw.textContent = s.lastRaw || '—';
    els.fpsReadout.textContent = (Game.fps || 0) + ' FPS';
    els.liveTag.dataset.on = Ble.connected ? 'true' : 'false';
    els.liveTag.textContent = Ble.connected ? 'LIVE' : 'OFFLINE';
    els.pauseBtn.hidden = Game.state !== 'playing';
  }, 125);

  /* ------------------------------------------------------------------ */
  /* BLE 事件                                                            */
  /* ------------------------------------------------------------------ */

  Ble.on('status', function (d) {
    setStatus(d.text, d.tone);
    if (!Ble.connected && d.tone !== 'busy') {
      $('btn-title-connect').textContent = '連接 micro:bit';
    }
  });

  Ble.on('connected', function (d) {
    setLink(true, '已連接');
    $('btn-connect').textContent = '重新連接';
    $('btn-title-connect').textContent = '已連接 ✓';
  });

  Ble.on('disconnected', function () {
    setLink(false, '未連線');
    $('btn-connect').textContent = '連接 micro:bit';
    $('btn-title-connect').textContent = '連接 micro:bit';
  });

  Ble.on('tilt', function (m) {
    Game.setTilt(m.x, m.y);
  });

  Ble.on('shoot', function () {
    if (Game.state === 'playing') Game.shoot();
  });

  Ble.on('calibrate', function () {
    Game.calibrate();
    flashStatus('已用 micro:bit 按鈕 B 校正', 'ok');
  });

  var statusTimer = null;
  function flashStatus(text, tone) {
    setStatus(text, tone);
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () {
      if (Ble.connected) setStatus('已連接：' + (Ble.device && Ble.device.name || 'micro:bit'), 'ok');
      else setStatus('等待連線 — 也可用鍵盤直接玩', 'idle');
    }, 2200);
  }

  /* ------------------------------------------------------------------ */
  /* 按鈕                                                                */
  /* ------------------------------------------------------------------ */

  $('btn-connect').addEventListener('click', function () {
    Sfx.init();
    if (Ble.connected) Ble.disconnect();
    else Ble.connect();
  });

  $('btn-start').addEventListener('click', startGame);
  $('btn-title-connect').addEventListener('click', function () {
    Sfx.init();
    if (Ble.connected) {
      Ble.disconnect();
    } else {
      this.textContent = '搜尋中…';
      Ble.connect();
    }
  });
  $('btn-retry').addEventListener('click', startGame);
  $('btn-win-retry').addEventListener('click', startGame);
  $('btn-win-home').addEventListener('click', function () {
    els.layerWin.hidden = true;
    showTitle();
  });
  $('btn-home').addEventListener('click', function () {
    els.layerOver.hidden = true;
    showTitle();
  });

  $('btn-pause').addEventListener('click', function (e) {
    e.stopPropagation();
    pauseGame();
  });

  $('btn-resume').addEventListener('click', resumeGame);

  $('btn-quit').addEventListener('click', function () {
    if (!quitArmed) {
      quitArmed = true;
      this.textContent = '再按一次確定';
      this.classList.add('is-armed');
      clearTimeout(quitTimer);
      quitTimer = setTimeout(resetQuit, 3000);
      return;
    }
    quitGame();
  });

  $('btn-calibrate').addEventListener('click', function () {
    Game.calibrate();
    flashStatus('已校正：目前姿勢設為中心', 'ok');
  });

  $('btn-sound').addEventListener('click', function () {
    var on = !Sfx.enabled;
    Sfx.setEnabled(on);
    this.textContent = on ? '音效：開' : '音效：關';
    this.setAttribute('aria-pressed', String(on));
    if (on) Sfx.buy();
  });

  els.sens.addEventListener('input', function () {
    Game.sensitivity = parseFloat(this.value);
    els.sensLabel.textContent = Game.sensitivity.toFixed(1) + '×';
  });

  $('yaxis').addEventListener('change', function () {
    Game.enableY = this.checked;
  });

  $('invert').addEventListener('change', function () {
    Game.invertX = this.checked;
  });

  $('btn-reset').addEventListener('click', function () {
    if (!window.confirm('重設本機最佳紀錄？')) return;
    records = { best: 0, wave: 0, cleared: false };
    saveRecords();
    $('title-best').textContent = '0';
    $('title-wave').textContent = '0';
    $('title-cleared').hidden = true;
    $('over-best').textContent = '0';
  });

  /* ------------------------------------------------------------------ */
  /* 鍵盤                                                                */
  /* ------------------------------------------------------------------ */

  var MOVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

  window.addEventListener('keydown', function (e) {
    if (MOVE_KEYS.indexOf(e.code) >= 0) e.preventDefault();
    Game.keys[e.code] = true;
    if (e.repeat) return;

    if (Shop.isOpen()) {
      if (e.code === 'Enter') {
        // 如果焦點在按鈕上，交給瀏覽器處理（買嘢／繼續）
        if (e.target && e.target.tagName === 'BUTTON') return;
        e.preventDefault();
        Shop.close();
        if (Game.allUpgradesMaxed()) Game.victory('upgrades');
        else Game.nextWave();
      } else if (/^Digit[1-6]$/.test(e.code)) {
        e.preventDefault();
        Shop.buyByIndex(parseInt(e.code.slice(5), 10) - 1);
      }
      return;
    }

    if (e.code === 'Space' && (Game.state === 'title' || Game.state === 'over' || Game.state === 'victory')) {
      startGame();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (Game.state === 'playing') pauseGame();
      else if (Game.state === 'paused') resumeGame();
    } else if (e.code === 'KeyF') {
      Game.debug = !Game.debug;
    } else if (e.code === 'KeyR' && (Game.state === 'over' || Game.state === 'victory')) {
      startGame();
    }
  });

  window.addEventListener('keyup', function (e) {
    Game.keys[e.code] = false;
  });

  /* ------------------------------------------------------------------ */
  /* 畫布指標（拖動移動 + 自動開火）                                     */
  /* ------------------------------------------------------------------ */

  function toGame(e, lift) {
    var r = els.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * Game.W,
      y: Math.max(0, ((e.clientY - r.top) / r.height) * Game.H - (lift || 0))
    };
  }

  els.canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    Sfx.init();
    if (Game.state === 'paused') {
      resumeGame();
      return;
    }
    if (Game.state !== 'playing') return;
    els.canvas.setPointerCapture(e.pointerId);
    // 手指要抬高 60px，否則隻手指會遮住戰機
    var p = toGame(e, e.pointerType === 'touch' ? 60 : 0);
    Game.setPointer(p.x, p.y, true);
  });

  els.canvas.addEventListener('pointermove', function (e) {
    if (!Game.pointer.active) return;
    var p = toGame(e, e.pointerType === 'touch' ? 60 : 0);
    Game.setPointer(p.x, p.y, true);
  });

  function releasePointer() {
    Game.setPointer(Game.pointer.x, Game.pointer.y, false);
  }
  els.canvas.addEventListener('pointerup', releasePointer);
  els.canvas.addEventListener('pointercancel', releasePointer);
  els.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* 切去其他分頁自動暫停 */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && Game.state === 'playing') pauseGame();
  });
  window.addEventListener('blur', function () {
    if (Game.state === 'playing') pauseGame();
    Game.keys = {};
  });

  /* ------------------------------------------------------------------ */
  /* 主迴圈                                                              */
  /* ------------------------------------------------------------------ */

  var acc = 0;
  var last = 0;

  function frame(ts) {
    if (!last) last = ts;
    var dt = (ts - last) / 1000;
    last = ts;
    if (dt > 0.1) dt = 0.1;   // 切分頁回來唔好一次追幾十步
    if (dt > 0) Game.fps = Math.round(Game.fps * 0.9 + (1 / dt) * 0.1);

    acc += dt;
    var steps = 0;
    while (acc >= STEP && steps < 5) {
      Game.step(STEP);
      acc -= STEP;
      steps++;
    }
    if (steps === 5) acc = 0;

    Game.draw(acc / STEP);
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ */
  /* 啟動                                                                */
  /* ------------------------------------------------------------------ */

  Game.init();
  Shop.init(Game);

  Game.callbacks.shop = function (wave, bonus) {
    Shop.open(wave, bonus);
  };

  Game.callbacks.over = function (data) {
    showGameOver(data);
  };

  Game.callbacks.win = function (data) {
    showVictory(data);
  };

  Game.callbacks.wave = function (wave, isBoss) {
    if (isBoss) flashStatus('首領戰：第 ' + wave + ' 波', 'busy');
  };

  Shop.onContinue = function () {
    Game.nextWave();
  };

  Sfx.load();
  $('btn-sound').textContent = Sfx.enabled ? '音效：開' : '音效：關';
  $('btn-sound').setAttribute('aria-pressed', String(Sfx.enabled));

  if (!Ble.supported()) {
    setStatus('此瀏覽器沒有 Web Bluetooth — 可用鍵盤或拖動畫面遊玩', 'error');
    $('btn-connect').disabled = true;
    $('btn-connect').textContent = '此瀏覽器不支援';
    $('btn-title-connect').hidden = true;
  } else if (!window.isSecureContext) {
    setStatus('需要 HTTPS 或 localhost 才能使用藍牙', 'error');
  }

  showTitle();
  $('goal-wave').textContent = Game.WIN_WAVE;
  requestAnimationFrame(frame);

  // 方便課堂在 console 觀察／測試
  MB.debug = {
    clearWave: function () {
      if (Game.state !== 'playing') return;
      Game.enemies = [];
      Game.boss = null;
      Game.clearTimer = 0.01;
    },
    addCoins: function (n) { Game.coins += n || 100; },
    victory: function () {
      Game.wave = Game.WIN_WAVE;
      Game.victory('wave');
    },
    maxUpgrades: function () {
      if (!MB.Shop) return;
      MB.Shop.CATALOG.forEach(function (def) {
        if (def.id === 'repair') return;
        Game.upgrades[def.id] = def.max;
      });
      Game.player.maxHp = 100 + Game.upgrades.shield * 30;
      Game.player.hp = Game.player.maxHp;
    },
    state: function () {
      return {
        state: Game.state,
        wave: Game.wave,
        coins: Game.coins,
        score: Math.round(Game.score),
        enemies: Game.enemies.length,
        boss: !!Game.boss,
        hp: Game.player.hp,
        maxHp: Game.player.maxHp,
        runTime: Math.round(Game.runTime),
        rank: Game.rank(),
        buffs: JSON.parse(JSON.stringify(Game.buffs)),
        upgrades: JSON.parse(JSON.stringify(Game.upgrades)),
        ble: {
          connected: Ble.connected,
          hz: Ble.stats.hz,
          dropped: Ble.stats.dropped,
          raw: Ble.stats.lastRaw
        }
      };
    }
  };
})(typeof self !== 'undefined' ? self : this);
