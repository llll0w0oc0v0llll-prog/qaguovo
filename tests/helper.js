// 各ページをローカルの簡易サーバーで開いて動作を確かめるための共通部品
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

// 別の版を試すときは QAGUOVO_DIR でフォルダを指定する
const ROOT = process.env.QAGUOVO_DIR || path.join(__dirname, '..');

// files: { 'ファイル名': '中身' } を渡すと、本物の代わりにそれを配信する
async function setup(files = {}) {
  const server = http.createServer((req, res) => {
    const name = path.basename(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = path.join(ROOT, name);
    if (files[name] !== undefined) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(files[name]); return; }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();

  // 1テストごとに保存領域が空の状態で開く
  async function open(file, { phone = false, time, init, arg, answer = true, colorScheme } = {}) {
    const ctx = await browser.newContext({
      locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme,
      viewport: phone ? { width: 375, height: 667 } : { width: 1280, height: 800 },
      hasTouch: phone, isMobile: phone,
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    page.errors = []; page.dialogs = []; page.answer = answer;
    page.on('pageerror', e => page.errors.push(String(e)));
    page.on('dialog', async d => {
      page.dialogs.push(d.message());
      const a = typeof page.answer === 'function' ? page.answer(d) : page.answer;
      if (a === false || a === null) await d.dismiss(); else await d.accept(typeof a === 'string' ? a : undefined);
    });
    if (time) await page.clock.install({ time: new Date(time) });
    if (init) await page.addInitScript(init, arg);
    await page.goto(base + file);
    return page;
  }
  return { open, base, close: async () => { await browser.close(); server.close(); } };
}

// ファイル選択欄に、その場で作ったJSONを渡す
const jsonFile = (data, name = 'data.json') =>
  ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)) });

// タグとして解釈されると印（window.__x）が付く、無害な検査用の文字列
const MARK = '"><img src=x onerror="window.__x=1">';

module.exports = { ROOT, setup, jsonFile, MARK };
