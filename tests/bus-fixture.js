// テスト用の架空のバスデータと、それを暗号化する処理（鍵もテスト専用）
const crypto = require('node:crypto');
const KEY = Buffer.alloc(32, 1).toString('base64url');
const NEW_KEY = Buffer.alloc(32, 2).toString('base64url');

const time = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const every = (from, to, step) => { const a = []; for (let m = from; m <= to; m += step) a.push(time(m)); return a; };
const data = {
  DATA_CHECKED: '2026-01-02',
  busData: {
    '架空町（東方面）': { weekday: every(380, 1290, 17), weekend: every(400, 1280, 29) },
    '見本前（西方面）': { weekday: every(390, 1200, 45), weekend: every(420, 1190, 60) },
    // 補助扱いの系統（副）が、途中と最後に混ざる停留所
    '例示駅（乗り場1）': {
      weekday: every(385, 1285, 30).map((t, i) => ({ t, note: i % 5 === 3 || t > '20:00' ? '副' : '主' })),
      weekend: every(385, 1285, 60).map(t => ({ t, note: '主' })),
    },
  },
  HOME: { '架空町（東方面）': '東駅', '見本前（西方面）': '西駅' },
  MINOR: { '例示駅（乗り場1）': ['副'] },
  LIVE: { '架空町（東方面）': 'https://example.invalid/live' },
  NOTES: ['架空の説明'],
};

function lock(d, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(d), 'utf8'), c.final(), c.getAuthTag()]);
  return `const BUS_LOCKED={iv:"${iv.toString('base64')}",data:"${enc.toString('base64')}"};`;
}
module.exports = { data, KEY, NEW_KEY, lock };
