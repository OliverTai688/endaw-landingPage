import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

const url = process.env.UPSTASH_REDIS_KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;

/** 沒有設定 Upstash 時是 null，呼叫的人要能自己頂著 */
export const redis = url && token ? new Redis({ url, token, retry: { retries: 1, backoff: () => 200 } }) : null;

export const contactRateLimit = redis
    ? new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(5, "10 m"), // 5 requests per 10 minutes
        analytics: true,
        prefix: "ratelimit:contact",
    })
    : null;

// Upstash 沒設定或連不上時，聯絡表單改記在這台機器的記憶體裡：客人的信要寄得出去
const contactHits = new Map<string, number[]>();
let contactToday = { day: "", count: 0 };

/** 同一來源 10 分鐘 5 次 */
export function takeContactFromMemory(ip: string): boolean {
    const now = Date.now();
    const recent = (contactHits.get(ip) ?? []).filter((at) => now - at < 10 * 60 * 1000);
    if (contactHits.size >= MEMORY_MAX_KEYS) contactHits.clear();
    contactHits.set(ip, [...recent, now].slice(-6));
    return recent.length < 5;
}

/** 全站一天最多寄 100 封 */
export async function takeContactQuota(limit = 100): Promise<boolean> {
    const day = new Date().toISOString().split("T")[0];
    if (redis) {
        try {
            const key = `quota:contact:${day}`;
            const count = await redis.incr(key);
            if (count === 1) await redis.expire(key, 60 * 60 * 24);
            return count <= limit;
        } catch (error) {
            console.error("Contact quota unavailable:", error instanceof Error ? error.message : error);
        }
    }
    if (contactToday.day !== day) contactToday = { day, count: 0 };
    return ++contactToday.count <= limit;
}

/**
 * 訪客的來源位址。
 * 只信 Vercel 自己填的標頭（外人送來的同名標頭會被 Vercel 蓋掉）；
 * 不在 Vercel 上時沒有人幫忙把關，所有人算同一個來源。
 */
export function clientIp(headers: Headers): string {
    if (!process.env.VERCEL && !process.env.BUILT_ON_VERCEL) return "local";
    return (
        headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() ||
        headers.get("x-real-ip")?.trim() ||
        "unknown"
    );
}

// ── 後台登入：同一來源 15 分鐘 5 次 ─────────────────────────────

const LOGIN_LIMIT = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MEMORY_MAX_KEYS = 5000;

const loginRateLimit = redis
    ? new Ratelimit({
        redis,
        limiter: Ratelimit.fixedWindow(LOGIN_LIMIT, "15 m"),
        prefix: "ratelimit:admin-login",
    })
    : null;

const attempts = new Map<string, { count: number; reset: number }>();

function takeFromMemory(ip: string, now: number) {
    const current = attempts.get(ip);
    if (current && current.reset > now) {
        current.count += 1;
        return { allowed: current.count <= LOGIN_LIMIT, reset: current.reset };
    }
    if (attempts.size >= MEMORY_MAX_KEYS) {
        for (const [key, value] of attempts) if (value.reset <= now) attempts.delete(key);
        if (attempts.size >= MEMORY_MAX_KEYS) attempts.delete(attempts.keys().next().value!);
    }
    const reset = now + LOGIN_WINDOW_MS;
    attempts.set(ip, { count: 1, reset });
    return { allowed: true, reset };
}

/**
 * 先記一次再比對密碼，這樣同時送很多次也鑽不過去。
 * 記憶體那一份永遠都算，Upstash 沒設定或剛好連不上時就靠它。
 */
export async function takeLoginAttempt(ip: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    const now = Date.now();
    const local = takeFromMemory(ip, now);
    let { allowed, reset } = local;
    if (allowed && loginRateLimit) {
        try {
            const remote = await loginRateLimit.limit(ip);
            if (!remote.success) ({ allowed, reset } = { allowed: false, reset: remote.reset });
        } catch (error) {
            console.error("Admin login rate limit unavailable:", error instanceof Error ? error.message : error);
        }
    }
    return { allowed, retryAfterSeconds: Math.max(1, Math.ceil((reset - now) / 1000)) };
}

/** 登入成功後，之前打錯的次數不算 */
export async function clearLoginAttempts(ip: string): Promise<void> {
    attempts.delete(ip);
    try {
        await loginRateLimit?.resetUsedTokens(ip);
    } catch (error) {
        console.error("Admin login rate limit unavailable:", error instanceof Error ? error.message : error);
    }
}
