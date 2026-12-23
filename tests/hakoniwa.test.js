const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup, jsonFile, MARK } = require('./helper');
const FILE = 'hakoniwa.html';
let t; before(async () => { t = await setup(); }); after(() => t.close());

async function start(o) {
  const p = await t.open(FILE, o);
  await p.click('#btnStart');
  await p.waitForSelector('#map .hex');
  return p;
}
const G = p => p.evaluate(() => JSON.parse(JSON.stringify(G)));
async function load(p, data) { await p.setInputFiles('#fileIn', jsonFile(data)); await p.waitForTimeout(150); }

test('セーブの往復で内容が変わらない', async () => {
  const p = await start();
  await p.evaluate(() => { for (let i = 0; i < 5; i++) { nextTurn(); document.querySelector('#mEvent').classList.add('hide'); } });
  const g = await G(p);
  await load(p, { v: 2, G: g });
  assert.deepEqual((await G(p)).islands, g.islands);
  assert.deepEqual(p.errors, []);
});

test('読み込んだセーブの値がタグとして動かない', async () => {
  const p = await start();
  const g = await G(p); const me = g.islands[0];
  g.turn = MARK; g.maxTurn = MARK; g.goal = 'turn';
  me.name = MARK; me.area = MARK; me.ap = MARK; me.farm = MARK; me.factory = MARK;
  g.islands[1].name = MARK; g.islands[1].area = MARK; g.islands[1].farm = MARK;
  g.islands[1].monster = { x: 0, y: 0, life: MARK, name: MARK };
  me.monster = { x: 1, y: 1, life: MARK, name: MARK };
  me.map[0][0] = { t: 'farm', lv: MARK }; me.map[0][1] = { t: 'factory', lv: MARK }; me.map[0][2] = { t: 'forest', lv: MARK }; me.map[0][3] = { t: 'mountain', lv: MARK };
  g.log = [{ t: MARK, k: MARK, s: MARK }];
  await load(p, { v: 2, G: g });
  assert.match(await p.textContent('#log'), /onerror/);        // 読み込めていて、文字として出ている
  for (const [x, y] of [[0, 0], [1, 0], [2, 0], [3, 0], [1, 1]]) await p.evaluate(([x, y]) => { sel = { x, y }; render(); }, [x, y]);
  for (const i of [0, 1]) await p.evaluate(i => { viewIsl = i; drawIslView(); }, i);
  await p.waitForTimeout(150);
  assert.equal(await p.evaluate(() => window.__x), undefined);
});

test('入力した島の名前はそのまま文字で出る', async () => {
  const p = await t.open(FILE);
  await p.fill('#inName', '<b>A</b>島'); await p.click('#btnStart');
  assert.match(await p.textContent('#rank'), /<b>A<\/b>島/);
});

test('壊れたセーブを読み込んでも、今の進行と自動保存が残る', async () => {
  const p = await start();
  await p.evaluate(() => { nextTurn(); document.querySelector('#mEvent').classList.add('hide'); });
  const g = await G(p);
  const badDiff = { ...g, diff: 'none' };
  for (const bad of [{ v: 2, G: { turn: 1, islands: [{ map: [[]] }] } }, { v: 2, G: badDiff }, '{']) {
    await load(p, bad);
    assert.deepEqual((await G(p)).islands, g.islands);
    assert.equal((await G(p)).diff, g.diff);
  }
  assert.equal((await G(p)).turn, 2);
  await p.reload();
  assert.match(await p.textContent('#btnCont'), /T2/);
});

test('タイトルから壊れたセーブを読んでも、タイトルのまま', async () => {
  const p = await t.open(FILE);
  await load(p, { v: 2, G: { turn: 1, islands: [{ map: [[]] }] } });
  assert.equal(await p.isVisible('#mTitle'), true);
  assert.deepEqual(p.errors, []);
});

async function finish(p) {
  await p.evaluate(() => { G.goal = 'turn'; G.maxTurn = 1; nextTurn(); });
}
test('決着後に開き直しても、結果画面から続けられる', async () => {
  const p = await start();
  await finish(p); assert.equal(await p.isVisible('#mEnd'), true);
  await p.reload(); await p.click('#btnCont');
  assert.equal(await p.isVisible('#mEnd'), true);
  await p.click('#endCont');
  const before = (await G(p)).turn;
  await p.click('#btnTurn');
  assert.equal((await G(p)).turn, before + 1);
  assert.doesNotMatch(await p.textContent('#stats'), /終了/);
});

test('決着したターンの災害通知は出さず、続行後は出す', async () => {
  const p = await start();
  await p.evaluate(() => { window.stepIsland = (is, g, logs) => { if (is.isPlayer) logs.push({ is, k: 'bad', title: '台風', s: '台風', major: true }); }; });
  await finish(p);
  assert.equal(await p.isVisible('#mEvent'), false);
  await p.click('#endCont'); await p.click('#btnTurn');
  assert.equal(await p.isVisible('#mEvent'), true);
});

test('続きがあるときだけ、新しく始める前に確かめる', async () => {
  const p = await start();
  assert.equal(p.dialogs.length, 0);
  await p.evaluate(() => { nextTurn(); document.querySelector('#mEvent').classList.add('hide'); showTitle(); });
  p.answer = false; await p.click('#btnStart');
  assert.equal(p.dialogs.length, 1);
  assert.equal((await G(p)).turn, 2);
  p.answer = true; await p.click('#btnStart');
  assert.equal((await G(p)).turn, 1);
});

test('誘致活動は1ターンに1回だけ', async () => {
  const p = await start();
  await p.evaluate(() => { G.islands[0].money = 5000; render(); doCmd('yuchi'); doCmd('yuchi'); });
  const me = (await G(p)).islands[0];
  assert.equal(me.money, 4000);
  assert.equal(await p.isDisabled('[data-cmd=yuchi]'), true);
});

test('長く自動で進めても、値が壊れず例外も出ない', async () => {
  const p = await start();
  const ok = await p.evaluate(() => { G.goal = 'endl'; G.autoPause = false;
    for (let i = 0; i < 200; i++) nextTurn();
    return G.islands.every(s => [s.pop, s.money, s.food, s.area].every(v => Number.isFinite(v) && v >= 0)); });
  assert.equal(ok, true);
  assert.deepEqual(p.errors, []);
});
