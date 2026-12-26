/** 付完款之後：同一筆付款來幾則通知，結果都一樣。 */
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_PASSWORD, notify, openDb, request, resetData, startServer, withMailbox } from './helpers.mjs';
import { openMailbox } from './mailbox.mjs';

const GUESTS = ['guest-b@example.test', 'friend-1@example.test', 'friend-2@example.test'];
const FAILED = { RtnCode: '10100058', RtnMsg: '付款失敗' };

let db, mailbox, site;
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, ms = 8000) {
  for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(50)) if (await check()) return true;
  return false;
}
/** 三個人報名（訂購人自己也填了信箱），走到付款這一步 */
async function readyToPay(kind = 'workshop', what = { contentId: 'ws-open' }) {
  const post = async (path, json) => (await request(site.origin, 'POST', path, { json })).json();
  const { orderId } = await post(`/api/bff/v1/orders/${kind}`, {
    ...what, orderMode: 'B2C', name: '測試客人乙', email: GUESTS[0], phone: '0900000002',
    invoiceType: 'PERSONAL', attendees: GUESTS.map((email, i) => ({ name: `參加人${i + 1}`, email })),
  });
  await post('/api/payments/ecpay/create', { orderId });
  const [{ t, amount }] = await rows('select "merchantTradeNo" t, "totalAmount" amount from "Payment" where "orderId"=$1', [orderId]);
  return { orderId, notice: { MerchantTradeNo: t, TradeAmt: String(amount) } };
}
const paid = async (orderId) =>
  (await rows(
    `select o.status, o."paymentStatus", p."paymentStatus" payment from "Order" o join "Payment" p on p."orderId"=o.id where o.id=$1`,
    [orderId]
  ))[0];
const PAID = { status: 'PAID', paymentStatus: 'COMPLETED', payment: 'COMPLETED' };

before(async () => {
  db = await openDb();
  await resetData(db);
  mailbox = await openMailbox();
  site = await startServer(withMailbox(mailbox, { ADMIN_PASSWORD: TEST_PASSWORD }));
});
after(async () => { await site?.stop(); await mailbox?.close(); await db?.end(); });
beforeEach(() => mailbox.clear());

describe('同一筆付款來很多則通知', () => {
  test('同一瞬間來 8 則：都回 1|OK，每個人只收到一封', async () => {
    const { orderId, notice } = await readyToPay();
    const answers = await Promise.all(Array.from({ length: 8 }, () => notify(site.origin, notice)));
    assert.deepEqual(new Set(answers), new Set(['1|OK']));
    await until(() => mailbox.mails.length >= 3);
    await sleep(1500);
    assert.deepEqual(mailbox.to(), [...GUESTS].sort());
    assert.deepEqual(await paid(orderId), PAID);
  });

  test('先失敗、後成功：已付款，寄一次', async () => {
    const { orderId, notice } = await readyToPay();
    assert.equal(await notify(site.origin, { ...notice, ...FAILED }), '1|OK');
    assert.equal((await paid(orderId)).payment, 'FAILED');
    assert.equal(await notify(site.origin, notice), '1|OK');
    assert.ok(await until(() => mailbox.mails.length === 3));
    assert.deepEqual(await paid(orderId), PAID);
  });

  test('成功之後又來失敗：還是已付款', async () => {
    const { orderId, notice } = await readyToPay();
    await notify(site.origin, notice);
    assert.equal(await notify(site.origin, { ...notice, ...FAILED }), '1|OK');
    assert.deepEqual(await paid(orderId), PAID);
  });

  test('成功和失敗擠在同一瞬間：還是已付款', async () => {
    for (let round = 0; round < 5; round++) {
      const { orderId, notice } = await readyToPay();
      await Promise.all(
        Array.from({ length: 10 }, (_, i) => notify(site.origin, i % 2 ? notice : { ...notice, ...FAILED }))
      );
      assert.deepEqual(await paid(orderId), PAID, `第 ${round + 1} 輪`);
    }
  });
});
