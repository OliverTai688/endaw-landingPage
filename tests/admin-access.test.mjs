/**
 * 後台的門：每一支後台介面 × 五種身分。
 *   沒登入／舊的固定記號／亂改過簽章的記號／過期的記號 → 一律 401，而且資料庫一個字都沒變
 *   真的登入 → 做得到
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN } from './endpoints.mjs';
import { TEST_PASSWORD, fingerprint, login, openDb, request, resetData, startServer } from './helpers.mjs';

const label = ([method, path]) => `${method} ${path}`;
const send = (origin, [method, path, payload], cookie, headers) =>
  request(origin, method, path, {
    cookie,
    headers,
    ...(typeof payload === 'function' ? { body: payload() } : payload ? { json: payload } : {}),
  });

/** 舊版沒有這個檔，讓測試在舊版也跑得起來（用來確認抓得到問題） */
const session = await import('../src/lib/admin-session.ts').catch(() => null);

let db;
before(async () => { db = await openDb(); });
after(async () => { await db?.end(); });

describe('設好密碼的網站', () => {
  let site;
  before(async () => {
    await resetData(db);
    site = await startServer({ ADMIN_PASSWORD: TEST_PASSWORD });
  });
  after(async () => { await site?.stop(); });

  function strangers() {
    const list = [
      ['沒登入', undefined],
      ['舊的固定記號', 'internal_access=true'],
    ];
    if (session) {
      const name = session.ADMIN_COOKIE;
      const good = session.createSessionToken(TEST_PASSWORD);
      const flipped = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');
      const [version, exp, ...rest] = good.split('.');
      const extended = [version, String(Number(exp) + 86400), ...rest].join('.');
      const expired = session.createSessionToken(TEST_PASSWORD, Date.now() - session.SESSION_SECONDS * 1000 - 1000);
      const otherPassword = session.createSessionToken(`${TEST_PASSWORD}-old`);
      list.push(
        ['亂改過簽章的記號', `${name}=${flipped}`],
        ['自己把期限往後改的記號', `${name}=${extended}`],
        ['過期的記號', `${name}=${expired}`],
        ['用別組密碼簽的記號', `${name}=${otherPassword}`],
        ['固定字樣當記號', `${name}=true`],
        ['只有「顯示用」的記號', `${session.ADMIN_HINT_COOKIE}=1`]
      );
    }
    return list;
  }

  for (const [who, cookie] of strangers()) {
    describe(who, () => {
      for (const entry of ADMIN) {
        test(`${label(entry)} → 401，什麼都沒改`, async () => {
          const beforeHash = await fingerprint(db);
          const res = await send(site.origin, entry, cookie);
          assert.equal(await fingerprint(db), beforeHash, '資料庫被改了');
          assert.equal(res.status, 401);
        });
      }
      test('後台頁面 → 帶去登入頁', async () => {
        for (const page of ['/admin', '/admin/orders', '/admin/orders/ord-1']) {
          const res = await request(site.origin, 'GET', page, { cookie });
          assert.equal(res.status, 307, page);
          const to = new URL(res.headers.get('location'), site.origin);
          assert.equal(to.pathname, '/internal-access');
          assert.equal(to.searchParams.get('from'), page);
        }
      });
    });
  }

  test('亂改過的記號其實真的不一樣（避免測試自己寫錯）', () => {
    assert.ok(session, '找不到新的登入程式');
    assert.equal(session.verifySessionToken(session.createSessionToken(TEST_PASSWORD), TEST_PASSWORD), true);
  });

  describe('真的登入', () => {
    let cookie;
    before(async () => {
      await resetData(db);
      const r = await login(site.origin);
      assert.equal(r.res.status, 200);
      cookie = r.cookie;
    });

    test('登入記號：瀏覽器程式讀不到、只走加密連線、12 小時', async () => {
      const { cookies } = await login(site.origin);
      const main = cookies.find((c) => c.startsWith(`${session.ADMIN_COOKIE}=`));
      assert.match(main, /HttpOnly/i);
      assert.match(main, /Secure/i);
      assert.match(main, /SameSite=lax/i);
      assert.match(main, /Max-Age=43200/i);
    });

    test('改資料的動作，來源不是自己的網站 → 403，什麼都沒改', async () => {
      const beforeHash = await fingerprint(db);
      for (const entry of ADMIN.filter(([method]) => method !== 'GET')) {
        for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: `${site.origin}.evil.example` }]) {
          const res = await send(site.origin, entry, cookie, headers);
          assert.equal(res.status, 403, label(entry));
        }
      }
      assert.equal(await fingerprint(db), beforeHash);
    });

    for (const entry of ADMIN) {
      test(`${label(entry)} → 做得到`, async () => {
        const res = await send(site.origin, entry, cookie);
        const text = await res.text();
        const expected = entry[3];
        if (expected) assert.equal(res.status, expected, text);
        else assert.ok(res.ok, `${res.status} ${text.slice(0, 300)}`);
      });
    }

    test('改訂單真的有存進去', async () => {
      const { rows } = await db.query(`select status from "Order" where id='ord-1'`);
      assert.equal(rows[0].status, 'PROCESSING');
    });

    test('後台頁面打得開，已經登入的人開登入頁會直接進後台', async () => {
      assert.equal((await request(site.origin, 'GET', '/admin/orders', { cookie })).status, 200);
      const res = await request(site.origin, 'GET', '/internal-access', { cookie });
      assert.equal(res.status, 307);
      assert.equal(new URL(res.headers.get('location'), site.origin).pathname, '/admin');
    });

    test('上傳：不是圖片、會夾帶程式的圖檔、太大的，都不收', async () => {
      const upload = (bytes, name, type) => {
        const f = new FormData();
        f.append('file', new Blob([bytes], { type }), name);
        return request(site.origin, 'POST', '/api/upload', { cookie, body: f });
      };
      assert.equal((await upload('<html><script>1</script>', 'a.png', 'image/png')).status, 415);
      assert.equal((await upload('<svg xmlns="http://www.w3.org/2000/svg"/>', 'a.svg', 'image/svg+xml')).status, 415);
      const big = Buffer.alloc(4 * 1024 * 1024 + 1);
      big.set([0xff, 0xd8, 0xff]);
      assert.equal((await upload(big, 'a.jpg', 'image/jpeg')).status, 413);
    });

    test('登出會把記號清掉', async () => {
      const res = await request(site.origin, 'POST', '/api/admin/logout', { cookie });
      assert.equal(res.status, 200);
      const cleared = res.headers.getSetCookie().find((c) => c.startsWith(`${session.ADMIN_COOKIE}=`));
      assert.match(cleared, /Max-Age=0|Expires=Thu, 01 Jan 1970/i);
    });
  });

  test('測試用的頁面和介面都不在了', async () => {
    for (const [method, path] of [['GET', '/dev'], ['POST', '/api/dev/update-price'], ['POST', '/api/dev/create-demo-order']]) {
      const res = await request(site.origin, method, path, method === 'POST' ? { json: {} } : {});
      assert.equal(res.status, 404, path);
    }
  });

  // 這一個放最後：做完以後這個來源要等 15 分鐘
  test('連續錯 5 次要等；換來源標頭沒有用，密碼對也要等', async () => {
    for (let i = 1; i <= 5; i++) {
      const { res } = await login(site.origin, `wrong-password-${i}-xxxxxxxx`);
      assert.equal(res.status, 401, `第 ${i} 次`);
    }
    for (const headers of [{}, { 'X-Forwarded-For': '203.0.113.9' }, { 'X-Real-IP': '203.0.113.9' }, { 'X-Vercel-Forwarded-For': '203.0.113.9' }]) {
      const res = await request(site.origin, 'POST', '/api/admin/login', { json: { password: TEST_PASSWORD }, headers });
      assert.equal(res.status, 429);
      assert.ok(Number(res.headers.get('retry-after')) > 0);
      assert.equal(res.headers.getSetCookie().length, 0);
    }
  });
});

