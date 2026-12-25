/** 客人這一邊：看課程、報名、付款照舊；金額由伺服器算；查詢不給別人的資料。 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ECPAY, TEST_PASSWORD, checkMacValue, openDb, request, resetData, startServer } from './helpers.mjs';

const orderer = {
  orderMode: 'B2C', name: '測試客人乙', email: 'guest-b@example.test', phone: '0900000002',
  invoiceType: 'PERSONAL', carruerType: 'NONE',
};
const attendees = [{ name: '參加人一', email: '', phone: '', metadata: {} }, { name: '參加人二' }];

let db, site;
const post = (path, json) => request(site.origin, 'POST', path, { json });
const one = async (sql, args) => (await db.query(sql, args)).rows[0];

before(async () => {
  db = await openDb();
  await resetData(db);
  site = await startServer({ ADMIN_PASSWORD: TEST_PASSWORD });
});
after(async () => { await site?.stop(); await db?.end(); });

/** 綠界付款通知（自己算檢查碼，不連綠界） */
function notify(fields) {
  const params = {
    MerchantID: ECPAY.MerchantID, RtnCode: '1', RtnMsg: '交易成功', TradeNo: '2701010000000001',
    PaymentDate: '2027/01/01 12:00:00', PaymentType: 'Credit_CreditCard', SimulatePaid: '0', ...fields,
  };
  params.CheckMacValue ??= checkMacValue(params);
  return request(site.origin, 'POST', '/api/payments/ecpay/callback', {
    body: new URLSearchParams(params), headers: { Origin: 'https://payment.ecpay.example' },
  }).then((r) => r.text());
}

describe('公開頁', () => {
  test('打得開', async () => {
    for (const path of ['/home', '/workshops', '/workshops/ws-open', '/workshops/ws-open/checkout', '/music', '/music/inst-1', '/music/inst-1/checkout?packageId=pkg-open-inst-1', '/products', '/about', '/contact', '/internal-access', '/payment/result']) {
      assert.equal((await request(site.origin, 'GET', path)).status, 200, path);
    }
  });

  test('還沒發佈的工作坊看不到', async () => {
    const list = await (await request(site.origin, 'GET', '/api/bff/v1/workshops')).json();
    assert.deepEqual(list.data.map((w) => w.id), ['ws-open']);
    assert.equal((await request(site.origin, 'GET', '/api/bff/v1/workshops?id=ws-draft')).status, 404);
    assert.equal((await request(site.origin, 'GET', '/api/bff/v1/content?id=ws-draft')).status, 404);
    for (const path of ['/api/bff/v1/content?type=WORKSHOP', '/api/content?type=WORKSHOP']) {
      const items = await (await request(site.origin, 'GET', path)).json();
      assert.deepEqual(items.map((w) => w.id), ['ws-open'], path);
    }
  });
});

