/**
 * 測試共用的工具。
 *
 * 只對本機的拋棄式資料庫：TEST_DATABASE_URL 一定要是 127.0.0.1／localhost，
 * 而且資料庫名稱要以 endaw_ 開頭，因為每次都會把裡面清空再放虛構資料。
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PORT = Number(process.env.TEST_PORT || 4410);

const DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://postgres@127.0.0.1:5432/endaw_test';

{
  const url = new URL(DATABASE_URL);
  const isLocal = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!isLocal || !url.pathname.startsWith('/endaw_')) {
    throw new Error('測試會清空資料庫，只准用本機、名稱以 endaw_ 開頭的資料庫');
  }
}

/** 每次隨機產生，不寫死在程式庫裡 */
export const TEST_PASSWORD = `test-${randomBytes(16).toString('hex')}`;

/** 綠界公開文件上的測試特店 */
export const ECPAY = {
  MerchantID: '2000132',
  HashKey: '5294y06JbISpM5x9',
  HashIV: 'v77hoKGq4kWxNNIS',
};

export async function startServer(env = {}, port = PORT) {
  const origin = `http://localhost:${port}`;
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/next/dist/bin/next'), 'start', '-p', String(port)],
    {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        DATABASE_URL,
        APP_URL: origin,
        ECPAY_MERCHANT_ID: ECPAY.MerchantID,
        ECPAY_HASH_KEY: ECPAY.HashKey,
        ECPAY_HASH_IV: ECPAY.HashIV,
        ECPAY_IS_SANDBOX: 'true',
        // 刻意不設 Upstash、寄信、Supabase：沒有設定時程式也要能正常跑
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));

  const deadline = Date.now() + 40_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`網站沒有開起來：\n${log}`);
    try {
      await fetch(`${origin}/home`, { method: 'HEAD' });
      break;
    } catch {
      if (Date.now() > deadline) {
        child.kill();
        throw new Error(`網站等太久沒有開起來：\n${log}`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return {
    origin,
    pid: child.pid,
    log: () => log,
    stop: () =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill('SIGCONT');
        child.kill();
      }),
  };
}

/** 寄信設好的網站：信都到假信箱，伺服器時區跟線上一樣是 UTC */
export const withMailbox = (mailbox, env = {}) => ({
  NODE_OPTIONS: `--import=${new URL('./serverless.mjs', import.meta.url)}`,
  TEST_MAILBOX_PORT: String(mailbox.port),
  GMAIL_USER: 'shop@example.test',
  GMAIL_APP_PASSWORD: 'not-a-real-password',
  TZ: 'UTC',
  ...env,
});

