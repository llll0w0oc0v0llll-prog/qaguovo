const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup, jsonFile, MARK } = require('./helper');
const FILE = 'hikkoshi-manager.html';
let t; before(async () => { t = await setup(); }); after(() => t.close());

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const png = n => ({ name: n, mimeType: 'image/png', buffer: Buffer.from(PNG.split(',')[1], 'base64') });
const box = (num, o = {}) => ({ id: 'b' + num, num, room: '', priority: 'normal', fragile: false, items: [], memo: '', photos: [], opened: false, created: 1, ...o });
const backup = (boxes, o = {}) => ({ app: 'hikkoshi-manager', version: 1, settings: { moveDate: '2027-01-10' }, checks: {}, customTasks: [], boxes, ...o });
async function load(p, data) {
  const n = p.dialogs.length;
  await p.setInputFiles('#importFile', jsonFile(data));
  await p.waitForFunction(() => /読み込み完了/.test(document.querySelector('#toast').textContent), null, { timeout: 3000 }).catch(() => {});
  return p.dialogs.slice(n);
}
async function addBox(p, room = '') {
  await p.click('#fabAdd'); await p.fill('#fRoom', room); await p.click('#btnSave');
  await p.waitForFunction(() => !document.querySelector('#boxDialog').open);
}
const stored = p => p.evaluate(() => dbGetAll());

test('壊れたファイルを読み込んでも、今の箱は消えない', async () => {
  const p = await t.open(FILE);
  await addBox(p, '台所'); await addBox(p, '寝室');
  const bad = box(2); delete bad.id;
  const msgs = await load(p, backup([box(1, { room: '新' }), bad]));
  assert.ok(msgs.some(m => m.includes('失敗')));
  await p.reload(); await p.waitForSelector('.box-card');
  assert.deepEqual((await stored(p)).map(b => b.room).sort(), ['台所', '寝室'].sort());
});

test('読み込みの書き込みが途中で失敗しても、今の箱は消えない', async () => {
  const p = await t.open(FILE);
  await addBox(p, '台所');
  await p.evaluate(() => { const o = IDBObjectStore.prototype.put; let n = 0;
    IDBObjectStore.prototype.put = function (...a) { if (++n === 2) throw new DOMException('full', 'QuotaExceededError'); return o.apply(this, a); }; });
  await load(p, backup([box(1), box(2)]));
  await p.reload(); await p.waitForSelector('.box-card');
  assert.deepEqual((await stored(p)).map(b => b.room), ['台所']);
});

test('書き出したデータは、読み込みで元どおりになる', async () => {
  const p = await t.open(FILE);
  const src = backup([box(1, { room: '台所', items: ['皿', '<b>'], memo: 'a&b', photos: [PNG] }), box(2)],
    { checks: { 't-net': true }, customTasks: [{ id: 'c1', group: 'g1', label: '追加', custom: true }] });
  await load(p, src);
  const out = await p.evaluate(() => buildBackupData());
  for (const k of ['boxes', 'checks', 'customTasks', 'settings']) assert.deepEqual(out[k], src[k]);
  assert.equal(await p.evaluate(() => document.querySelector('.photo-strip img').src), PNG);
  await p.click('.photo-strip img');
  assert.equal(await p.evaluate(() => document.querySelector('#photoBig').src), PNG);
});

test('読み込んだ値がタグとして動かない', async () => {
  const p = await t.open(FILE);
  await load(p, backup([box(1, { id: MARK, room: MARK, items: [MARK], memo: MARK, photos: [MARK, 'https://example.invalid/a.png'] })],
    { customTasks: [{ id: MARK, group: 'g1', label: MARK }] }));
  assert.equal(await p.locator('.box-card').count(), 1);
  await p.click('[data-act=edit]'); await p.waitForTimeout(100);
  await p.keyboard.press('Escape'); await p.click('#tabSchedule'); await p.waitForTimeout(100);
  await p.reload(); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => window.__x), undefined);
  assert.equal(await p.evaluate(() => [...document.querySelectorAll('.photo-strip img')].filter(i => i.getAttribute('src')).length), 0);
});

test('保存のダブルクリックで二重に登録されない', async () => {
  const p = await t.open(FILE);
  await p.click('#fabAdd'); await p.dblclick('#btnSave'); await p.waitForTimeout(200);
  assert.equal((await stored(p)).length, 1);
});

