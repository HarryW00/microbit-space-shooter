/**
 * 協定單元測試：node tests/protocol.test.js
 * 唔需要瀏覽器，直接用 Node 跑。
 */
'use strict';
const assert = require('assert');
const P = require('../js/protocol.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓ ' + name);
}

console.log('protocol.js');

test('解析 x,y', () => {
  const m = P.parseLine('5,-3');
  assert.strictEqual(m.t, 'tilt');
  assert.strictEqual(m.x, 5);
  assert.strictEqual(m.y, -3);
});

test('舊版 ±1023 自動縮放', () => {
  const m = P.parseLine('1024,-1024');
  assert.strictEqual(m.x, 10);
  assert.strictEqual(m.y, -10);
});

test('括號格式仍然接受', () => {
  const m = P.parseLine('(3),(4)');
  assert.strictEqual(m.x, 3);
  assert.strictEqual(m.y, 4);
});

test('超出 ±10 會當成舊版原始值縮放', () => {
  assert.strictEqual(P.parseLine('99,0').x, 1);      // 99 mg ≈ 1 單位
  assert.strictEqual(P.parseLine('2000,0').x, 10);   // 超出量程 → 夾住
  assert.strictEqual(P.parseLine('1024,0').x, 10);
});

test('指令 s / shoot / c / p', () => {
  assert.strictEqual(P.parseLine('s').t, 'shoot');
  assert.strictEqual(P.parseLine('SHOOT').t, 'shoot');
  assert.strictEqual(P.parseLine('c').t, 'calibrate');
  assert.strictEqual(P.parseLine('p').t, 'ping');
});

test('垃圾字串回傳 null；第三個數值（Z 軸）容許', () => {
  assert.strictEqual(P.parseLine('hello'), null);
  assert.strictEqual(P.parseLine('1,2,x'), null);
  assert.strictEqual(P.parseLine(''), null);
  assert.strictEqual(P.parseLine('1,2,3').x, 1);
});

test('黏包：一次收到多行', () => {
  const p = new P.Parser();
  const msgs = p.push('1,2\n3,4\ns\n');
  assert.strictEqual(msgs.length, 3);
  assert.deepStrictEqual([msgs[0].x, msgs[1].x, msgs[2].t], [1, 3, 'shoot']);
});

test('半包：座標被拆開兩次送出', () => {
  const p = new P.Parser();
  assert.deepStrictEqual(p.push('5,'), []);
  const msgs = p.push('-3\n');
  assert.strictEqual(msgs.length, 1);
  assert.strictEqual(msgs[0].x, 5);
  assert.strictEqual(msgs[0].y, -3);
});

test('半包跨越多個封包', () => {
  const p = new P.Parser();
  const a = p.push('1,');
  const b = p.push('2\n3,');
  const c = p.push('4\n');
  const all = a.concat(b, c);
  assert.deepStrictEqual(all.map(m => m.x), [1, 3]);
});

test('\\r\\n 換行', () => {
  const p = new P.Parser();
  const msgs = p.push('2,3\r\n');
  assert.strictEqual(msgs[0].y, 3);
});

test('coalesce 只保留最新座標', () => {
  const msgs = [
    { t: 'shoot' },
    { t: 'tilt', x: 1, y: 1 },
    { t: 'tilt', x: 7, y: -2 }
  ];
  const b = P.coalesce(msgs);
  assert.strictEqual(b.tilt.x, 7);
  assert.strictEqual(b.dropped, 1);
  assert.strictEqual(b.events.length, 1);
  assert.strictEqual(b.events[0].t, 'shoot');
});

test('無換行的失控緩衝區不會拋錯', () => {
  const p = new P.Parser();
  p.push('x'.repeat(900));
  const msgs = p.push('\n5,5\n');
  assert.ok(Array.isArray(msgs));
  assert.strictEqual(p.stats.overflow, 1);
});

console.log('\n' + passed + ' tests passed.\n');
