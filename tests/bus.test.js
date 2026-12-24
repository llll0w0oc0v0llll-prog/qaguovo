const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { ROOT, setup } = require('./helper');
const { data, KEY, NEW_KEY, lock } = require('./bus-fixture');
const files = { 'data.js': lock(data, KEY) };
let t; before(async () => { t = await setup(files); }); after(() => t.close());

// 本物のデータは暗号化してあるので、架空の停留所で試す
const T = e => typeof e === 'string' ? e : e.t;
const keys = Object.keys(data.busData);
const WEEKDAY = '2026-12-21';                                       // 月曜日
const at = (hhmm, add = 0) => new Date(new Date(`${WEEKDAY}T${hhmm}:00+09:00`).getTime() + add * 1000).toISOString();
const onStop = key => ({ init: k => { localStorage.setItem('busView', 'stop'); localStorage.setItem('busStop', k); }, arg: key });
const longest = keys.reduce((a, k) => data.busData[k].weekday.length > data.busData[a].weekday.length && !data.MINOR[k] ? k : a, keys.find(k => !data.MINOR[k]));

// 鍵を覚えた端末として開き、画面の準備ができるまで待つ
const ready = p => p.waitForFunction(() => /照合/.test((document.querySelector('#foot') || document.querySelector('#dataChecked') || {}).textContent));
async function openBus(file, o = {}) {
  const p = await t.open(file, { ...o, init: ([k, f, a]) => { localStorage.setItem('busKey', k); if (f) (0, eval)('(' + f + ')')(a); }, arg: [KEY, o.init && String(o.init), o.arg] });
  await ready(p);
  return p;
}

test('2つのバス画面の共通処理が食い違っていない', () => {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\s+/g, '');
  const a = read('bus_board.html'), b = read('bus_timetable.html');
  for (const re of [/consteT=.*?;/, /consteN=.*?;/, /consttoSec=.*?};/, /constpad=.*?;/, /functionfmtCD\(sec\){.*?return`\$\{sec}秒`;}/]) {
    assert.ok(re.test(a), String(re)); assert.equal(a.match(re)[0], b.match(re)[0]);
  }
});

for (const phone of [true, false]) test(`停留所の画面で、選択や便の切替でページ全体が動かない（${phone ? 'スマホ' : 'PC'}幅）`, async () => {
  const list = data.busData[longest].weekday.map(T), mid = list[Math.floor(list.length / 2)];
  const p = await openBus('bus_timetable.html', { phone, time: at(mid, -5), ...onStop(longest) });
  assert.equal(await p.evaluate(() => scrollY), 0);
  const inView = () => p.evaluate(() => { const l = document.querySelector('#list').getBoundingClientRect(), r = document.querySelector('.r.now').getBoundingClientRect(); return r.top >= l.top - 1 && r.bottom <= l.bottom + 1; });
  assert.equal(await inView(), true);
  await p.click('#d-weekend'); assert.equal(await p.evaluate(() => scrollY), 0);
  await p.click('#d-weekday'); assert.equal(await p.evaluate(() => scrollY), 0);
  await p.clock.runFor(8000);
  assert.equal(await p.evaluate(() => scrollY), 0);
  assert.equal(await p.textContent('.r.now .t'), list[Math.floor(list.length / 2) + 1]);
});

test('一覧でダイヤを往復しても、次発の強調が付く', async () => {
  const p = await openBus('bus_timetable.html', { time: at('10:00'), ...onStop(longest) });
  await p.click('#tab-overview'); await p.click('#d-weekend'); await p.click('#d-weekday'); await p.click('#tab-stop');
  await p.clock.runFor(1500);
  assert.equal(await p.locator('.r.now').count(), 1);
});

test('最終便の後は全便が薄く、これから来る便は薄くしない', async () => {
  const list = data.busData[longest].weekday.map(T);
  const p = await openBus('bus_timetable.html', { time: at(list.at(-1), 30), ...onStop(longest) });
  assert.equal(await p.locator('.r.past').count(), list.length);
  const mk = Object.keys(data.MINOR).find(k => data.busData[k].weekday.some(e => data.MINOR[k].includes(e.note)));
  const arr = data.busData[mk].weekday;
  const i = arr.findIndex((e, n) => n > 0 && data.MINOR[mk].includes(e.note) && T(arr[n - 1]) < T(e));
  const q = await openBus('bus_timetable.html', { time: at(T(arr[i]), -30), ...onStop(mk) });
  assert.equal(await q.locator('.r.past').count(), i);
  await q.clock.runFor(32000);
  assert.equal(await q.locator('.r.past').count(), i + 1);
});

