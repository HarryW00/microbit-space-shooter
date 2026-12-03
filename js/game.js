/**
 * game.js — 遊戲核心
 *
 * 四個延遲／流暢度優化都集中在這裡：
 *   1. 短封包 → 由 protocol.js 解析，本檔只收 -10…10 的整數
 *   2. 移動插值 → 藍牙只更新 targetVx/targetVy，每幀用指數平滑推近
 *   3. 只留最新座標 → ble.js 的 coalesce()；本檔亦只讀最新 tilt
 *   4. Canvas + 預烘焙精靈 + 固定時間步 → 唔改 DOM、唔逐格 fillRect
 */
(function (root) {
  'use strict';
  var MB = root.MB = root.MB || {};

  var W = 360, H = 640;
  var STEP = 1 / 60;
  var HUD_H = 46;
  var WIN_WAVE = 25;

  var PLAYER_MIN_X = 58, PLAYER_MAX_X = 302;
  var PLAYER_MIN_Y = 300, PLAYER_MAX_Y = 560;
  var MAX_SPEED = 330;
  var SPRITE_SCALE = 3;

  var FONT_MONO = 'Menlo, "SF Mono", Consolas, monospace';
  var FONT_UI = '"PingFang HK", "Microsoft JhengHei", sans-serif';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
  function approach(cur, target, rate, dt) {
    // 幀率無關的指數平滑：120Hz 同 60Hz 手感一致
    return cur + (target - cur) * (1 - Math.exp(-dt / rate));
  }

  var Game = {
    W: W,
    H: H,
    WIN_WAVE: WIN_WAVE,
    state: 'title',
    wave: 1,
    score: 0,
    coins: 0,
    kills: 0,
    runTime: 0,
    combo: 1,
    comboTimer: 0,
    upgrades: { weapon: 1, shield: 0, armor: 0, magnet: 0, fortune: 0 },
    buffs: { rapid: 0, shield: 0 },
    shopBonus: 0,

    player: null,
    bullets: [],
    ebullets: [],
    enemies: [],
    coinItems: [],
    powerups: [],
    particles: [],
    boss: null,

    stars: [],
    formX: 0,
    formY: 0,
    formDir: 1,
    formPrevX: 0,
    formPrevY: 0,

    t: 0,
    now: 0,
    frame: 0,
    shake: 0,
    clearTimer: null,
    waveBanner: 0,
    debug: false,
    fps: 0,

    tiltX: 0,
    tiltY: 0,
    tiltAt: 0,
    offX: 0,
    offY: 0,
    smoothX: 0,
    smoothY: 0,
    sensitivity: 1,
    enableY: true,
    invertX: false,

    keys: {},
    pointer: { active: false, x: 180, y: 520 },

    callbacks: { shop: null, over: null, wave: null, win: null },

    /* ------------------------------------------------------------------ */
    /* 初始化                                                              */
    /* ------------------------------------------------------------------ */

    init: function () {
      this.canvas = document.getElementById('game');
      this.ctx = this.canvas.getContext('2d');
      this.ctx.imageSmoothingEnabled = false;

      this.player = this.makePlayer();

      // 星空三層視差
      this.stars = [];
      var speeds = [16, 34, 62];
      for (var i = 0; i < 84; i++) {
        var layer = i % 3;
        this.stars.push({
          x: Math.random() * W,
          y: Math.random() * H,
          size: layer === 2 ? 2 : 1,
          speed: speeds[layer],
          tw: Math.random() * Math.PI * 2
        });
      }

      this.bakeBackground();
      this.bakeHud();
      return this;
    },

    makePlayer: function () {
      return {
        x: W / 2,
        y: 512,
        px: W / 2,
        py: 512,
        vx: 0,
        vy: 0,
        tx: 0,
        ty: 0,
        hp: 100,
        maxHp: 100,
        cool: 0,
        inv: 0,
        wl: { x: W / 2 - 42, y: 534 },
        wr: { x: W / 2 + 42, y: 534 }
      };
    },

    /** 靜態背景只畫一次，之後每幀 drawImage 一次 */
    bakeBackground: function () {
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var g = c.getContext('2d');

      var grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#140a24');
      grad.addColorStop(0.45, '#1b0c2d');
      grad.addColorStop(1, '#0b0616');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);

      // 星雲
      var blobs = [
        [70, 160, 150, 'rgba(120, 40, 200, .16)'],
        [300, 380, 170, 'rgba(20, 120, 180, .12)'],
        [180, 620, 160, 'rgba(90, 20, 120, .14)']
      ];
      for (var i = 0; i < blobs.length; i++) {
        var b = blobs[i];
        var rg = g.createRadialGradient(b[0], b[1], 0, b[0], b[1], b[2]);
        rg.addColorStop(0, b[3]);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg;
        g.fillRect(b[0] - b[2], b[1] - b[2], b[2] * 2, b[2] * 2);
      }

      // 像素星系
      var galaxy = [
        [-3, 0, '#7b2cbf'], [-2, -1, '#9d4edd'], [-1, -1, '#e0aaff'], [0, -1, '#ffffff'],
        [1, 0, '#c77dff'], [2, 0, '#9d4edd'], [3, 1, '#7b2cbf'], [2, 2, '#c77dff'],
        [0, 2, '#e0aaff'], [-1, 2, '#9d4edd'], [-2, 1, '#7b2cbf'], [0, 0, '#c77dff']
      ];
      for (var k = 0; k < galaxy.length; k++) {
        g.fillStyle = galaxy[k][2];
        g.fillRect(306 + galaxy[k][0] * 4, 96 + galaxy[k][1] * 4, 4, 4);
      }

      // 右下角行星（半沉出畫面，壓暗一點免搶焦點）
      var px = 330, py = 620, r = 46;
      for (var dy = -r; dy <= r; dy += 4) {
        for (var dx = -r; dx <= r; dx += 4) {
          if (dx * dx + dy * dy > r * r) continue;
          var stripe = Math.floor((dy + r) / 10) % 3;
          g.fillStyle = stripe === 0 ? '#34132b' : (stripe === 1 ? '#4a1b3b' : '#240d20');
          g.fillRect(px + dx, py + dy, 4, 4);
        }
      }

      // 底部安全區提示線
      g.fillStyle = 'rgba(63, 208, 255, .10)';
      g.fillRect(0, H - 26, W, 1);

      this.bg = c;
    },

    bakeHud: function () {
      var c = document.createElement('canvas');
      c.width = W; c.height = HUD_H;
      var g = c.getContext('2d');
      g.fillStyle = 'rgba(8, 4, 15, .86)';
      g.fillRect(0, 0, W, HUD_H);
      g.fillStyle = 'rgba(63, 208, 255, .28)';
      g.fillRect(0, HUD_H - 1, W, 1);
      this.hudBg = c;
    },

    /* ------------------------------------------------------------------ */
    /* 一局的生命週期                                                      */
    /* ------------------------------------------------------------------ */

    start: function () {
      this.wave = 1;
      this.score = 0;
      this.coins = 0;
      this.kills = 0;
      this.runTime = 0;
      this.combo = 1;
      this.comboTimer = 0;
      this.upgrades = { weapon: 1, shield: 0, armor: 0, magnet: 0, fortune: 0 };
      this.buffs = { rapid: 0, shield: 0 };
      this.boss = null;
      this.bullets = [];
      this.ebullets = [];
      this.enemies = [];
      this.coinItems = [];
      this.powerups = [];
      this.particles = [];
      this.player = this.makePlayer();
      this.player.maxHp = 100;
      this.player.hp = 100;
      this.formX = 0;
      this.formY = 0;
      this.formDir = 1;
      this.clearTimer = null;
      this.waveBanner = 2.2;
      this.shake = 0;
      this.tiltAt = 0;
      this.smoothX = 0;
      this.smoothY = 0;
      this.state = 'playing';
      this.spawnWave(1);
    },

    nextWave: function () {
      this.wave++;
      this.clearTimer = null;
      this.waveBanner = 1.8;
      this.spawnWave(this.wave);
      this.state = 'playing';
    },

    /** 放棄今次任務，返去標題（唔會寫入分數） */
    abandon: function () {
      this.state = 'title';
      this.enemies = [];
      this.ebullets = [];
      this.bullets = [];
      this.coinItems = [];
      this.powerups = [];
      this.particles = [];
      this.boss = null;
      this.wave = 1;
      this.score = 0;
      this.coins = 0;
      this.kills = 0;
      this.combo = 1;
      this.comboTimer = 0;
      this.runTime = 0;
      this.clearTimer = null;
      this.waveBanner = 0;
      this.shake = 0;
      this.player = this.makePlayer();
    },

    gameOver: function () {
      if (this.state === 'over') return;
      this.state = 'over';
      this.shake = 9;
      this.explode(this.player.x, this.player.y, ['#ffffff', '#3fd0ff', '#ff3b6b'], 26);
      if (MB.Sfx) MB.Sfx.gameOver();
      if (this.callbacks.over) {
        this.callbacks.over({
          score: Math.round(this.score),
          wave: this.wave,
          coins: this.coins,
          kills: this.kills
        });
      }
    },

    /* ------------------------------------------------------------------ */
    /* 關卡生成                                                            */
    /* ------------------------------------------------------------------ */

    spawnWave: function (n) {
      this.enemies = [];
      this.coinItems = [];
      this.powerups = [];
      this.bullets = [];
      this.ebullets = [];
      this.formX = 0;
      this.formPrevX = 0;
      this.formY = 0;
      this.formPrevY = 0;
      this.formDir = 1;
      this.boss = null;

      // 每波都有兩排「射得落」嘅金幣
      this.spawnCoinRows(n);

      if (n % 5 === 0) {
        this.spawnBoss(n);
        return;
      }

      var ufoCount = Math.min(4 + Math.floor(n / 2), 7);
      var greenCount = Math.min(4 + Math.floor((n + 1) / 2), 7);
      var rowGap = 58;

      this.spawnRow('ufoYellow', ufoCount, 152, n);
      this.spawnRow('alienGreen', greenCount, 152 + rowGap, n);

      if (n >= 4) {
        this.spawnRow('ufoYellow', Math.min(3 + Math.floor(n / 3), 5), 152 + rowGap * 2, n);
      }

      if (this.callbacks.wave) this.callbacks.wave(n);
    },

    spawnRow: function (type, count, y, wave) {
      var margin = 62;
      var span = W - margin * 2;
      var hp = type === 'ufoYellow'
        ? 2 + Math.floor(wave / 2)
        : 1 + Math.floor(wave / 3);
      for (var i = 0; i < count; i++) {
        var x = count === 1 ? W / 2 : margin + (span * i) / (count - 1);
        this.enemies.push({
          type: type,
          bx: x,
          by: y,
          x: x,
          y: y,
          r: 17,
          hp: hp,
          maxHp: hp,
          points: type === 'ufoYellow' ? 20 : 15,
          cd: rand(1.0, 3.2),
          flash: 0,
          phase: Math.random() * Math.PI * 2
        });
      }
    },

    spawnCoinRows: function (n) {
      var rows = n >= 3 ? 2 : 2;
      for (var r = 0; r < rows; r++) {
        var count = 7;
        for (var i = 0; i < count; i++) {
          var spacing = 42;
          var startX = (W - (count - 1) * spacing) / 2;
          this.coinItems.push({
            x: startX + i * spacing,
            y: 84 + r * 26,
            vy: 0,
            r: 8
          });
        }
      }
    },

    spawnBoss: function (n) {
      var hp = 34 + n * 9;
      this.boss = {
        x: W / 2,
        y: 150,
        hp: hp,
        maxHp: hp,
        r: 34,
        t: 0,
        cd: 1.4,
        flash: 0
      };
      if (this.callbacks.wave) this.callbacks.wave(n, true);
    },

    /* ------------------------------------------------------------------ */
    /* 輸入                                                                */
    /* ------------------------------------------------------------------ */

    setTilt: function (x, y) {
      this.tiltX = x;
      this.tiltY = y;
      this.tiltAt = performance.now();
    },

    calibrate: function () {
      this.offX = this.tiltX;
      this.offY = this.tiltY;
      this.smoothX = 0;
      this.smoothY = 0;
      if (this.player) {
        this.player.tx = 0;
        this.player.ty = 0;
      }
    },

    setPointer: function (x, y, active) {
      this.pointer.x = clamp(x, 0, W);
      this.pointer.y = clamp(y, 0, H);
      this.pointer.active = active;
    },

    shoot: function () {
      if (this.state !== 'playing') return;
      var p = this.player;
      if (p.cool > 0) return;

      var tier = this.upgrades.weapon;
      var base = 0.175 - tier * 0.014;
      if (this.buffs.rapid > 0) base *= 0.55;
      p.cool = base;

      var shots;
      if (tier === 1) shots = [{ dx: 0, vx: 0 }];
      else if (tier === 2) shots = [{ dx: -9, vx: 0 }, { dx: 9, vx: 0 }];
      else if (tier === 3) shots = [{ dx: 0, vx: 0 }, { dx: -17, vx: -40 }, { dx: 17, vx: 40 }];
      else shots = [
        { dx: 0, vx: 0 }, { dx: -9, vx: -35 }, { dx: 9, vx: 35 },
        { dx: -22, vx: -90 }, { dx: 22, vx: 90 }
      ];

      for (var i = 0; i < shots.length; i++) {
        this.bullets.push({
          x: p.x + shots[i].dx,
          y: p.y - 22,
          vx: shots[i].vx,
          vy: -620,
          py: p.y - 22,
          r: 3,
          dmg: 1
        });
      }
      if (MB.Sfx) MB.Sfx.shoot(tier);
    },

    /* ------------------------------------------------------------------ */
    /* 固定時間步更新                                                      */
    /* ------------------------------------------------------------------ */

    step: function (dt) {
      this.now = performance.now();
      this.t += dt;
      this.frame++;

      this.updateStars(dt);
      this.updateParticles(dt);
      this.shake *= Math.exp(-dt * 7);
      if (this.waveBanner > 0) this.waveBanner -= dt;

      if (this.state !== 'playing') return;

      this.runTime += dt;
      var p = this.player;
      p.cool = Math.max(0, p.cool - dt);
      p.inv = Math.max(0, p.inv - dt);
      this.buffs.rapid = Math.max(0, this.buffs.rapid - dt);
      this.buffs.shield = Math.max(0, this.buffs.shield - dt);

      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 1;
      }

      this.updatePlayerInput(dt);
      this.updatePlayer(dt);
      this.updateBullets(dt);
      this.updateEnemies(dt);
      this.updateBoss(dt);
      this.updatePickups(dt);
      this.updateWaveState(dt);
    },

    updatePlayerInput: function (dt) {
      var p = this.player;
      var tiltFresh = this.tiltAt && (this.now - this.tiltAt) < 700;

      // 1) micro:bit 傾斜 → 目標速度（唔直接改位置！）
      var tiltTargetX = 0;
      var tiltTargetY = 0;
      if (tiltFresh) {
        var nx = clamp((this.tiltX - this.offX) / 10, -1, 1);
        var ny = clamp((this.tiltY - this.offY) / 10, -1, 1);
        if (Math.abs(nx) < 0.08) nx = 0;   // 死區，防手震
        if (Math.abs(ny) < 0.10) ny = 0;
        if (this.invertX) nx = -nx;
        this.smoothX = approach(this.smoothX, nx, 0.035, dt);
        this.smoothY = approach(this.smoothY, ny, 0.035, dt);
        tiltTargetX = this.smoothX * MAX_SPEED * this.sensitivity;
        tiltTargetY = this.enableY ? this.smoothY * MAX_SPEED * this.sensitivity : 0;
      } else {
        this.smoothX = approach(this.smoothX, 0, 0.12, dt);
        this.smoothY = approach(this.smoothY, 0, 0.12, dt);
        tiltTargetX = this.smoothX * MAX_SPEED;
        tiltTargetY = this.smoothY * MAX_SPEED;
      }

      // 2) 鍵盤
      var kx = 0, ky = 0;
      if (this.keys.ArrowLeft || this.keys.KeyA) kx -= 1;
      if (this.keys.ArrowRight || this.keys.KeyD) kx += 1;
      if (this.keys.ArrowUp || this.keys.KeyW) ky -= 1;
      if (this.keys.ArrowDown || this.keys.KeyS) ky += 1;

      // 3) 拖動畫面
      var px = 0, py = 0;
      if (this.pointer.active) {
        px = clamp((this.pointer.x - p.x) * 9, -MAX_SPEED, MAX_SPEED);
        py = clamp((this.pointer.y - p.y) * 9, -MAX_SPEED, MAX_SPEED);
      }

      p.tx = clamp(tiltTargetX + kx * MAX_SPEED * 0.9 + px, -MAX_SPEED * 1.4, MAX_SPEED * 1.4);
      p.ty = clamp(tiltTargetY + ky * MAX_SPEED * 0.9 + py, -MAX_SPEED * 1.4, MAX_SPEED * 1.4);

      // 4) 自動開火：按住空白鍵或拖動畫面
      if (this.keys.Space || this.pointer.active) this.shoot();
    },

    updatePlayer: function (dt) {
      var p = this.player;
      p.px = p.x;
      p.py = p.y;

      p.vx = approach(p.vx, p.tx, 0.085, dt);
      p.vy = approach(p.vy, p.ty, 0.085, dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < PLAYER_MIN_X) { p.x = PLAYER_MIN_X; p.vx = 0; }
      if (p.x > PLAYER_MAX_X) { p.x = PLAYER_MAX_X; p.vx = 0; }
      if (p.y < PLAYER_MIN_Y) { p.y = PLAYER_MIN_Y; p.vy = 0; }
      if (p.y > PLAYER_MAX_Y) { p.y = PLAYER_MAX_Y; p.vy = 0; }

      // 僚機跟隨（延遲跟隨，視覺上更有編隊感）
      p.wl.x = approach(p.wl.x, p.x - 42, 0.07, dt);
      p.wl.y = approach(p.wl.y, p.y + 20, 0.07, dt);
      p.wr.x = approach(p.wr.x, p.x + 42, 0.07, dt);
      p.wr.y = approach(p.wr.y, p.y + 20, 0.07, dt);

      // 引擎粒子
      if (this.particles.length < 240 && Math.random() < 0.55) {
        this.particles.push({
          x: p.x + rand(-6, 6),
          y: p.y + 22,
          vx: rand(-14, 14),
          vy: rand(60, 110),
          life: 0.35,
          max: 0.35,
          color: Math.random() < 0.5 ? '#ff9e00' : '#ff3b6b',
          size: 2
        });
      }
    },

    updateBullets: function (dt) {
      var i, j, b, e;

      for (i = this.bullets.length - 1; i >= 0; i--) {
        b = this.bullets[i];
        b.py = b.y;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.y < HUD_H - 6) { this.bullets.splice(i, 1); continue; }

        // 子彈穿過金幣：順手收集，子彈唔會消失
        if (this.coinItems.length) {
          for (j = this.coinItems.length - 1; j >= 0; j--) {
            var c = this.coinItems[j];
            if (dist(b.x, b.y, c.x, c.y) < 14) {
              this.collectCoin(c);
              this.coinItems.splice(j, 1);
              break;
            }
          }
        }

        // 打中首領
        if (this.boss && dist(b.x, b.y, this.boss.x, this.boss.y) < this.boss.r - 6) {
          this.boss.hp -= b.dmg;
          this.boss.flash = 0.07;
          this.bullets.splice(i, 1);
          this.explode(b.x, b.y, ['#3fd0ff', '#ffffff'], 5);
          if (this.boss.hp <= 0) this.killBoss();
          continue;
        }

        // 打中外星人
        var hit = false;
        for (j = this.enemies.length - 1; j >= 0; j--) {
          e = this.enemies[j];
          if (Math.abs(b.x - e.x) < 19 && Math.abs(b.y - e.y) < 17) {
            e.hp -= b.dmg;
            e.flash = 0.07;
            this.bullets.splice(i, 1);
            if (e.hp <= 0) this.killEnemy(j, e);
            else this.explode(b.x, b.y, ['#3fd0ff', '#ffffff'], 4);
            hit = true;
            break;
          }
        }
        if (hit) continue;
      }

      for (i = this.ebullets.length - 1; i >= 0; i--) {
        var eb = this.ebullets[i];
        eb.x += eb.vx * dt;
        eb.y += eb.vy * dt;
        if (eb.y > H + 20 || eb.y < HUD_H || eb.x < -20 || eb.x > W + 20) {
          this.ebullets.splice(i, 1);
          continue;
        }
        if (dist(eb.x, eb.y, this.player.x, this.player.y) < 17) {
          this.ebullets.splice(i, 1);
          this.hurtPlayer(12);
        }
      }
    },

    updateEnemies: function (dt) {
      if (!this.enemies.length) return;

      // 編隊整體左右移動
      this.formPrevX = this.formX;
      this.formPrevY = this.formY;
      var speed = 24 + this.wave * 3.2;
      this.formX += this.formDir * speed * dt;
      if (this.formX > 26) { this.formX = 26; this.formDir = -1; this.formY = Math.min(44, this.formY + 7); }
      if (this.formX < -26) { this.formX = -26; this.formDir = 1; this.formY = Math.min(44, this.formY + 7); }

      for (var i = 0; i < this.enemies.length; i++) {
        var e = this.enemies[i];
        e.x = e.bx + this.formX;
        e.y = e.by + this.formY + Math.sin(this.t * 2 + e.phase) * 2;
        if (e.flash > 0) e.flash -= dt;

        // 開火
        e.cd -= dt;
        if (e.cd <= 0 && e.y < 400 && this.ebullets.length < 70) {
          this.fireAtPlayer(e.x, e.y + 16, 150 + this.wave * 7);
          e.cd = rand(1.5, 3.1) * Math.max(0.55, 1 - this.wave * 0.018);
        }

        // 撞機
        if (dist(e.x, e.y, this.player.x, this.player.y) < 30) {
          this.hurtPlayer(22);
          this.player.y = Math.min(PLAYER_MAX_Y, this.player.y + 16);
        }
      }
    },

    updateBoss: function (dt) {
      var b = this.boss;
      if (!b) return;
      b.t += dt;
      b.x = W / 2 + Math.sin(b.t * 0.75) * 108;
      b.y = 148 + Math.sin(b.t * 1.6) * 8;
      if (b.flash > 0) b.flash -= dt;

      b.cd -= dt;
      if (b.cd <= 0 && this.ebullets.length < 90) {
        // 扇形彈幕 + 瞄準彈
        for (var k = -2; k <= 2; k++) {
          var ang = Math.PI / 2 + k * 0.26;
          this.ebullets.push({
            x: b.x, y: b.y + 26,
            vx: Math.cos(ang) * 165,
            vy: Math.sin(ang) * 165,
            r: 4
          });
        }
        this.fireAtPlayer(b.x, b.y + 30, 205);
        b.cd = Math.max(0.7, 1.5 - this.wave * 0.03);
        if (MB.Sfx) MB.Sfx.hit();
      }

      if (dist(b.x, b.y, this.player.x, this.player.y) < 34) this.hurtPlayer(24);
    },

    updatePickups: function (dt) {
      var p = this.player;
      var magnetR = 24 + this.upgrades.magnet * 30;

      for (var i = this.coinItems.length - 1; i >= 0; i--) {
        var c = this.coinItems[i];
        if (c.vy) {
          c.y += c.vy * dt;
          if (c.y > H + 20) { this.coinItems.splice(i, 1); continue; }
        }
        // 磁石：靠近時加速吸過來
        var d = dist(c.x, c.y, p.x, p.y);
        if (d < magnetR + 30) {
          var pull = (1 - d / (magnetR + 30)) * 520;
          c.x += ((p.x - c.x) / (d || 1)) * pull * dt;
          c.y += ((p.y - c.y) / (d || 1)) * pull * dt;
        }
        if (d < 24) {
          this.collectCoin(c);
          this.coinItems.splice(i, 1);
        }
      }

      for (var j = this.powerups.length - 1; j >= 0; j--) {
        var u = this.powerups[j];
        u.y += 74 * dt;
        u.spin += dt;
        if (u.y > H + 20) { this.powerups.splice(j, 1); continue; }
        if (dist(u.x, u.y, p.x, p.y) < 26) {
          this.applyPowerup(u.type);
          this.powerups.splice(j, 1);
        }
      }
    },

    updateWaveState: function (dt) {
      if (this.boss || this.enemies.length) {
        this.clearTimer = null;
        return;
      }
      if (this.clearTimer == null) {
        this.clearTimer = 0.9;
        return;
      }
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) this.waveComplete();
    },

    /* ------------------------------------------------------------------ */
    /* 事件                                                                */
    /* ------------------------------------------------------------------ */

    fireAtPlayer: function (x, y, speed) {
      var dx = this.player.x - x;
      var dy = this.player.y - y;
      var len = Math.hypot(dx, dy) || 1;
      var spread = rand(-0.07, 0.07);
      var cos = Math.cos(spread), sin = Math.sin(spread);
      var nx = dx / len, ny = dy / len;
      this.ebullets.push({
        x: x, y: y,
        vx: (nx * cos - ny * sin) * speed,
        vy: (nx * sin + ny * cos) * speed,
        r: 4
      });
    },

    hurtPlayer: function (amount) {
      var p = this.player;
      if (p.inv > 0 || this.state !== 'playing') return;

      var armor = [0, 0.18, 0.33][this.upgrades.armor] || 0;
      var dmg = Math.max(1, Math.round(amount * (1 - armor)));
      p.hp = Math.max(0, p.hp - dmg);
      p.inv = 1.1;
      this.combo = 1;
      this.comboTimer = 0;
      this.shake = 7;
      this.explode(p.x, p.y, ['#ff3b6b', '#ff9e00', '#ffffff'], 12);
      if (MB.Sfx) MB.Sfx.hit();
      if (p.hp <= 0) this.gameOver();
    },

    collectCoin: function (c) {
      var gain = 1;
      if (this.upgrades.fortune > 0 && Math.random() < 0.32 * this.upgrades.fortune) gain++;
      this.coins += gain;
      this.score += 5;
      this.explode(c.x, c.y, ['#ffc83d', '#fff3a8'], 4);
      if (MB.Sfx) MB.Sfx.coin();
    },

    killEnemy: function (index, e) {
      this.enemies.splice(index, 1);
      this.kills++;
      this.score += e.points * this.combo;
      this.combo = Math.min(3, this.combo + 0.1);
      this.comboTimer = 3.5;
      this.coins += e.type === 'ufoYellow' ? 2 : 1;
      this.shake = Math.max(this.shake, 3);
      this.explode(e.x, e.y, null, 16);
      if (MB.Sfx) MB.Sfx.explode();

      // 7% 掉落道具
      if (Math.random() < 0.07) {
        var roll = Math.random();
        var type = roll < 0.4 ? 'rapid' : (roll < 0.75 ? 'shield' : 'heal');
        this.powerups.push({ x: e.x, y: e.y, type: type, spin: 0 });
      }
    },

    killBoss: function () {
      var b = this.boss;
      if (!b) return;
      this.explode(b.x, b.y, null, 46);
      this.explode(b.x - 30, b.y + 10, ['#ffc83d', '#ff9e00'], 14);
      this.explode(b.x + 30, b.y + 10, ['#3fd0ff', '#ffffff'], 14);
      this.shake = 12;
      this.score += 800 + this.wave * 120;
      this.coins += 16 + this.wave;
      this.kills++;
      this.boss = null;
      if (MB.Sfx) MB.Sfx.bossDown();
    },

    applyPowerup: function (type) {
      if (type === 'rapid') {
        this.buffs.rapid = 9;
      } else if (type === 'shield') {
        this.buffs.shield = 7;
        this.player.inv = Math.max(this.player.inv, 0.1);
      } else if (type === 'heal') {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 28);
      }
      if (MB.Sfx) MB.Sfx.powerUp();
      this.explode(this.player.x, this.player.y, ['#5cff9d', '#ffffff'], 10);
    },

    waveComplete: function () {
      this.shopBonus = 8 + this.wave * 4;
      this.coins += this.shopBonus;
      this.score += this.wave * 100;
      this.clearTimer = null;

      // 破關：完成第 25 波，或任何一波結束時全部升級滿級
      if (this.wave >= WIN_WAVE) {
        this.victory('wave');
        return;
      }
      if (this.allUpgradesMaxed()) {
        this.victory('upgrades');
        return;
      }

      this.state = 'shop';
      if (MB.Sfx) MB.Sfx.levelUp();
      if (this.callbacks.shop) this.callbacks.shop(this.wave, this.shopBonus);
    },

    allUpgradesMaxed: function () {
      var cat = (MB.Shop && MB.Shop.CATALOG) || [];
      if (!cat.length) return false;
      for (var i = 0; i < cat.length; i++) {
        var def = cat[i];
        if (def.id === 'repair') continue;   // 消耗品不計
        if (this.upgradeLevel(def.id) < def.max) return false;
      }
      return true;
    },

    rank: function () {
      var ratio = this.player.hp / this.player.maxHp;
      if (ratio >= 0.8) return 'S';
      if (ratio >= 0.55) return 'A';
      if (ratio >= 0.3) return 'B';
      return 'C';
    },

    victory: function (reason) {
      if (this.state === 'victory') return;
      this.state = 'victory';
      this.shake = 6;
      // 清空戰場，結算畫面後面不要殘留敵機或金幣
      this.enemies = [];
      this.ebullets = [];
      this.bullets = [];
      this.coinItems = [];
      this.powerups = [];
      this.boss = null;
      for (var i = 0; i < 7; i++) {
        this.explode(rand(40, W - 40), rand(80, 340),
          ['#ffc83d', '#fff3a8', '#3fd0ff', '#ffffff'], 16);
      }
      if (MB.Sfx) MB.Sfx.victory();
      if (this.callbacks.win) {
        this.callbacks.win({
          reason: reason,
          score: Math.round(this.score),
          wave: this.wave,
          coins: this.coins,
          kills: this.kills,
          time: this.runTime,
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          rank: this.rank()
        });
      }
    },

    /** 商店購買（成本表在 shop.js） */
    buyUpgrade: function (id) {
      var def = MB.Shop && MB.Shop.byId(id);
      if (!def) return { ok: false, reason: 'unknown' };

      var current = this.upgradeLevel(id);
      var max = def.max;

      if (id === 'repair') {
        if (this.player.hp >= this.player.maxHp) return { ok: false, reason: 'full' };
        if (this.coins < def.costs[0]) return { ok: false, reason: 'poor' };
        this.coins -= def.costs[0];
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 30);
        return { ok: true, price: def.costs[0] };
      }

      if (current >= max) return { ok: false, reason: 'max' };
      // 武器由 1 級起跳，其餘由 0 級起跳
      var idx = def.id === 'weapon' ? current - 1 : current;
      var price = def.costs[Math.min(idx, def.costs.length - 1)];
      if (this.coins < price) return { ok: false, reason: 'poor' };

      this.coins -= price;
      this.upgrades[id] = current + 1;

      if (id === 'shield') {
        this.player.maxHp = 100 + this.upgrades.shield * 30;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 30);
      }
      return { ok: true, price: price };
    },

    upgradeLevel: function (id) {
      if (id === 'repair') return 0;
      return this.upgrades[id] || 0;
    },

    /* ------------------------------------------------------------------ */
    /* 粒子 / 星空                                                         */
    /* ------------------------------------------------------------------ */

    explode: function (x, y, colors, count) {
      var palette = colors || ['#ff3b6b', '#ff9e00', '#ffc83d', '#d8b4fe'];
      count = count || 12;
      for (var i = 0; i < count; i++) {
        if (this.particles.length > 280) break;
        var a = Math.random() * Math.PI * 2;
        var s = rand(20, 210);
        this.particles.push({
          x: x, y: y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: rand(0.3, 0.75),
          max: 0.75,
          color: palette[(Math.random() * palette.length) | 0],
          size: Math.random() < 0.5 ? 2 : 3
        });
      }
    },

    updateParticles: function (dt) {
      for (var i = this.particles.length - 1; i >= 0; i--) {
        var p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= (1 - dt * 2.2);
        p.vy *= (1 - dt * 2.2);
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    },

    updateStars: function (dt) {
      for (var i = 0; i < this.stars.length; i++) {
        var s = this.stars[i];
        s.y += s.speed * dt;
        if (s.y > H) {
          s.y = -4;
          s.x = Math.random() * W;
        }
      }
    },

    /* ------------------------------------------------------------------ */
    /* 繪製                                                                */
    /* ------------------------------------------------------------------ */

    draw: function (alpha) {
      var ctx = this.ctx;

      // 背景不參與震動，避免露邊
      ctx.drawImage(this.bg, 0, 0);
      ctx.save();
      if (this.shake > 0.2) {
        ctx.translate(rand(-this.shake, this.shake), rand(-this.shake, this.shake));
      }

      this.drawStars();
      this.drawCoins(alpha);
      this.drawEnemies(alpha);
      this.drawBoss(alpha);
      this.drawPowerups(alpha);
      this.drawBullets(alpha);
      this.drawPlayer(alpha);
      this.drawParticles();

      ctx.restore();
      if (this.state === 'playing' || this.state === 'paused' || this.state === 'shop') {
        this.drawHUD();
      }

      if (this.waveBanner > 0 && this.state === 'playing') this.drawWaveBanner();

      if (this.debug) this.drawDebug();
    },

    drawStars: function () {
      var ctx = this.ctx;
      for (var i = 0; i < this.stars.length; i++) {
        var s = this.stars[i];
        var a = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(this.t * 1.4 + s.tw));
        ctx.fillStyle = 'rgba(220, 236, 255, ' + a.toFixed(2) + ')';
        ctx.fillRect(s.x | 0, s.y | 0, s.size, s.size);
      }
    },

    drawCoins: function (alpha) {
      var ctx = this.ctx;
      for (var i = 0; i < this.coinItems.length; i++) {
        var c = this.coinItems[i];
        var bob = c.vy ? 0 : Math.sin(this.t * 3 + c.x * 0.05) * 1.5;
        MB.Sprites.draw(ctx, 'coin', c.x, c.y + bob, 2);
      }
    },

    drawEnemies: function (alpha) {
      var ctx = this.ctx;
      var fx = this.formPrevX + (this.formX - this.formPrevX) * alpha;
      var fy = this.formPrevY + (this.formY - this.formPrevY) * alpha;
      for (var i = 0; i < this.enemies.length; i++) {
        var e = this.enemies[i];
        var x = e.bx + fx;
        var y = e.by + fy + Math.sin(this.t * 2 + e.phase) * 2;
        MB.Sprites.draw(ctx, e.type, x, y, SPRITE_SCALE, 1, e.flash > 0);
      }
    },

    drawBoss: function (alpha) {
      if (!this.boss) return;
      var b = this.boss;
      MB.Sprites.draw(this.ctx, 'boss', b.x, b.y, SPRITE_SCALE, 1, b.flash > 0);
    },

    drawBullets: function (alpha) {
      var ctx = this.ctx;
      var i, b;

      for (i = 0; i < this.bullets.length; i++) {
        b = this.bullets[i];
        var by = b.py + (b.y - b.py) * alpha;
        ctx.fillStyle = '#3fd0ff';
        ctx.fillRect(Math.round(b.x - 2), Math.round(by - 7), 4, 12);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(b.x - 1), Math.round(by - 7), 2, 5);
      }

      for (i = 0; i < this.ebullets.length; i++) {
        b = this.ebullets[i];
        ctx.fillStyle = '#ff3b6b';
        ctx.fillRect(Math.round(b.x - 4), Math.round(b.y - 4), 8, 8);
        ctx.fillStyle = '#ffc83d';
        ctx.fillRect(Math.round(b.x - 2), Math.round(b.y - 2), 4, 4);
      }
    },

    drawPlayer: function (alpha) {
      if (this.state === 'over' || this.state === 'title') return;
      var ctx = this.ctx;
      var p = this.player;
      var x = p.px + (p.x - p.px) * alpha;
      var y = p.py + (p.y - p.py) * alpha;

      var blink = p.inv > 0 && Math.floor(this.t * 20) % 2 === 0;
      var shielded = this.buffs.shield > 0;
      if (blink && !shielded) return;

      var tilt = clamp(p.vx / MAX_SPEED, -1, 1) * 0.13;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.rotate(tilt);

      MB.Sprites.draw(ctx, 'player', 0, 0, SPRITE_SCALE);
      MB.Sprites.draw(ctx, 'wingman', -42, 20, SPRITE_SCALE);
      MB.Sprites.draw(ctx, 'wingman', 42, 20, SPRITE_SCALE);

      if (shielded) {
        ctx.strokeStyle = 'rgba(92, 255, 157, ' + (0.45 + 0.25 * Math.sin(this.t * 10)).toFixed(2) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 4, 40, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    },

    drawPowerups: function (alpha) {
      var ctx = this.ctx;
      var colors = { rapid: '#ffc83d', shield: '#3fd0ff', heal: '#5cff9d' };
      var glyphs = { rapid: 'R', shield: 'S', heal: '+' };
      for (var i = 0; i < this.powerups.length; i++) {
        var u = this.powerups[i];
        ctx.save();
        ctx.translate(u.x, u.y);
        ctx.rotate(Math.sin(u.spin * 2) * 0.25);
        ctx.fillStyle = 'rgba(8,4,15,.85)';
        ctx.fillRect(-9, -9, 18, 18);
        ctx.strokeStyle = colors[u.type];
        ctx.lineWidth = 2;
        ctx.strokeRect(-9, -9, 18, 18);
        ctx.fillStyle = colors[u.type];
        ctx.font = 'bold 12px ' + FONT_MONO;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(glyphs[u.type], 0, 1);
        ctx.restore();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    },

    drawParticles: function () {
      var ctx = this.ctx;
      for (var i = 0; i < this.particles.length; i++) {
        var p = this.particles[i];
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max));
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.globalAlpha = 1;
    },

    drawHUD: function () {
      var ctx = this.ctx;
      var p = this.player;

      ctx.drawImage(this.hudBg, 0, 0);

      // 波次
      ctx.fillStyle = '#7d6b99';
      ctx.font = '8px ' + FONT_MONO;
      ctx.textAlign = 'left';
      ctx.fillText('WAVE', 12, 13);
      ctx.fillStyle = '#f3ecff';
      ctx.font = 'bold 20px ' + FONT_MONO;
      ctx.fillText(String(this.wave).padStart(2, '0'), 11, 35);
      ctx.fillStyle = '#5d4f73';
      ctx.font = '9px ' + FONT_MONO;
      ctx.fillText('/' + WIN_WAVE, 39, 35);

      // HP
      var hpX = 56, hpY = 13, hpW = 138, hpH = 11;
      ctx.fillStyle = '#1b0f2c';
      ctx.fillRect(hpX, hpY, hpW, hpH);
      ctx.strokeStyle = 'rgba(63, 208, 255, .35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(hpX + 0.5, hpY + 0.5, hpW - 1, hpH - 1);

      var ratio = Math.max(0, Math.min(1, p.hp / p.maxHp));
      var col = ratio > 0.55 ? '#3fd0ff' : (ratio > 0.28 ? '#ffc83d' : '#ff3b6b');
      ctx.fillStyle = col;
      ctx.fillRect(hpX + 2, hpY + 2, Math.round((hpW - 4) * ratio), hpH - 4);
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillRect(hpX + 2, hpY + 2, Math.round((hpW - 4) * ratio), 2);

      ctx.fillStyle = '#a795c2';
      ctx.font = '7px ' + FONT_MONO;
      ctx.fillText('HULL ' + Math.ceil(p.hp) + '/' + p.maxHp, hpX, 9);

      // 金幣
      MB.Sprites.draw(ctx, 'coin', 262, 19, 2);
      ctx.fillStyle = '#ffc83d';
      ctx.font = 'bold 15px ' + FONT_MONO;
      ctx.textAlign = 'right';
      ctx.fillText(String(this.coins).padStart(3, '0'), 346, 25);

      // 第二行
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7d6b99';
      ctx.font = '7px ' + FONT_MONO;
      ctx.fillText('SCORE', 56, 40);
      ctx.fillStyle = '#cbb8e0';
      ctx.font = 'bold 10px ' + FONT_MONO;
      ctx.fillText(String(Math.round(this.score)).padStart(6, '0'), 88, 40);

      // 連擊
      if (this.combo > 1.05) {
        ctx.fillStyle = '#ffc83d';
        ctx.font = 'bold 9px ' + FONT_MONO;
        ctx.fillText('×' + this.combo.toFixed(1), 168, 40);
        ctx.fillStyle = 'rgba(255, 200, 61, .25)';
        ctx.fillRect(168, 42, 46 * Math.min(1, this.comboTimer / 3.5), 2);
      }

      // 武器等級
      for (var i = 0; i < 4; i++) {
        ctx.fillStyle = i < this.upgrades.weapon ? '#3fd0ff' : '#2c1c42';
        ctx.fillRect(292 + i * 14, 33, 10, 5);
      }
      ctx.fillStyle = '#7d6b99';
      ctx.font = '7px ' + FONT_MONO;
      ctx.textAlign = 'right';
      ctx.fillText('WPN', 286, 38);

      // Buff 提示（畫在下方安全區，唔阻礙戰鬥）
      var buffs = [];
      if (this.buffs.rapid > 0) buffs.push(['RAPID', this.buffs.rapid, '#ffc83d']);
      if (this.buffs.shield > 0) buffs.push(['SHIELD', this.buffs.shield, '#5cff9d']);
      if (buffs.length) {
        ctx.fillStyle = 'rgba(8, 4, 15, .8)';
        ctx.fillRect(6, H - 22, 200, 16);
      }
      for (var b = 0; b < buffs.length; b++) {
        ctx.fillStyle = buffs[b][2];
        ctx.font = 'bold 9px ' + FONT_MONO;
        ctx.textAlign = 'left';
        ctx.fillText(buffs[b][0] + ' ' + Math.ceil(buffs[b][1]) + 's', 12 + b * 76, H - 10);
      }

      // 首領血條
      if (this.boss) {
        var bw = 220, bx = (W - bw) / 2, by = 50;
        ctx.fillStyle = 'rgba(8,4,15,.8)';
        ctx.fillRect(bx, by, bw, 6);
        ctx.fillStyle = '#ff3b6b';
        ctx.fillRect(bx + 1, by + 1, (bw - 2) * Math.max(0, this.boss.hp / this.boss.maxHp), 4);
      }

      ctx.textAlign = 'left';
    },

    drawWaveBanner: function () {
      var ctx = this.ctx;
      var a = Math.min(1, this.waveBanner / 0.5);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#3fd0ff';
      ctx.font = 'bold 30px ' + FONT_MONO;
      ctx.fillText(this.boss ? 'WARNING' : 'WAVE ' + this.wave, W / 2, 300);
      ctx.fillStyle = '#a795c2';
      ctx.font = '10px ' + FONT_MONO;
      ctx.fillText(this.boss ? '首領接近' : '清除敵機 · 收集金幣', W / 2, 322);
      ctx.restore();
      ctx.textAlign = 'left';
    },

    drawDebug: function () {
      var ctx = this.ctx;
      var lines = [
        'fps ' + this.fps,
        'state ' + this.state,
        'enemies ' + this.enemies.length,
        'bullets ' + this.bullets.length + '/' + this.ebullets.length,
        'particles ' + this.particles.length,
        'tilt ' + this.tiltX + ',' + this.tiltY,
        'speed ' + Math.round(this.player.vx) + ',' + Math.round(this.player.vy)
      ];
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(8, 62, 128, lines.length * 12 + 8);
      ctx.fillStyle = '#5cff9d';
      ctx.font = '9px ' + FONT_MONO;
      ctx.textAlign = 'left';
      for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], 13, 74 + i * 12);
    }
  };

  MB.Game = Game;
})(typeof self !== 'undefined' ? self : this);
