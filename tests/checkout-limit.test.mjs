/** 報名和付款的次數限制：很寬、各算各的網路、擋到時說得清楚。 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, request, resetData, startServer } from './helpers.mjs';

let db, site;
before(async () => {
  db = await openDb();
  await resetData(db);
  // VERCEL=1：來源位址看 Vercel 填的標頭；Upstash 指到不存在的主機，等於計次服務不在
  site = await startServer({
    VERCEL: '1',
    UPSTASH_REDIS_KV_REST_API_URL: 'https://gone.invalid',
    UPSTASH_REDIS_KV_REST_API_TOKEN: 'not-a-real-token',
  });
});
after(async () => { await site?.stop(); await db?.end(); });

const order = {
  packageId: 'pkg-open-inst-1', contentId: 'ws-open', orderMode: 'B2C', name: '測試客人', email: 'guest-c@example.test',
  phone: '0900000003', invoiceType: 'PERSONAL', attendees: [{ name: '參加人一' }],
};
const send = (ip, path, json) =>
  request(site.origin, 'POST', path, { json, headers: { 'X-Vercel-Forwarded-For': ip } });
async function many(times, ...args) {
  const statuses = [];
  while (statuses.length < times) {
    const batch = Math.min(20, times - statuses.length);
    statuses.push(...(await Promise.all(Array.from({ length: batch }, () => send(...args)))).map((r) => r.status));
  }
  return statuses;
}

test('報名：同一個網路 10 分鐘 120 次以內都過，再多才擋，別的網路不受影響', async () => {
  const [school, home] = ['198.51.100.1', '198.51.100.2'];
  const passed = [
    ...(await many(60, school, '/api/bff/v1/orders/music', order)),
    ...(await many(60, school, '/api/bff/v1/orders/workshop', order)),
  ];
  assert.deepEqual(new Set(passed), new Set([201]));

  const count = async () => (await db.query('select count(*)::int n from "Order"')).rows[0].n;
  const orders = await count();
  for (const path of ['/api/bff/v1/orders/music', '/api/bff/v1/orders/workshop']) {
    const res = await send(school, path, order);
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
    const { success, error } = await res.json();
    assert.equal(success, false);
    assert.match(error, /請等 \d+ 分鐘/);
  }
  assert.equal(await count(), orders);
  assert.equal((await send(home, '/api/bff/v1/orders/music', order)).status, 201);
});

test('付款：跟報名分開算，同一個網路 10 分鐘 240 次', async () => {
  const school = '198.51.100.1';
  assert.deepEqual(new Set(await many(240, school, '/api/payments/ecpay/create', { orderId: 'ord-1' })), new Set([200]));
  assert.equal((await send(school, '/api/payments/ecpay/create', { orderId: 'ord-1' })).status, 429);
});
