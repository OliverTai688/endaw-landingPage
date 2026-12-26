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

// ── 固定時間內最多幾次 ──────────────────────────────────────────

const MEMORY_MAX_KEYS = 5000;

export interface Allowance {
    allowed: boolean;
    retryAfterSeconds: number;
}

/**
 * 同一來源在一段時間內最多幾次。
 * 記憶體那一份永遠都算，Upstash 沒設定或剛好連不上時就靠它。
 */
function createLimit(name: string, limit: number, minutes: number) {
    const hits = new Map<string, { count: number; reset: number }>();
    const remote = redis
        ? new Ratelimit({ redis, limiter: Ratelimit.fixedWindow(limit, `${minutes} m`), prefix: `ratelimit:${name}` })
        : null;
    const unavailable = (error: unknown) =>
        console.error(`Rate limit ${name} unavailable:`, error instanceof Error ? error.message : error);

    function takeFromMemory(key: string, now: number) {
        const current = hits.get(key);
        if (current && current.reset > now) {
            current.count += 1;
            return { allowed: current.count <= limit, reset: current.reset };
        }
        if (hits.size >= MEMORY_MAX_KEYS) {
            for (const [other, value] of hits) if (value.reset <= now) hits.delete(other);
            if (hits.size >= MEMORY_MAX_KEYS) hits.delete(hits.keys().next().value!);
        }
        const reset = now + minutes * 60 * 1000;
        hits.set(key, { count: 1, reset });
        return { allowed: true, reset };
    }

    return {
        async take(key: string): Promise<Allowance> {
            const now = Date.now();
            let { allowed, reset } = takeFromMemory(key, now);
            if (allowed && remote) {
                try {
                    const answer = await remote.limit(key);
                    if (!answer.success) ({ allowed, reset } = { allowed: false, reset: answer.reset });
                } catch (error) {
                    unavailable(error);
                }
            }
            return { allowed, retryAfterSeconds: Math.max(1, Math.ceil((reset - now) / 1000)) };
        },
        async clear(key: string): Promise<void> {
            hits.delete(key);
            try {
                await remote?.resetUsedTokens(key);
            } catch (error) {
                unavailable(error);
            }
        },
    };
}

const loginLimit = createLimit("admin-login", 5, 15);

/** 後台登入：先記一次再比對密碼，這樣同時送很多次也鑽不過去。 */
export const takeLoginAttempt = (ip: string) => loginLimit.take(ip);
/** 登入成功後，之前打錯的次數不算 */
export const clearLoginAttempts = (ip: string) => loginLimit.clear(ip);

/** 整間學校、公司會共用一個來源，一個班同時報名也要過得去，所以數字放很寬 */
export const checkoutLimits = {
    order: createLimit("order", 120, 10),
    payment: createLimit("payment", 240, 10),
};