test('写真の処理が終わるまで保存できず、別の箱にも混ざらない', async () => {
  const p = await t.open(FILE);
  await p.evaluate(() => { const o = compressImage; window.compressImage = async f => { await new Promise(r => setTimeout(r, 300)); return o(f); }; });
  await p.click('#fabAdd'); await p.setInputFiles('#fPhotos', [png('a.png'), png('b.png')]);
  assert.equal(await p.isDisabled('#btnSave'), true);
  await p.click('#btnCancel');                       // 処理中にやめて、別の箱を開く
  await p.click('#fabAdd');
  await p.waitForTimeout(900);
  assert.equal(await p.evaluate(() => state.editPhotos.length), 0);
  await p.setInputFiles('#fPhotos', [png('c.png')]);
  await p.click('#btnSave'); await p.waitForSelector('.box-card');
  assert.equal((await stored(p))[0].photos.length, 1);
});

test('箱を保存できなかったら知らせ、入力は残す', async () => {
  const p = await t.open(FILE);
  await p.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await p.click('#fabAdd'); await p.fill('#fItems', '皿'); await p.click('#btnSave'); await p.waitForTimeout(100);
  assert.ok(p.dialogs.some(m => m.includes('保存できませんでした')));
  assert.equal(await p.inputValue('#fItems'), '皿');
  assert.equal(await p.isDisabled('#btnSave'), false);
});

test('開封の切替を保存できなかったら、元の状態に戻す', async () => {
  const p = await t.open(FILE);
  await addBox(p);
  await p.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await p.click('[data-act=toggle]'); await p.waitForSelector('#toast.show');
  assert.equal(await p.evaluate(() => state.boxes[0].opened), false);
});

test('IndexedDBが使えなくても、追加・読み込み・書き出しができる', async () => {
  const p = await t.open(FILE, { init: () => { Object.defineProperty(window, 'indexedDB', { value: { open() { throw new Error('no'); } } }); } });
  await addBox(p, '台所');
  assert.equal(await p.locator('.box-card').count(), 1);
  await load(p, backup([box(5), box(6)]));
  assert.deepEqual(await p.evaluate(() => buildBackupData().boxes.map(b => b.num)), [5, 6]);
});

test('絞り込み中の部屋が無くなったら、残りの箱を表示する', async () => {
  const p = await t.open(FILE);
  await addBox(p, '台所'); await addBox(p, '寝室');
  await p.selectOption('#roomFilter', { label: '台所' });
  assert.equal(await p.locator('.box-card').count(), 1);
  await p.click('[data-act=delete]');
  await p.waitForFunction(() => state.boxes.length === 1);
  assert.equal(await p.inputValue('#roomFilter'), '');
  assert.equal(await p.locator('.box-card').count(), 1);
});

test('検索に合う箱が無いことが分かる', async () => {
  const p = await t.open(FILE);
  await addBox(p, '台所');
  assert.equal(await p.isVisible('#noMatch'), false);
  await p.fill('#searchInput', 'ない言葉');
  assert.equal(await p.isVisible('#noMatch'), true);
  assert.equal(await p.isVisible('#emptyNote'), false);
});

test('入力途中の箱は、確認なしに消えない', async () => {
  const p = await t.open(FILE);
  await p.click('#fabAdd'); await p.keyboard.press('Escape');
  assert.equal(p.dialogs.length, 0);                 // 変更が無ければ聞かない
  await p.click('#fabAdd'); await p.fill('#fItems', '皿');
  p.answer = false; await p.keyboard.press('Escape'); await p.waitForTimeout(50);
  assert.equal(p.dialogs.length, 1);
  assert.equal(await p.evaluate(() => document.querySelector('#boxDialog').open), true);
  p.answer = true; await p.click('#btnCancel');
  assert.equal(await p.evaluate(() => document.querySelector('#boxDialog').open), false);
});

test('ダイアログは中央に出て、通知はその手前に見える', async () => {
  const p = await t.open(FILE, { phone: true });
  await p.click('#fabAdd'); await p.fill('#fNum', ''); await p.click('#btnSave');
  await p.waitForSelector('#toast.show');
  assert.equal(await p.evaluate(() => document.querySelector('#boxDialog').contains(document.querySelector('#toast'))), true);
  const b = await p.locator('#boxDialog').boundingBox();
  assert.ok(Math.abs(b.x - (375 - b.x - b.width)) < 2, JSON.stringify(b));
  await p.evaluate(() => toast('変更が溜まっています。上書き保存や共有でバックアップを')); await p.waitForTimeout(400);
  const tb = await p.locator('#toast').boundingBox();
  assert.ok(tb.x >= 0 && tb.x + tb.width <= 375, JSON.stringify(tb));
});

