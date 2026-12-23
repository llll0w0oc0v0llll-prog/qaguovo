const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup, jsonFile, MARK } = require('./helper');
const FILE = 'sudoku-memo.html';
let t; before(async () => { t = await setup(); }); after(() => t.close());

const zeros = () => Array(81).fill(0);
// 正しい完成盤（1行ずつずらした並び）から作る
const full = Array.from({ length: 81 }, (_, i) => { const r = Math.floor(i / 9), c = i % 9; return (r * 3 + Math.floor(r / 3) + c) % 9 + 1; });
const puzzle = o => ({ id: 'p1', name: '問', phase: 'play', givens: zeros(), values: zeros(), notes: zeros(), solution: null, solCount: 0, created: 1, updated: 1, ...o });
const seed = (list, settings = { auto: true, hl: true, peer: true, noteHl: true }) => ({ init: d => { if (!localStorage.getItem('sudoku-memo-v1')) localStorage.setItem('sudoku-memo-v1', JSON.stringify(d)); }, arg: { puzzles: list, currentId: list[0].id, settings } });
const cell = (p, i) => p.locator('#board .cell').nth(i);
const vals = p => p.evaluate(() => cur().values);

test('盤の枠線を押しても、マスは選ばれずメモも消えない', async () => {
  const notes = zeros(); [0, 8, 10].forEach(i => { notes[i] = 16; });
  const p = await t.open(FILE, seed([puzzle({ notes })]));
  const b = await p.locator('#board').boundingBox();
  await p.mouse.click(b.x + 1, b.y + b.height / 2);
  await p.keyboard.press('5');
  assert.deepEqual(await p.evaluate(() => cur().notes), notes);
  assert.match(await p.textContent('#msg'), /先にマスを選んで/);
});

test('保存に失敗したら1回だけ知らせ、操作は続けられる', async () => {
  const p = await t.open(FILE, { init: () => { Storage.prototype.setItem = () => { throw new Error('full'); }; } });
  assert.equal(await p.locator('.cell').count(), 81);
  assert.match(await p.textContent('#msg'), /保存できません/);
  await cell(p, 0).click(); await p.keyboard.press('3');
  assert.equal((await vals(p))[0], 3);
  assert.deepEqual(p.errors, []);
});

test('読み込んだ値がタグとして動かず、形の違う問題は取り込まない', async () => {
  const v = zeros(); v[0] = MARK; v[1] = 4;
  const p = await t.open(FILE);
  const noGivens = puzzle({ id: 'x' }); delete noGivens.givens;
  await p.setInputFiles('#fileInput', jsonFile({ puzzles: [puzzle({ id: MARK, name: MARK, values: v, givens: v }), noGivens, null] }));
  await p.waitForTimeout(100);
  assert.ok(p.dialogs.some(m => m.startsWith('1 問')), p.dialogs.join());
  await p.evaluate(() => { DB.currentId = DB.puzzles[DB.puzzles.length - 1].id; render(); });
  await p.click('#btnMenu'); await p.click('#miEdit'); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => window.__x), undefined);
  assert.equal(await p.evaluate(() => cur().givens[1]), 4);
  assert.deepEqual(p.errors, []);
});

test('保存済みの値にタグが混ざっていても動かない', async () => {
  const v = zeros(); v[0] = MARK;
  const p = await t.open(FILE, seed([puzzle({ values: v })]));
  await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => window.__x), undefined);
});

test('書き出したファイルを読み込むと同じ内容になり、日付は端末のもの', async () => {
  const givens = zeros(); givens[0] = 5; const values = givens.slice(); values[1] = 3; const notes = zeros(); notes[2] = 7;
  const p = await t.open(FILE, { ...seed([puzzle({ givens, values, notes })]), time: '2026-12-23T08:00:00+09:00' });
  await p.click('#btnMenu');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#miExport')]);
  assert.equal(d.suggestedFilename(), 'sudoku-memo-2026-12-23.json');
  const data = JSON.parse(require('node:fs').readFileSync(await d.path(), 'utf8'));
  await p.setInputFiles('#fileInput', jsonFile(data)); await p.waitForTimeout(100);
  const [a, b] = await p.evaluate(() => DB.puzzles);
  assert.notEqual(a.id, b.id);
  for (const k of ['givens', 'values', 'notes', 'phase', 'name']) assert.deepEqual(b[k], a[k]);
});

