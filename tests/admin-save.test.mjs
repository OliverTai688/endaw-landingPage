/** 後台存檔：存得成功、別人用到的資料還在；中途失敗就跟沒按過一樣。 */
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_PASSWORD, fingerprint, login, openDb, request, resetData, startServer } from './helpers.mjs';

let db, site, cookie;
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const api = async (method, path, json) => {
  const res = await request(site.origin, method, `/api/bff/v1/admin/${path}`, { cookie, json });
  return { status: res.status, ...(await res.json()) };
};
const load = async (path, id) => (await api('GET', path)).data.find((x) => x.id === id);

before(async () => {
  db = await openDb();
  await resetData(db);
  site = await startServer({ ADMIN_PASSWORD: TEST_PASSWORD });
  ({ cookie } = await login(site.origin));
});
after(async () => { await site?.stop(); await db?.end(); });

describe('樂器（pkg-open-inst-1 已經有學員報名）', () => {
  beforeEach(async () => {
    await resetData(db);
    await db.query(`insert into "MusicFAQ" (id, "instrumentId", question, answer, "sortOrder")
      values ('faq-1','inst-1','要自己帶樂器嗎','不用',0), ('faq-2','inst-1','可以請假嗎','可以',1)`);
    await db.query(`update "MusicPackage" set "firstClassDate"='2027-03-06 06:00:00',
      "registrationStartDates"=array['2027-01-01 00:00:00'::timestamp] where id='pkg-open-inst-1'`);
  });
  const enrolled = () => rows(`select e.id, p.id pkg, p.name from "MusicEnrollment" e join "MusicPackage" p on p.id=e."packageId"`);
  const faqs = () => rows(`select id, question, answer from "MusicFAQ" where "instrumentId"='inst-1' order by "sortOrder"`);

  test('改名字、改價格、加一則常見問題：存得成功，學員和方案都還在', async () => {
    const inst = await load('music', 'inst-1');
    inst.name = '改過的樂器';
    inst.levels[0].packages.find((p) => p.id === 'pkg-open-inst-1').price = 3300;
    inst.faqs.push({ question: '新的問題', answer: '新的回答' });
    const saved = await api('PUT', 'music', inst);
    assert.equal(saved.status, 200, saved.error);

    assert.deepEqual(await enrolled(), [{ id: 'enr-1', pkg: 'pkg-open-inst-1', name: 'open 方案' }]);
    const [pkg] = await rows(`select price, "firstClassDate"::text d, "registrationStartDates"::text r from "MusicPackage" where id='pkg-open-inst-1'`);
    assert.deepEqual(pkg, { price: 3300, d: '2027-03-06 06:00:00', r: '{"2027-01-01 00:00:00"}' });
    assert.deepEqual((await faqs()).map((f) => f.question), ['要自己帶樂器嗎', '可以請假嗎', '新的問題']);
    assert.deepEqual((await faqs()).slice(0, 2).map((f) => f.id), ['faq-1', 'faq-2']);
  });

  test('加等級、加方案、拿掉沒人報的方案、換順序', async () => {
    const inst = await load('music', 'inst-1');
    inst.levels[0].packages = inst.levels[0].packages.filter((p) => p.id !== 'pkg-draft-inst-1');
    inst.levels[0].packages.push({ name: '新方案', lessonCount: 8, price: 5000, status: 'PUBLISHED' });
    inst.levels.unshift({ name: '進階', packages: [{ name: '進階方案', price: 9000 }] });
    inst.faqs.reverse();
    const saved = await api('PUT', 'music', inst);
    assert.equal(saved.status, 200, saved.error);
    assert.deepEqual(saved.data.levels.map((l) => [l.name, l.packages.map((p) => p.name)]), [
      ['進階', ['進階方案']],
      ['入門', ['open 方案', '新方案']],
    ]);
    assert.deepEqual((await faqs()).map((f) => f.id), ['faq-2', 'faq-1']);
  });

  test('沒送來的部分不動', async () => {
    const { levels, ...inst } = await load('music', 'inst-1');
    delete inst.faqs;
    assert.equal((await api('PUT', 'music', { ...inst, name: '只改名字' })).status, 200);
    assert.equal((await faqs()).length, 2);
    assert.equal((await load('music', 'inst-1')).levels[0].packages.length, levels[0].packages.length);
  });

  test('要刪掉已經有學員的方案：說清楚為什麼不行，整份都退回原樣', async () => {
    const inst = await load('music', 'inst-1');
    const same = await fingerprint(db);
    for (const levels of [[], [{ ...inst.levels[0], packages: [] }]]) {
      const saved = await api('PUT', 'music', { ...inst, name: '不會存進去', levels, faqs: [] });
      assert.equal(saved.status, 409);
      assert.match(saved.error, /「open 方案」已經有人報名/);
      assert.equal(await fingerprint(db), same);
    }
    const removed = await api('DELETE', 'music?id=inst-1');
    assert.equal(removed.status, 409);
    assert.match(removed.error, /「open 方案」已經有人報名/);
    assert.equal(await fingerprint(db), same);
  });

  test('付了錢、還沒建學員資料的方案也刪不掉', async () => {
    await db.query(`update "Order" set "musicPackageId"='pkg-open-inst-2', "paymentStatus"='COMPLETED' where id='ord-2'`);
    const inst = await load('music', 'inst-2');
    assert.equal((await api('PUT', 'music', { ...inst, levels: [] })).status, 409);
  });

  test('存到一半失敗（英文名稱跟別的樂器一樣）：全部退回原樣', async () => {
    const inst = await load('music', 'inst-2');
    await db.query(`insert into "MusicFAQ" (id, "instrumentId", question, answer) values ('faq-3','inst-2','問','答')`);
    const same = await fingerprint(db);
    const saved = await api('PUT', 'music', { ...inst, nameEn: 'inst-1', faqs: [] });
    assert.equal(saved.success, false);
    assert.match(saved.error, /已經有人用了/);
    assert.equal(await fingerprint(db), same);
  });

  test('拿別的樂器的方案編號來存，不會動到別的樂器', async () => {
    const [inst, other] = [await load('music', 'inst-2'), await load('music', 'inst-1')];
    const before1 = JSON.stringify(other);
    inst.levels = other.levels;
    inst.faqs = other.faqs;
    assert.equal((await api('PUT', 'music', inst)).status, 200);
    assert.equal(JSON.stringify(await load('music', 'inst-1')), before1);
  });
});

describe('商品', () => {
  beforeEach(() => resetData(db));

  test('存到一半失敗（網址名稱重複）：圖片、款式、規格都還在', async () => {
    const parts = {
      images: [{ url: '/logo/endaw.png', sortOrder: 0, isPrimary: true }],
      variants: [{ type: '顏色', value: '黑' }],
      specs: [{ label: '重量', value: '1 公斤' }],
    };
    assert.equal((await api('PUT', 'products', { id: 'prod-1', price: 800, ...parts })).status, 200);
    const same = await fingerprint(db);
    const saved = await api('PUT', 'products', { id: 'prod-1', slug: 'prod-2', ...parts });
    assert.equal(saved.success, false);
    assert.match(saved.error, /已經有人用了/);
    assert.equal(await fingerprint(db), same);
  });
});