test('発車標: 画面を消さない設定を外すと、残らず解除される', async () => {
  const p = await openBus('bus_board.html', { init: () => {
    window.__locks = []; window.__fail = true;
    class L extends EventTarget { released = false; async release() { if (!this.released) { this.released = true; this.dispatchEvent(new Event('release')); } } }
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { const f = window.__fail; await new Promise(r => setTimeout(r, 50)); if (f) throw new Error('no'); const l = new L(); window.__locks.push(l); return l; } } });
  } });
  await p.waitForTimeout(100); await p.evaluate(() => { window.__fail = false; });
  await p.click('#gear'); await p.waitForTimeout(100);
  const held = () => p.evaluate(() => window.__locks.filter(l => !l.released).length);
  assert.equal(await held(), 1);
  await p.uncheck('#optWake'); await p.waitForTimeout(100); assert.equal(await held(), 0);
  await p.check('#optWake'); await p.uncheck('#optWake'); await p.waitForTimeout(150); assert.equal(await held(), 0);
  await p.check('#optWake'); await p.waitForTimeout(150); assert.equal(await held(), 1);
});

test('発車標: 設定画面はEscで閉じ、フォーカスが歯車に戻る', async () => {
  const p = await openBus('bus_board.html');
  await p.click('#gear'); assert.equal(await p.evaluate(() => document.activeElement.id), 'pclose');
  await p.keyboard.press('Escape');
  assert.equal(await p.isVisible('#panelWrap'), false);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'gear');
});

const lockedText = async p => { await p.waitForSelector('#locked'); return p.textContent('#locked'); };
const savedKey = p => p.evaluate(() => localStorage.getItem('busKey'));

test('鍵が無い端末では、案内だけを出して中身を見せない', async () => {
  for (const f of ['bus_timetable.html', 'bus_board.html']) {
    const p = await t.open(f);
    assert.match(await lockedText(p), /専用リンクから開いて/);
    const html = await p.content();
    assert.ok(keys.every(k => !html.includes(k)));
    assert.deepEqual(p.errors, []);
  }
});

test('専用リンクを1回開けば、もう一方の画面も普段のURLで開ける', async () => {
  const p = await t.open('bus_timetable.html#k=' + KEY);
  await ready(p);
  assert.match(await p.textContent('#foot'), /架空の説明/);
  await p.goto(t.base + 'bus_board.html'); await ready(p);
  await p.goto(t.base + 'bus_timetable.html'); await ready(p);
  assert.equal(await p.locator('#stop option').count(), keys.length);
  assert.deepEqual(p.errors, []);
});

test('案内を出したまま専用リンクを開いても、画面が切り替わる', async () => {
  const p = await t.open('bus_board.html');
  await lockedText(p);
  await p.goto(t.base + 'bus_board.html#k=' + KEY); await ready(p);
});

test('間違った鍵では開けず、覚えている正しい鍵も失わない', async () => {
  for (const k of [NEW_KEY, 'abc', KEY.slice(0, -5)]) {
    const p = await t.open('bus_timetable.html#k=' + k);
    assert.match(await lockedText(p), /この鍵では開けません/);
    assert.equal(await savedKey(p), null);
  }
  const p = await openBus('bus_timetable.html');
  await p.goto('about:blank'); await p.goto(t.base + 'bus_timetable.html#k=' + NEW_KEY); await ready(p);
  assert.equal(await savedKey(p), KEY);
});

test('鍵を作り直すと古い鍵では開けず、新しいリンクで開ける', async () => {
  const s = await setup({ 'data.js': lock(data, NEW_KEY) });
  try {
    const p = await s.open('bus_timetable.html', { init: k => { if (!localStorage.getItem('busKey')) localStorage.setItem('busKey', k); }, arg: KEY });
    assert.match(await lockedText(p), /鍵が新しくなって/);
    await p.goto(s.base + 'bus_timetable.html#k=' + NEW_KEY); await ready(p);
    assert.equal(await savedKey(p), NEW_KEY);
  } finally { await s.close(); }
});

test('端末に保存できないときも、専用リンクからなら開ける', async () => {
  const p = await t.open('bus_timetable.html#k=' + KEY, { init: () => { Storage.prototype.setItem = () => { throw new Error('no'); }; } });
  await ready(p);
});

test('公開するデータは暗号化されている', () => {
  const s = fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8');
  assert.match(s, /^\/\*[^*]*\*\/\nconst BUS_LOCKED=\{iv:"[\w+/=]+",data:"[\w+/=]+"\};\n$/);
});

test('時刻表: 手動で選んだダイヤは、その日のうちだけ覚える', async () => {
  const pressed = p => p.evaluate(() => ['weekday', 'weekend'].filter(d => document.querySelector('#d-' + d).getAttribute('aria-pressed') === 'true').join());
  const p = await openBus('bus_timetable.html', { time: at('10:00') });         // 平日
  assert.equal(await pressed(p), 'weekday');
  await p.click('#d-weekend'); await p.reload(); await ready(p);
  assert.equal(await pressed(p), 'weekend');
  await p.click('#d-weekday'); await p.reload(); await ready(p);
  assert.equal(await pressed(p), 'weekday');
  await p.click('#d-weekend');
  await p.clock.setSystemTime(new Date('2026-12-22T09:00:00+09:00'));            // 翌日（平日）は自動に戻る
  await p.reload(); await ready(p);
  assert.equal(await pressed(p), 'weekday');
  await p.evaluate(() => localStorage.setItem('busDay', '壊れた値')); await p.reload(); await ready(p);
  assert.equal(await pressed(p), 'weekday');
  assert.deepEqual(p.errors, []);
});
