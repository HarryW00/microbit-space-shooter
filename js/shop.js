/**
 * shop.js — 補給站（升級商店）
 * 每次清波後開啟；金幣只在今次任務內有效。
 */
(function (root) {
  'use strict';
  var MB = root.MB = root.MB || {};

  // 小型像素圖示（9×9 內）
  var ICONS = {
    shield: [
      '..CCCCC..',
      '.CWWWWWC.',
      'CWWWWWWWC',
      'CWWWWWWWC',
      '.CWWWWWC.',
      '..CWWWC..',
      '...CWC...',
      '....C....'
    ],
    armor: [
      '..GGGGG..',
      '.GSSSSSG.',
      'GSSSSSSSG',
      'GSDSSSDSG',
      'GSSSSSSSG',
      '.GSSSSSG.',
      '..GSSSG..',
      '...GGG...'
    ],
    magnet: [
      '.CC...CC.',
      '.CC...CC.',
      '.CC...CC.',
      '.CC...CC.',
      '.CCC.CCC.',
      '..CCCCC..',
      '...CCC...'
    ],
    fortune: [
      '....Y....',
      '...YYY...',
      'YYYYYYYYY',
      '.YYYYYYY.',
      '..YYYYY..',
      '..YY.YY..',
      '.Y.....Y.'
    ],
    repair: [
      '...XXX...',
      '...XXX...',
      '...XXX...',
      'XXXXXXXXX',
      'XXXXXXXXX',
      '...XXX...',
      '...XXX...',
      '...XXX...'
    ]
  };

  var CATALOG = [
    {
      id: 'weapon', name: '主炮火力', max: 4, base: 1,
      costs: [30, 70, 140], icon: 'player',
      desc: '單發 → 2 / 3 / 5 連發，射速同步提升。'
    },
    {
      id: 'shield', name: '機體護盾', max: 3, base: 0,
      costs: [35, 75, 120], icon: 'shield',
      desc: '每級 +30 最大 HP，購買時即時修復 30 HP。'
    },
    {
      id: 'armor', name: '裝甲鍍層', max: 2, base: 0,
      costs: [45, 100], icon: 'armor',
      desc: '減少 18% / 33% 受到的傷害。'
    },
    {
      id: 'magnet', name: '金幣磁石', max: 2, base: 0,
      costs: [25, 60], icon: 'magnet',
      desc: '自動吸取範圍 24 → 54 → 84 px。'
    },
    {
      id: 'fortune', name: '尋金程式', max: 2, base: 0,
      costs: [30, 70], icon: 'fortune',
      desc: '32% / 64% 機會令每枚金幣變成 2 金幣。'
    },
    {
      id: 'repair', name: '緊急維修', max: 99, base: 0,
      costs: [20], icon: 'repair',
      desc: '即時回復 30 HP，可重複購買。'
    }
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var Shop = {
    CATALOG: CATALOG,
    game: null,
    onContinue: null,

    byId: function (id) {
      for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i];
      return null;
    },

    init: function (game) {
      this.game = game;
      this.modal = document.getElementById('shop-modal');
      this.grid = document.getElementById('shop-grid');
      this.waveEl = document.getElementById('shop-wave');
      this.coinsEl = document.getElementById('shop-coins');
      this.subEl = document.getElementById('shop-sub');
      this.hintEl = document.getElementById('shop-hint');

      var self = this;
      document.getElementById('btn-continue').addEventListener('click', function () {
        self.close();
        if (self.game.allUpgradesMaxed()) self.game.victory('upgrades');
        else if (self.onContinue) self.onContinue();
      });
    },

    open: function (wave, bonus) {
      this.waveEl.textContent = wave;
      this.subEl.textContent = '清波獎勵 +' + bonus + ' 金幣 · 下一波：' +
        ((wave + 1) % 5 === 0 ? '首領戰' : '敵人增援');
      this.hintEl.textContent = this.game.allUpgradesMaxed()
        ? '全部裝備滿級 — 按「完成任務」打爆機。'
        : ((wave + 1) % 5 === 0
          ? '提示：保留金幣買裝甲，首領彈幕很難閃。'
          : '升級只套用到今次任務；任務結束後會重置。');
      this.modal.hidden = false;
      this.render();
      // 預設聚焦「繼續」，Enter 直接下一波；數字鍵 1–6 快速購買
      var cont = this.modal.querySelector('#btn-continue');
      if (cont) cont.focus();
    },

    close: function () {
      this.modal.hidden = true;
    },

    isOpen: function () {
      return this.modal && !this.modal.hidden;
    },

    render: function () {
      var game = this.game;
      var self = this;
      this.coinsEl.textContent = game.coins;
      this.grid.innerHTML = '';

      CATALOG.forEach(function (def) {
        var current = game.upgradeLevel(def.id);
        var maxed = def.id !== 'repair' && current >= def.max;
        var idx = def.id === 'weapon' ? current - 1 : current;
        var price = def.costs[Math.min(idx, def.costs.length - 1)];
        var full = def.id === 'repair' && game.player.hp >= game.player.maxHp;

        var card = el('article', 'item');
        card.dataset.id = def.id;
        if (maxed) card.classList.add('is-max');

        var top = el('div', 'item-top');
        var iconBox = el('div', 'item-icon');
        var cv = document.createElement('canvas');
        iconBox.appendChild(cv);
        top.appendChild(iconBox);

        var meta = el('div', 'item-meta');
        meta.appendChild(el('div', 'item-name', def.name));
        var pips = el('div', 'item-lv');
        var total = def.id === 'repair' ? 0 : def.max;
        if (total) {
          for (var i = 0; i < total; i++) {
            var pip = el('i');
            if (i < current) pip.classList.add('on');
            pips.appendChild(pip);
          }
        } else {
          pips.appendChild(el('span', 'item-tag', '消耗品'));
        }
        meta.appendChild(pips);
        top.appendChild(meta);
        card.appendChild(top);

        card.appendChild(el('p', 'item-desc', def.desc));

        var buyRow = el('div', 'item-buy');
        var priceEl = el('span', 'price');
        var btn = el('button', 'btn', '購買');
        btn.type = 'button';

        if (maxed) {
          priceEl.textContent = '已滿級';
          priceEl.classList.add('free');
          btn.disabled = true;
          btn.textContent = 'MAX';
        } else {
          priceEl.textContent = price + ' 金幣';
          if (game.coins < price) btn.disabled = true;
          if (full) {
            btn.disabled = true;
            btn.textContent = 'HP 已滿';
          }
        }

        btn.addEventListener('click', function () {
          self.buy(def.id, card);
        });
        // 鍵盤：數字鍵對應卡片
        buyRow.appendChild(priceEl);
        buyRow.appendChild(btn);
        card.appendChild(buyRow);

        // 圖示
        var scale = def.icon === 'player' ? 2 : 4;
        if (ICONS[def.icon]) {
          MB.Sprites.paintMatrixIcon(cv, ICONS[def.icon], scale);
        } else {
          MB.Sprites.paintInto(cv, def.icon, scale);
        }

        self.grid.appendChild(card);
      });

      // 全部滿級時，繼續鍵變成「完成任務」
      var cont = document.getElementById('btn-continue');
      if (cont) {
        var maxed = game.allUpgradesMaxed();
        cont.textContent = maxed ? '完成任務 →' : '繼續下一波 →';
        if (maxed) this.hintEl.textContent = '全部裝備滿級 — 按「完成任務」打爆機。';
      }
    },

    buy: function (id, card) {
      var res = this.game.buyUpgrade(id);
      if (!res.ok) {
        if (MB.Sfx) MB.Sfx.deny();
        if (card) {
          card.classList.remove('is-denied');
          void card.offsetWidth;
          card.classList.add('is-denied');
          setTimeout(function () { card.classList.remove('is-denied'); }, 260);
        }
        return;
      }
      if (MB.Sfx) MB.Sfx.buy();
      this.render();
      // render() 會換走舊卡片，所以喺新卡片上做閃光
      var fresh = this.grid.querySelector('.item[data-id="' + id + '"]');
      if (fresh) {
        fresh.classList.add('is-bought');
        setTimeout(function () { fresh.classList.remove('is-bought'); }, 450);
      }
    },

    buyByIndex: function (i) {
      var def = CATALOG[i];
      if (!def) return;
      var card = this.grid.querySelector('.item[data-id="' + def.id + '"]');
      this.buy(def.id, card);
    }
  };

  // 把 9×9 圖示畫入 canvas（置中）
  MB.Sprites.paintMatrixIcon = function (canvas, matrix, scale) {
    var w = matrix[0].length, h = matrix.length;
    canvas.width = w * scale;
    canvas.height = h * scale;
    var g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    MB.Sprites.drawMatrix(g, matrix, canvas.width / 2, canvas.height / 2, scale);
  };

  MB.Shop = Shop;
})(typeof self !== 'undefined' ? self : this);
