/**
 * 精靈圖尺寸檢查：node tests/sprites.test.js
 * 每行長度必須一致，否則 drawSprite 會出錯。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '../js/sprites.js'), 'utf8');
const block = src.match(/var SPRITES = \{([\s\S]*?)\n  \};/);
assert.ok(block, '找不到 SPRITES 區塊');

const re = /(\w+): \[([\s\S]*?)\n    \]/g;
let m, count = 0;

while ((m = re.exec(block[1]))) {
  const name = m[1];
  const rows = [...m[2].matchAll(/'([^']*)'/g)].map(r => r[1]);
  const widths = [...new Set(rows.map(r => r.length))];
  assert.strictEqual(widths.length, 1, `${name} 每行長度不一致：${widths.join(', ')}`);
  assert.ok(rows.length > 0, `${name} 沒有像素行`);
  console.log(`  ✓ ${name} ${widths[0]}×${rows.length}`);
  count++;
}

assert.ok(count >= 6, '精靈數量不對');
console.log(`\n${count} sprites validated.\n`);
