const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { ROOT, setup } = require('./helper');
let t; before(async () => { t = await setup(); }); after(() => t.close());
const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));

for (const f of pages) test(`${f}: 例外なく開き、横にはみ出さない`, async () => {
  for (const phone of [true, false]) {
    const p = await t.open(f, { phone });
    await p.waitForTimeout(100);
    assert.deepEqual(p.errors, []);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `phone=${phone}`);
    await p.context().close();
  }
});

test('外部のスクリプト・CSS・フォントを読み込まない', () => {
  for (const f of pages) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /<script[^>]+src="https?:|<link[^>]+href="https?:|url\(["']?https?:/, f);
});

test('一覧のリンク先のファイルが実在し、日付の書き方がそろっている', () => {
  const html = fs.readFileSync(path.join(ROOT, 'list_view.html'), 'utf8');
  for (const [, f] of html.matchAll(/github\.io\/qaguovo\/([^"]+)"/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  const cards = [...html.matchAll(/class="card-no">(\d+)</g)].map(m => Number(m[1]));
  assert.deepEqual(cards, cards.map((_, i) => i + 1), 'カードの番号が連番');
  for (const [, d] of html.matchAll(/最終更新：([^<]*)</g)) assert.match(d, /^(\d{4}\/\d{2}\/\d{2})?$/);
});
