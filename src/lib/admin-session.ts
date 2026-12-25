/**
 * 後台登入記號：怎麼簽、怎麼驗。
 *
 * - 密碼只有一個來源：環境變數 ADMIN_PASSWORD（至少 16 個字）。沒設好＝後台關著。
 * - 簽章的鑰匙從密碼推導，所以換密碼等於所有人登出，不需要第二個設定。
 * - 這個檔不依賴 Next，測試可以直接載入。只能在伺服器端使用。
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const ADMIN_COOKIE = 'endaw_admin';
/** 只給畫面用：告訴瀏覽器要不要顯示後台入口。伺服器從來不看它，不代表任何權限。 */
export const ADMIN_HINT_COOKIE = 'endaw_admin_hint';
export const SESSION_SECONDS = 12 * 60 * 60;
export const MIN_PASSWORD_LENGTH = 16;

/** 讀後台密碼；沒設定或太短一律回 null（後台關著） */
export function readAdminPassword(): string | null {
  const password = (process.env.ADMIN_PASSWORD ?? '').trim();
  return [...password].length >= MIN_PASSWORD_LENGTH ? password : null;
}

const VERSION = 'v1';
let cachedKey: { password: string; key: Buffer } | null = null;

function signingKey(password: string): Buffer {
  if (cachedKey?.password !== password) {
    // scrypt 刻意慢：就算有人拿到一個記號，也很難倒推密碼
    cachedKey = { password, key: scryptSync(password, 'endaw-admin-session-v1', 32) };
  }
  return cachedKey.key;
}

function sign(payload: string, password: string): Buffer {
  return createHmac('sha256', signingKey(password)).update(payload).digest();
}

export function createSessionToken(password: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + SESSION_SECONDS;
  const payload = `${VERSION}.${expires}.${randomBytes(16).toString('hex')}`;
  return `${payload}.${sign(payload, password).toString('hex')}`;
}

export function verifySessionToken(
  token: string | undefined,
  password: string | null,
  now = Date.now()
): boolean {
  if (!token || !password) return false;
  const match = /^(v1\.(\d{1,12})\.[0-9a-f]{32})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return false;
  const [, payload, expires, signature] = match;
  if (!timingSafeEqual(Buffer.from(signature, 'hex'), sign(payload, password))) return false;
  const remaining = Number(expires) - Math.floor(now / 1000);
  return remaining > 0 && remaining <= SESSION_SECONDS;
}

/** 固定時間比對：先各自變成同樣長度再比，長度和內容都不會從時間洩漏 */
export function passwordMatches(input: string, password: string): boolean {
  const key = randomBytes(32);
  const digest = (value: string) => createHmac('sha256', key).update(value).digest();
  return timingSafeEqual(digest(input.trim()), digest(password));
}

/**
 * 改資料的請求是不是從自己的網站送出來的。
 * 瀏覽器送 POST／PUT／PATCH／DELETE 一定會帶 Origin，沒帶就不收。
 */
export function isSameOrigin(headers: Headers): boolean {
  const origin = headers.get('origin');
  const host = headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host.toLowerCase();
  } catch {
    return false;
  }
}

/** 登入後要去哪：只准站內的後台頁，其他一律回後台首頁 */
export function safeAdminPath(from: unknown): string {
  if (typeof from !== 'string') return '/admin';
  try {
    const url = new URL(from, 'https://internal.invalid');
    const isAdmin = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
    if (url.origin === 'https://internal.invalid' && isAdmin) return url.pathname + url.search;
  } catch {
    // 看不懂的網址就回後台首頁
  }
  return '/admin';
}
