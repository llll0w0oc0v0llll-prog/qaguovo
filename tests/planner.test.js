const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helper');
const FILE = 'room-layout-planner.html';
let t; before(async () => { t = await setup(); }); after(() => t.close());

const room = p => p.evaluate(() => activeRoom());
async function drag(p, sel, dx, dy, mid) {
  const b = await p.locator(sel).boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.down();
  if (mid) await p.mouse.move(x + mid[0], y + mid[1], { steps: 4 });
  await p.mouse.move(x + dx, y + dy, { steps: 4 });
  return () => p.mouse.up();
}

test('配置は再読み込みしても残る', async () => {
  const p = await t.open(FILE);
  await p.click('[data-add=rack]'); await p.click('[data-add=corridor]');
  assert.equal(await p.locator('#toast.show').count(), 0);
  await p.reload();
  assert.equal(await p.locator('.item').count(), 1);
  assert.equal(await p.locator('.stage-corridor').count(), 1);
});

test('保存できない環境では失敗を知らせる', async () => {
  const p = await t.open(FILE, { init: () => { Storage.prototype.setItem = () => { throw new Error('full'); }; } });
  await p.click('[data-add=rack]');
  await p.waitForSelector('#toast.show');
  assert.match(await p.textContent('#toast'), /保存に失敗/);
});

test('壊れた保存データでも起動する', async () => {
  const p = await t.open(FILE, { init: () => localStorage.setItem('room-layout-data', '{"rooms":[{"id":1}]}') });
  await p.click('[data-add=rack]');
  assert.equal(await p.locator('.item').count(), 1);
  assert.deepEqual(p.errors, []);
});

test('壁に当てて戻しても、表示と実データの位置がずれない', async () => {
  const p = await t.open(FILE);
  await p.click('[data-add=rack]');
  const x0 = (await room(p)).items[0].x;
  const up = await drag(p, '.item .item-body', 0, 0, [-250, 0]);
  const live = await p.evaluate(() => parseFloat(document.querySelector('.item').style.left) / SCALE);
  const x1 = (await room(p)).items[0].x;
  await up();
  assert.ok(Math.abs(x1 - x0) < 0.5, `${x0} → ${x1}`);
  assert.ok(Math.abs(live - x1) < 0.5);
});

test('動線帯は部屋の外へ出ず、操作中も見た目が追従する', async () => {
  const p = await t.open(FILE);
  await p.click('[data-add=corridor]');
  let up = await drag(p, '.stage-corridor .tl', 600, 600);
  const c = (await room(p)).corridors[0];
  const left = await p.evaluate(() => parseFloat(document.querySelector('.stage-corridor').style.left) / SCALE);
  await up();
  assert.ok(c.x + c.w <= 300.01 && c.y + c.h <= 300.01, JSON.stringify(c));
  assert.ok(Math.abs(left - c.x) < 0.5);
  up = await drag(p, '.stage-corridor .br', -37, 0);
  const w = (await room(p)).corridors[0].w;
  const shown = await p.evaluate(() => parseFloat(document.querySelector('.stage-corridor').style.width) / SCALE);
  await up();
  assert.ok(Math.abs(shown - w) < 0.5);
  assert.match(await p.textContent('.w-label'), /^動線 \d+cm幅$/);
});

for (const phone of [true, false]) test(`動線帯の×を押すと消える（${phone ? 'スマホ' : 'PC'}幅）`, async () => {
  const p = await t.open(FILE, { phone });
  await p.click('[data-add=corridor]');
  await p.click('.stage-corridor .del');
  assert.equal(await p.locator('.stage-corridor').count(), 0);
});

test('カスタム家具: キャンセルで追加しない・負の寸法を入れない', async () => {
  const p = await t.open(FILE);
  p.answer = d => d.message().includes('名前') ? '棚' : null;
  await p.click('[data-add=custom]');
  assert.equal(await p.locator('.item').count(), 0);
  p.answer = d => d.message().includes('名前') ? '棚' : '-50';
  await p.click('[data-add=custom]');
  const it = (await room(p)).items[0];
  assert.ok(it.w > 0 && it.d > 0);
});

test('部屋を削除して追加しても名前が重ならない', async () => {
  const p = await t.open(FILE);
  await p.click('#btnAddRoom'); await p.click('#btnAddRoom');
  await p.click('.room-tab >> nth=0'); await p.click('#btnDeleteRoom'); await p.click('#btnAddRoom');
  const names = await p.evaluate(() => state.rooms.map(r => r.name));
  assert.equal(new Set(names).size, names.length, names.join());
});

test('配置図の余白では、スマホのスクロールを止めない', async () => {
  const p = await t.open(FILE, { phone: true });
  await p.click('[data-add=rack]');
  const ta = s => p.evaluate(s => getComputedStyle(document.querySelector(s)).touchAction, s);
  assert.notEqual(await ta('.stage-wrap'), 'none');
  assert.equal(await ta('.item'), 'none');
});

test('入力欄の名前が読み上げに伝わる', async () => {
  const p = await t.open(FILE);
  for (const n of ['部屋名', '幅 (cm)', '奥行 (cm)']) assert.equal(await p.getByLabel(n).count(), 1);
});

test('続けて追加しても、部屋の外にはみ出さない', async () => {
  const p = await t.open(FILE);
  for (let i = 0; i < 6; i++) await p.click('[data-add=corridor]');
  await p.click('[data-add=piano]');
  const r = await room(p);
  assert.ok(r.corridors.every(c => c.x + c.w <= r.w && c.y + c.h <= r.d));
  assert.ok(r.items.every(i => i.x + i.w <= r.w && i.y + i.d <= r.d));
});
