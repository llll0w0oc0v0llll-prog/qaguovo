const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup, MARK } = require('./helper');
const FILE = 'gtest_practice.html';
let t; before(async () => { t = await setup(); }); after(() => t.close());

const code = o => 'GTEST2|' + Buffer.from(JSON.stringify(o)).toString('base64');
async function restore(p, obj, mode = '#replace') {
  await p.evaluate(() => renderBackup()); await p.fill('#imp', code(obj)); await p.click(mode);
  await p.waitForSelector('#qstart');
}
const stats = p => p.evaluate(() => JSON.parse(JSON.stringify(STATS)));
// 用語1つを wrong 回まちがえた記録
const weakStats = p => p.evaluate(() => { const s = blankStats(); QUESTIONS.slice(0, 40).forEach(q => { s.tags[q.t] = { correct: 0, total: 1, streak: 0 }; }); return s; });

test('問題データの形が正しい', async () => {
  const p = await t.open(FILE);
  const bad = await p.evaluate(() => { const ids = new Set();
    return QUESTIONS.filter(q => { const dup = ids.has(q.id); ids.add(q.id);
      return dup || !CMAP[q.c] || q.o.length !== 4 || !(q.a >= 0 && q.a < 4) || !q.t || !q.e || (q.v || []).some(v => v.o && v.o.length !== 4); }).map(q => q.id); });
  assert.deepEqual(bad, []);
});

test('復元コードの値がタグとして動かない', async () => {
  for (const mode of ['#replace', '#merge']) {
    const p = await t.open(FILE);
    const id = await p.evaluate(() => QUESTIONS[0].id), tag = await p.evaluate(() => QUESTIONS[0].t);
    const n = { correct: MARK, total: MARK };
    await restore(p, { v: 4, cats: { ai_def: n }, tags: { [tag]: { ...n, streak: MARK }, [MARK]: n }, questions: { [id]: { ...n, wrongOpts: { 0: MARK } } },
      sessions: [{ label: MARK, ...n, partial: true, planned: MARK }] }, mode);
    await p.evaluate(() => renderAnalysis()); await p.evaluate(() => renderBackup());
    await p.reload(); await p.waitForSelector('#qstart'); await p.waitForTimeout(100);
    assert.equal(await p.evaluate(() => window.__x), undefined, mode);
  }
});

test('保存済みの記録にタグが混ざっていても動かない', async () => {
  const p = await t.open(FILE, { init: m => localStorage.setItem('gtest:stats', JSON.stringify({ v: 4, cats: { ai_def: { correct: m, total: m } }, tags: {}, questions: {}, sessions: [{ label: m, correct: m, total: m }] })), arg: MARK });
  await p.waitForSelector('#qstart'); await p.evaluate(() => renderAnalysis()); await p.evaluate(() => renderBackup()); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => window.__x), undefined);
});

test('合算の復元で、共通の土台オブジェクトを書き換えない', async () => {
  const p = await t.open(FILE);
  const raw = '{"v":4,"cats":{},"tags":{"__proto__":{"correct":1,"total":1},"constructor":{"correct":1,"total":1}},"questions":{"__proto__":{"correct":1,"total":1,"wrongOpts":{"0":1}}}}';
  await p.evaluate(() => renderBackup());
  await p.fill('#imp', 'GTEST2|' + Buffer.from(raw).toString('base64')); await p.click('#merge'); await p.waitForSelector('#qstart');
  assert.deepEqual(await p.evaluate(() => [({}).correct, ({}).total, Object.correct]), [undefined, undefined, undefined]);
});

test('バックアップの往復で記録が変わらない', async () => {
  const p = await t.open(FILE);
  await p.evaluate(async () => { QUIZ = buildQuizByCats(null, 10); QUIZ.items.forEach((it, i) => { it.picked = i % 3 ? it.answerPos : (it.answerPos + 1) % 4; }); await finishQuiz(); });
  const s = await stats(p);
  await restore(p, s);
  const r = await stats(p); delete r.updated; delete s.updated;
  assert.deepEqual(r, s);
  await restore(p, s, '#merge');
  assert.equal(Object.values((await stats(p)).cats).reduce((a, c) => a + c.total, 0), 20);
});

test('旧形式（問題文がキー）のコードも引き継げる', async () => {
  const p = await t.open(FILE);
  const q = await p.evaluate(() => { const q = QUESTIONS.find(q => qhash(q.q) === q.id); return { id: q.id, q: q.q, wrong: q.o[(q.a + 1) % 4], k: String((q.a + 1) % 4), t: q.t }; });
  await restore(p, { v: 3, cats: { ai_def: { correct: 4, total: 5 } }, tags: { [q.t]: { correct: 4, total: 5 } }, questions: { [q.q]: { correct: 1, total: 2, wrongTexts: { [q.wrong]: 1 } } }, sessions: [] });
  const s = await stats(p);
  assert.deepEqual(s.questions[q.id], { correct: 1, total: 2, wrongOpts: { [q.k]: 1 } });
  assert.equal(s.tags[q.t].streak, 4);
});

test('今の問題に無い用語は苦手用語に出さない（記録は残す）', async () => {
  const p = await t.open(FILE);
  await restore(p, { v: 4, cats: {}, tags: { '廃止された用語': { correct: 0, total: 3, streak: 0 } }, questions: {}, sessions: [] });
  assert.equal(await p.locator('#qweaktags').count(), 0);
  assert.equal((await stats(p)).tags['廃止された用語'].total, 3);
});

test('分野と問数をキーボードで選べて、位置とフォーカスが動かない', async () => {
  const p = await t.open(FILE, { phone: true });
  await p.click('#qsetup');
  await p.evaluate(() => window.scrollTo(0, 120)); const y = await p.evaluate(() => scrollY);
  const chip = p.getByRole('button', { name: '20問' });
  await chip.focus({ preventScroll: true }).catch(() => {}); await p.evaluate(() => { document.querySelector('[data-n="20"]').focus({ preventScroll: true }); window.scrollTo(0, 120); });
  await p.keyboard.press('Enter');
  assert.equal(await chip.getAttribute('aria-pressed'), 'true');
  assert.equal(await p.getByRole('button', { name: '10問' }).getAttribute('aria-pressed'), 'false');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.n), '20');
  assert.equal(await p.evaluate(() => scrollY), y);
  await p.click('[data-c=ml]'); await p.click('#go');
  assert.deepEqual(await p.evaluate(() => [QUIZ.items.length, QUIZ.items.every(i => i.q.c === 'ml')]), [20, true]);
});

test('苦手用語の開閉で、読んでいる位置が動かない', async () => {
  const p = await t.open(FILE, { phone: true });
  await restore(p, await weakStats(p));
  await p.evaluate(() => { document.querySelector('#wttoggle').scrollIntoView(); }); const y = await p.evaluate(() => scrollY);
  assert.ok(y > 0);
  await p.click('#wttoggle');
  assert.equal(await p.getAttribute('#wttoggle', 'aria-expanded'), 'true');
  assert.ok(Math.abs(await p.evaluate(() => scrollY) - y) <= 1);
});

test('解答すると解説へ、次の問題では問題文へフォーカスが移る', async () => {
  const p = await t.open(FILE);
  await p.click('#qstart'); await p.locator('.opt').first().focus(); await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(() => document.activeElement.className), 'explain');
  await p.click('#next');
  assert.equal(await p.evaluate(() => document.activeElement.className), 'qtext');
});