test('スマホでも自作タスクの×が見え、削除前に確かめる', async () => {
  const p = await t.open(FILE, { phone: true });
  await p.click('#tabSchedule'); await p.fill('[data-addinput=g1]', '電池'); await p.click('[data-addbtn=g1]');
  const vis = await p.evaluate(() => getComputedStyle(document.querySelector('.del-task')).visibility);
  if (await p.evaluate(() => matchMedia('(hover:none)').matches)) assert.equal(vis, 'visible');
  p.answer = false; await p.locator('.del-task').tap(); await p.waitForTimeout(50);
  assert.equal(p.dialogs.length, 1);
  assert.equal(await p.evaluate(() => state.customTasks.length), 1);
  p.answer = true; await p.locator('.del-task').tap(); await p.waitForTimeout(50);
  assert.equal(await p.evaluate(() => state.customTasks.length), 0);
});

test('変換確定のEnterでは追加せず、描き直しても入力途中の文字が残る', async () => {
  const p = await t.open(FILE);
  await p.click('#tabSchedule'); await p.fill('[data-addinput=g1]', '東京');
  await p.evaluate(() => document.querySelector('[data-addinput=g1]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })));
  assert.equal(await p.evaluate(() => state.customTasks.length), 0);
  await p.check('[data-task=t-net]');
  assert.equal(await p.inputValue('[data-addinput=g1]'), '東京');
  await p.press('[data-addinput=g1]', 'Enter');
  assert.equal(await p.evaluate(() => state.customTasks.length), 1);
  assert.equal(await p.inputValue('[data-addinput=g1]'), '');
});

test('スケジュールの変更もバックアップ通知の件数に入る', async () => {
  const p = await t.open(FILE);
  await p.click('#tabSchedule'); await p.check('[data-task=t-net]'); await p.check('[data-task=t-gas]');
  assert.equal(await p.evaluate(() => state.dirty), 2);
});

test('日付が変わったら、画面に戻ったときに残り日数を直す', async () => {
  const p = await t.open(FILE, { time: '2027-01-08T23:59:00+09:00', init: () => localStorage.setItem('hikkoshi-v1', '{"moveDate":"2027-01-10"}') });
  assert.match(await p.textContent('#countdown'), /あ?と?.*2.*日/);
  await p.clock.runFor(120000);
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.match(await p.textContent('#countdown'), /1/);
});

test('書き込みの確定に失敗したら「保存しました」と出さない', async () => {
  const p = await t.open(FILE);
  // 要求は成功するが、最後の確定で取り消される（容量不足のときの実際の動き）
  await p.evaluate(() => { const o = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) { const q = o.apply(this, a), tx = this.transaction; q.addEventListener('success', () => tx.abort()); return q; }; });
  await p.click('#fabAdd'); await p.fill('#fItems', '皿'); await p.click('#btnSave'); await p.waitForTimeout(150);
  assert.ok(p.dialogs.some(m => m.includes('保存できませんでした')));
  assert.equal(await p.evaluate(() => state.boxes.length), 0);
  assert.equal(await p.evaluate(() => document.querySelector('#boxDialog').open), true);
});

test('引越し日を決めていないときは3週間後を仮に表示し、決めた日付は保つ', async () => {
  const p = await t.open(FILE, { time: '2027-03-15T01:00:00+09:00' });
  assert.equal(await p.inputValue('#moveDate'), '2027-04-05');
  await p.click('#tabSchedule'); await p.fill('#moveDate', '2027-05-01'); await p.reload();
  assert.equal(await p.inputValue('#moveDate'), '2027-05-01');
});

test('検索しても、写真は正しい箱に表示される', async () => {
  const p = await t.open(FILE);
  const tag = s => PNG + s.repeat(4);                 // 箱ごとに見分けられる写真
  await load(p, backup([box(1, { room: '台所', photos: [tag('A'), tag('B')] }), box(2, { room: '寝室', photos: ['https://example.invalid/x.png', tag('C')] }), box(3, { room: '寝室', photos: [tag('D')] })]));
  const srcs = () => p.evaluate(() => [...document.querySelectorAll('.photo-strip img')].map(i => [i.dataset.id, (i.getAttribute('src') || '').slice(-4)]));
  assert.deepEqual(await srcs(), [['b1', 'AAAA'], ['b1', 'BBBB'], ['b2', ''], ['b2', 'CCCC'], ['b3', 'DDDD']]);
  await p.fill('#searchInput', '寝室');
  assert.deepEqual(await srcs(), [['b2', ''], ['b2', 'CCCC'], ['b3', 'DDDD']]);
});

test('同じIDの箱が重複したファイルは、今の箱に触れずに断る', async () => {
  const p = await t.open(FILE);
  await addBox(p, '台所');
  await load(p, backup([box(1), box(2, { id: 'b1' })]));
  assert.deepEqual((await stored(p)).map(b => b.room), ['台所']);
});