/** 送一個請求。預設帶上「自己的網站」當來源，跟瀏覽器一樣。 */
export function request(origin, method, pathname, { cookie, json, body, headers = {} } = {}) {
  return fetch(origin + pathname, {
    method,
    redirect: 'manual',
    headers: {
      ...(method === 'GET' ? {} : { Origin: origin }),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : body,
  });
}

/** 用密碼登入，回傳可以直接放進 Cookie 標頭的字串 */
export async function login(origin, password = TEST_PASSWORD) {
  const res = await request(origin, 'POST', '/api/admin/login', { json: { password } });
  const cookies = res.headers.getSetCookie();
  return { res, cookies, cookie: cookies.map((c) => c.split(';')[0]).join('; ') };
}

export async function openDb() {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  return client;
}

/** 清空，再放一套固定的虛構資料 */
export async function resetData(db) {
  const { rows } = await db.query(
    `select quote_ident(tablename) t from pg_tables where schemaname='public' and tablename not like '\\_%'`
  );
  if (!rows.length) throw new Error('資料庫還沒有表，先跑 prisma db push');
  await db.query(`truncate ${rows.map((r) => r.t).join(', ')} cascade`);

  const now = new Date();
  const ins = (table, row) => {
    const keys = Object.keys(row);
    return db.query(
      `insert into "${table}" (${keys.map((k) => `"${k}"`).join(',')}) values (${keys
        .map((_, i) => `$${i + 1}`)
        .join(',')})`,
      Object.values(row)
    );
  };

  const workshopMeta = JSON.stringify({
    instructor: { name: '測試講師', bio: '虛構的講師介紹', avatar: '/logo/endaw.png' },
    schedule: { date: '2027-03-06T06:00:00.000Z', location: '測試教室', duration: '3 小時' },
    capacity: { total: 12, remaining: 8 },
    registrationDeadline: '2027-03-01T00:00:00.000Z',
    galleryImages: [],
    policies: {
      attendanceRules: '<h3>上課須知</h3><ul><li>提早十分鐘到</li></ul>',
      refundPolicy: '<ul><li><strong>七天前</strong>：全額退費</li></ul>',
    },
  });
  for (const [id, status, price] of [
    ['ws-open', 'PUBLISHED', 1200],
    ['ws-draft', 'DRAFT', 9900],
    ['ws-delete', 'DRAFT', 100],
    ['ws-delete-2', 'DRAFT', 100],
  ]) {
    await ins('Content', {
      id, title: `測試工作坊 ${id}`, description: '<p>一起<strong>動手做</strong></p>',
      coverImage: '/logo/endaw.png', price, type: 'WORKSHOP', status, tags: ['測試'],
      metadata: workshopMeta, updatedAt: now,
    });
    await ins('Workshop', { id: `w-${id}`, contentId: id, location: '測試教室', duration: '3 小時', totalCap: 12, remCap: 8 });
  }
  await ins('RegistrationField', { id: 'field-1', contentId: 'ws-draft', label: '飲食習慣', updatedAt: now });

  for (const id of ['inst-1', 'inst-2']) {
    await ins('MusicInstrument', {
      id, name: `測試樂器 ${id}`, nameEn: id, coverImage: '/logo/endaw.png',
      description: '<h2>課程</h2><p>內容</p>', rentalAvailable: true, rentalPrice: 500,
      status: 'PUBLISHED', updatedAt: now,
    });
    await ins('MusicLevel', { id: `lv-${id}`, instrumentId: id, name: '入門' });
    for (const [suffix, status, price] of [['open', 'PUBLISHED', 3000], ['draft', 'DRAFT', 7777]]) {
      await ins('MusicPackage', {
        id: `pkg-${suffix}-${id}`, levelId: `lv-${id}`, name: `${suffix} 方案`, lessonCount: 4,
        validDuration: 3, refundPolicy: '', price, status, includedEquipment: [], highlights: [],
        registrationStartDates: [], updatedAt: now,
      });
    }
  }

  await ins('Product', { id: 'prod-1', slug: 'prod-1', name: '測試商品', description: '', price: 800, currency: 'TWD', status: 'DRAFT', updatedAt: now });
  await ins('ProductInventory', { id: 'inv-1', productId: 'prod-1', currentStock: 10, updatedAt: now });
  await ins('Product', { id: 'prod-2', slug: 'prod-2', name: '測試商品二', description: '', price: 800, currency: 'TWD', status: 'DRAFT', updatedAt: now });

  await ins('Customer', { id: 'cus-1', name: '測試客人甲', email: 'guest-a@example.test', phone: '0900000001', updatedAt: now });
  for (const id of ['ord-1', 'ord-2', 'ord-3']) {
    await ins('Order', {
      id, orderNumber: `T-${id}`, orderType: 'MUSIC', customerId: 'cus-1', musicPackageId: 'pkg-open-inst-1',
      subtotal: 3000, totalAmount: 3000, updatedAt: now,
    });
  }
  await ins('Payment', { id: 'pay-1', orderId: 'ord-1', merchantTradeNo: 'ENDAWTEST0000000001', totalAmount: 3000, updatedAt: now });
  await ins('MusicEnrollment', {
    id: 'enr-1', orderId: 'ord-1', customerId: 'cus-1', packageId: 'pkg-open-inst-1',
    startDate: now, expiryDate: now, updatedAt: now,
  });
  await ins('MonthlyAnnouncement', { id: 'ann-1', month: '2027-01', instrumentIds: [], schedule: '[]', announcements: ['測試公告'], updatedAt: now });
  await ins('EmailLog', { id: 'log-1', toEmail: 'guest-a@example.test', subject: '測試', status: 'SENT' });
}

/** 整個資料庫的指紋，用來確認「被拒絕的請求真的什麼都沒改」 */
export async function fingerprint(db) {
  const { rows } = await db.query(
    `select quote_ident(tablename) t from pg_tables where schemaname='public' and tablename not like '\\_%' order by 1`
  );
  const hash = createHash('sha256');
  for (const { t } of rows) {
    const r = await db.query(`select coalesce(string_agg(x::text, '|' order by x::text), '') s from ${t} x`);
    hash.update(t + r.rows[0].s);
  }
  return hash.digest('hex');
}

/** 照綠界文件算檢查碼（SHA256） */
export function checkMacValue(params) {
  const raw = Object.keys(params)
    .filter((k) => k !== 'CheckMacValue')
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  const encoded = encodeURIComponent(`HashKey=${ECPAY.HashKey}&${raw}&HashIV=${ECPAY.HashIV}`)
    .toLowerCase()
    .replace(/%20/g, '+')
    .replace(/'/g, '%27')
    .replace(/~/g, '%7e');
  return createHash('sha256').update(encoded).digest('hex').toUpperCase();
}

/** 綠界付款通知（自己算檢查碼，不連綠界） */
export function notify(origin, fields, headers = {}) {
  const params = {
    MerchantID: ECPAY.MerchantID, RtnCode: '1', RtnMsg: '交易成功', TradeNo: '2701010000000001',
    PaymentDate: '2027/01/01 12:00:00', PaymentType: 'Credit_CreditCard', SimulatePaid: '0', ...fields,
  };
  params.CheckMacValue ??= checkMacValue(params);
  return request(origin, 'POST', '/api/payments/ecpay/callback', {
    body: new URLSearchParams(params), headers: { Origin: 'https://payment.ecpay.example', ...headers },
  }).then((r) => r.text());
}

/** 小小的合法 PNG（1×1） */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