for (const [name, password] of [['沒有設定密碼', undefined], ['密碼少於 16 個字', 'too-short-15-ch'], ['密碼是空白', ' '.repeat(20)]]) {
  describe(`${name}的網站：後台關著`, () => {
    let site;
    before(async () => {
      await resetData(db);
      site = await startServer(password === undefined ? {} : { ADMIN_PASSWORD: password });
    });
    after(async () => { await site?.stop(); });

    test('不能登入', async () => {
      for (const attempt of [password ?? '', '', 'undefined', TEST_PASSWORD]) {
        const { res, cookies } = await login(site.origin, attempt);
        assert.equal(res.status, 503);
        assert.equal(cookies.length, 0);
      }
    });

    test('登入頁說「後台密碼還沒設定」', async () => {
      const html = await (await request(site.origin, 'GET', '/internal-access')).text();
      assert.match(html, /後台密碼還沒設定/);
    });

    test('每一支後台介面都拒絕，連拿著這組密碼簽的記號也一樣', async () => {
      const beforeHash = await fingerprint(db);
      const cookies = [undefined, 'internal_access=true'];
      if (session) cookies.push(...[password ?? '', ''].map((p) => `${session.ADMIN_COOKIE}=${session.createSessionToken(p)}`));
      for (const entry of ADMIN) {
        for (const cookie of cookies) {
          const res = await send(site.origin, entry, cookie);
          assert.equal(res.status, 401, label(entry));
        }
      }
      assert.equal(await fingerprint(db), beforeHash);
    });
  });
}