describe('工作坊報名到付款', () => {
  let orderId, tradeNo;

  test('建立訂單：金額是課程價格 × 人數，不看瀏覽器送來的', async () => {
    const res = await post('/api/bff/v1/orders/workshop', {
      contentId: 'ws-open', ...orderer, attendees, price: 1, totalAmount: 1, subtotal: 1, status: 'PAID',
    });
    assert.equal(res.status, 201);
    ({ orderId } = await res.json());
    const order = await one('select * from "Order" where id=$1', [orderId]);
    assert.equal(order.totalAmount, 2400);
    assert.equal(order.status, 'PENDING_PAYMENT');
  });

  test('付款頁打得開；送去綠界的金額跟訂單一樣，鑰匙不外流', async () => {
    assert.equal((await request(site.origin, 'GET', `/payment/checkout?orderId=${orderId}`)).status, 200);
    const { success, htmlForm } = await (await post('/api/payments/ecpay/create', { orderId, totalAmount: 1 })).json();
    assert.equal(success, true);
    assert.match(htmlForm, /name="TotalAmount"[^>]*value="2400"/);
    assert.ok(!htmlForm.includes(ECPAY.HashKey) && !htmlForm.includes(ECPAY.HashIV));
    tradeNo = (await one('select "merchantTradeNo" t from "Payment" where "orderId"=$1', [orderId])).t;
  });

  test('假的、金額不對的、別家的付款通知都不算', async () => {
    assert.equal(await notify({ MerchantTradeNo: tradeNo, TradeAmt: '2400', CheckMacValue: '0'.repeat(64) }), '0|Error');
    assert.equal(await notify({ MerchantTradeNo: tradeNo, TradeAmt: '1' }), '0|Error');
    assert.equal(await notify({ MerchantTradeNo: tradeNo, TradeAmt: '2400', MerchantID: '9999999' }), '0|Error');
    assert.equal((await one('select status s from "Order" where id=$1', [orderId])).s, 'PENDING_PAYMENT');
  });

  test('付款失敗的通知：訂單留在待付款，可以再付一次', async () => {
    const again = await (await post('/api/payments/ecpay/create', { orderId })).json();
    const other = /name="MerchantTradeNo"[^>]*value="(\w+)"/.exec(again.htmlForm)[1];
    assert.equal(await notify({ MerchantTradeNo: other, TradeAmt: '2400', RtnCode: '10100058', RtnMsg: '付款失敗' }), '1|OK');
    assert.equal((await one('select status s from "Order" where id=$1', [orderId])).s, 'PENDING_PAYMENT');
  });

  test('真的付款通知：訂單變已付款；同一則再來一次也沒事', async () => {
    assert.equal(await notify({ MerchantTradeNo: tradeNo, TradeAmt: '2400' }), '1|OK');
    assert.equal(await notify({ MerchantTradeNo: tradeNo, TradeAmt: '2400' }), '1|OK');
    const order = await one('select status, "paymentStatus" from "Order" where id=$1', [orderId]);
    assert.deepEqual(order, { status: 'PAID', paymentStatus: 'COMPLETED' });
    assert.equal((await post('/api/payments/ecpay/create', { orderId })).status, 409);
  });

  test('付完款，綠界把客人送回來（跨網站 POST）看得到結果頁', async () => {
    const res = await request(site.origin, 'POST', '/payment/result', {
      body: `RtnCode=1&MerchantTradeNo=${tradeNo}`,
      // 跟瀏覽器送出表單時一模一樣（不帶 charset）
      headers: { Origin: 'https://payment.ecpay.example', 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(res.status, 200);
  });

  test('查詢只說付了沒，不帶訂單、金額或人的資料', async () => {
    const body = await (await post('/api/payments/ecpay/query', { merchantTradeNo: tradeNo })).json();
    assert.deepEqual(body, { success: true, data: { merchantTradeNo: tradeNo, paymentStatus: 'COMPLETED' } });
  });
});

describe('音樂課程報名', () => {
  test('租金看後台的設定，不看瀏覽器送來的', async () => {
    for (const [sent, total] of [
      [{ rentalRequested: true, rentalAmount: 0 }, 6500],
      [{ rentalRequested: true, rentalAmount: -5000 }, 6500],
      [{ rentalRequested: false, rentalAmount: 500 }, 6000],
    ]) {
      const res = await post('/api/bff/v1/orders/music', { packageId: 'pkg-open-inst-1', ...orderer, attendees, ...sent });
      const { orderId } = await res.json();
      assert.equal((await one('select "totalAmount" t from "Order" where id=$1', [orderId])).t, total);
    }
  });

  test('還沒開放的方案、草稿工作坊不能報名', async () => {
    assert.equal((await post('/api/bff/v1/orders/music', { packageId: 'pkg-draft-inst-1', ...orderer, attendees })).status, 400);
    assert.equal((await post('/api/bff/v1/orders/workshop', { contentId: 'ws-draft', ...orderer, attendees })).status, 400);
  });
});

test('用別人的 email 報名，改不到那個人原本的資料，也看不到他的名字', async () => {
  const res = await post('/api/bff/v1/orders/workshop', {
    contentId: 'ws-open', ...orderer, name: '冒用的人', email: 'guest-a@example.test', phone: '0999999999', attendees,
  });
  const { orderId } = await res.json();
  const customer = await one('select name, phone from "Customer" where id=$1', ['cus-1']);
  assert.deepEqual(customer, { name: '測試客人甲', phone: '0900000001' });

  const order = await one('select "customerId", "fieldValues" from "Order" where id=$1', [orderId]);
  assert.equal(order.customerId, 'cus-1');
  assert.deepEqual(Object.values(order.fieldValues).sort(), ['0999999999', '冒用的人']);

  const html = await (await request(site.origin, 'GET', `/payment/checkout?orderId=${orderId}`)).text();
  assert.ok(html.includes('冒用的人') && !html.includes('測試客人甲'));
});