test('Ctrl+Shift+Z でやり直せ、Ctrl+数字は盤面に入らない', async () => {
  const p = await t.open(FILE, seed([puzzle()]));
  await cell(p, 0).click(); await p.keyboard.press('3');
  await p.keyboard.press('Control+z'); assert.equal((await vals(p))[0], 0);
  await p.keyboard.press('Control+Shift+Z'); assert.equal((await vals(p))[0], 3);
  await p.keyboard.press('Control+7'); await p.keyboard.press('Control+0');
  assert.equal((await vals(p))[0], 3);
});

test('メニューを開いている間は裏の盤面を操作しない', async () => {
  const p = await t.open(FILE, seed([puzzle()]));
  await cell(p, 0).click(); await p.click('#btnMenu'); await p.keyboard.press('8');
  assert.equal((await vals(p))[0], 0);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.sheet.on').count(), 0);
});

test('スペースキー: Tabで選んだボタンは押せ、数字ボタンの直後は確定/メモの切替のまま', async () => {
  const p = await t.open(FILE, seed([puzzle()]));
  await cell(p, 0).click(); await p.locator('#pad button').nth(3).click();
  await p.keyboard.press('Space');
  assert.equal((await vals(p))[0], 4);
  assert.equal(await p.evaluate(() => mode), 'memo');
  await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Tab');
  await p.evaluate(() => document.querySelector('#btnMenu').focus());
  await p.keyboard.press('Space');
  assert.equal(await p.locator('#sheetMenu.on').count(), 1);
});

test('設定スイッチをキーボードで切り替えられ、名前はEnterで決まる', async () => {
  const p = await t.open(FILE, seed([puzzle()]));
  await p.click('#btnMenu'); await p.click('#miSettings');
  await p.getByRole('switch', { name: '確定を入れたらメモを自動で消す' }).focus();
  await p.keyboard.press('Space');
  assert.equal(await p.getAttribute('#tgAuto', 'aria-checked'), 'false');
  assert.equal(await p.evaluate(() => DB.settings.auto), false);
  await p.keyboard.press('Escape');
  await p.click('#btnMenu'); await p.click('#miRename'); await p.fill('#nameInput', '新しい名前'); await p.press('#nameInput', 'Enter');
  assert.equal(await p.evaluate(() => cur().name), '新しい名前');
});

test('開いている問題を削除したら、赤いマスと文言を次の問題に残さない', async () => {
  const v = zeros(); v[0] = v[1] = 5;
  const p = await t.open(FILE, seed([puzzle({ values: v }), puzzle({ id: 'p2', name: '別' })]));
  await p.click('#btnConflict'); assert.equal(await p.locator('.cell.bad').count(), 2);
  await p.click('#btnMenu'); await p.click('#miList');
  await p.locator('#listBody .cur button', { hasText: '削除' }).click();
  assert.equal(await p.locator('.cell.bad').count(), 0);
  assert.equal(await p.textContent('#msg'), '');
});

test('拡大を禁止しない・ダークモードでも主要ボタンの文字が読める', async () => {
  const p = await t.open(FILE, { ...seed([puzzle()]), colorScheme: 'dark' });
  assert.doesNotMatch(await p.getAttribute('meta[name=viewport]', 'content'), /user-scalable|maximum-scale/);
  const ratio = await p.evaluate(() => { const s = getComputedStyle(document.querySelector('#mFix'));
    const L = c => { const [r, g, b] = c.match(/\d+/g).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const [a, b] = [L(s.color), L(s.backgroundColor)].sort((x, y) => y - x); return (a + .05) / (b + .05); });
  assert.ok(ratio >= 4.5, String(ratio));
});

test('答えの判定: 1つ・複数・矛盾', async () => {
  const p = await t.open(FILE);
  const count = g => p.evaluate(g => { const r = solveCount(g, 2); return [r.count, r.invalid, r.sol]; }, g);
  const one = full.slice(); one[0] = one[40] = one[80] = 0;
  assert.deepEqual(await count(one), [1, false, full]);
  assert.equal((await count(zeros()))[0], 2);
  const bad = zeros(); bad[0] = bad[1] = 5;
  assert.equal((await count(bad))[1], true);
});

test('数字を入れ終える前に開始しても、画面が固まらない', async () => {
  const p = await t.open(FILE);
  // 以前は答えの確認に1秒以上かかっていた、数字の少ない配置
  for (const s of ['000020000400009000070000000000530000002000000008072190000000080000000000040000000', '000000036000000000500090000000000700300050000000000002000005000100000300060007000']) {
    const [count, ms] = await p.evaluate(s => { const a = performance.now(), r = solveCount([...s].map(Number), 2); return [r.count, performance.now() - a]; }, s);
    assert.equal(count, 2); assert.ok(ms < 500, `${ms}ms`);
  }
});
