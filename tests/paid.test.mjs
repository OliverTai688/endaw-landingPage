/** 付完款之後：確認信寄得出去而且只寄一次，付款結果不會被弄亂，時間是台灣時間。 */
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
const logs = (orderId) =>
  rows('select "toEmail", status, error from "EmailLog" where "orderId"=$1 order by "toEmail"', [orderId]);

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

describe('確認信', () => {
  test('綠界馬上收到回應；回應之後程式就算被停住，信也已經寄完', async () => {
    const { orderId, notice } = await readyToPay();
    mailbox.delay = 1500;
    const started = Date.now();
    assert.equal(await notify(site.origin, notice, { 'x-test-freeze': '1' }), '1|OK');
    assert.ok(Date.now() - started < 1200, '綠界要等到信寄完才收到回應');

    const frozen = () => execFileSync('ps', ['-o', 'state=', '-p', String(site.pid)]).toString().startsWith('T');
    assert.ok(await until(frozen), '程式沒有停下來');
    const sent = mailbox.to();
    const written = await logs(orderId);
    process.kill(site.pid, 'SIGCONT');
    assert.deepEqual(sent, [...GUESTS].sort());
    assert.deepEqual(written.map((l) => l.status), ['SENT', 'SENT', 'SENT']);
  });

  test('信裡有課程、訂單編號、金額', async () => {
    const { orderId, notice } = await readyToPay();
    await notify(site.origin, notice);
    assert.ok(await until(() => mailbox.mails.length === 3));
    const [{ orderNumber }] = await rows('select "orderNumber" from "Order" where id=$1', [orderId]);
    const { raw } = mailbox.mails.find((m) => m.to === GUESTS[0]);
    for (const word of ['測試工作坊 ws-open', orderNumber, 'NT$ 3,600', '測試客人乙']) assert.ok(raw.includes(word), word);
  });

  test('音樂課程的信寫得出報的是哪一個方案，跟結帳頁同一個名字', async () => {
    const { notice } = await readyToPay('music', { packageId: 'pkg-open-inst-1' });
    await notify(site.origin, notice);
    assert.ok(await until(() => mailbox.mails.length === 3));
    for (const { raw } of mailbox.mails) assert.ok(raw.includes('<strong>測試樂器 inst-1 入門 — open 方案</strong>'), raw);
  });

  test('有一封退信：付款照樣完成，其他人收得到，紀錄看得到原因', async () => {
    const { orderId, notice } = await readyToPay();
    mailbox.reject.add('friend-1@example.test');
    assert.equal(await notify(site.origin, notice), '1|OK');
    assert.ok(await until(async () => (await logs(orderId)).length === 3));
    const byMail = Object.fromEntries((await logs(orderId)).map((l) => [l.toEmail, l]));
    assert.equal(byMail['friend-1@example.test'].status, 'FAILED');
    assert.match(byMail['friend-1@example.test'].error, /550/);
    assert.equal(byMail['friend-2@example.test'].status, 'SENT');
    assert.equal(byMail[GUESTS[0]].status, 'SENT');
    assert.deepEqual(await paid(orderId), PAID);
  });

  test('連信的範本都讀不到：付款照樣完成，每個收件人都留下失敗紀錄', async () => {
    const { orderId, notice } = await readyToPay();
    await db.query('alter table "EmailTemplate" rename to "EmailTemplate_away"');
    try {
      assert.equal(await notify(site.origin, notice), '1|OK');
      await until(async () => (await logs(orderId)).length === 3, 4000);
    } finally {
      await db.query('alter table "EmailTemplate_away" rename to "EmailTemplate"');
    }
    assert.deepEqual((await logs(orderId)).map((l) => [l.toEmail, l.status]), [...GUESTS].sort().map((g) => [g, 'FAILED']));
    assert.deepEqual(await paid(orderId), PAID);
  });
});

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

describe('付款時間', () => {
  const stored = async (orderId) =>
    (await rows(
      `select to_char(o."paidAt", 'YYYY-MM-DD HH24:MI:SS') "order", to_char(p."paidAt", 'YYYY-MM-DD HH24:MI:SS') payment
       from "Order" o join "Payment" p on p."orderId"=o.id where o.id=$1`,
      [orderId]
    ))[0];

  test('綠界給的是台灣時間，存進去是同一個時刻（UTC）', async () => {
    const { orderId, notice } = await readyToPay();
    await notify(site.origin, { ...notice, PaymentDate: '2027/01/01 02:30:15' });
    assert.deepEqual(await stored(orderId), { order: '2026-12-31 18:30:15', payment: '2026-12-31 18:30:15' });
  });

  test('時間空白或看不懂：付款照算，用收到的時間', async () => {
    for (const PaymentDate of ['', '不是時間']) {
      const { orderId, notice } = await readyToPay();
      assert.equal(await notify(site.origin, { ...notice, PaymentDate }), '1|OK');
      const { order } = await stored(orderId);
      assert.ok(Math.abs(Date.parse(`${order.replace(' ', 'T')}Z`) - Date.now()) < 10_000, order);
    }
  });
});
