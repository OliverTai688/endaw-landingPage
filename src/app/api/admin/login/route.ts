/**
 * POST /api/admin/login   { password }
 *
 * 密碼只在這裡比對。成功就發一個有簽章、12 小時過期的登入記號（瀏覽器程式讀不到）。
 */
import { NextResponse } from 'next/server';
import {
    ADMIN_COOKIE,
    ADMIN_HINT_COOKIE,
    SESSION_SECONDS,
    createSessionToken,
    isSameOrigin,
    passwordMatches,
    readAdminPassword,
} from '@/lib/admin-session';
import { clearLoginAttempts, clientIp, takeLoginAttempt } from '@/lib/ratelimit';

export async function POST(request: Request) {
    if (!isSameOrigin(request.headers)) {
        return NextResponse.json({ error: '來源不是這個網站' }, { status: 403 });
    }

    const password = readAdminPassword();
    if (!password) {
        return NextResponse.json({ error: '後台密碼還沒設定' }, { status: 503 });
    }

    const ip = clientIp(request.headers);
    const { allowed, retryAfterSeconds } = await takeLoginAttempt(ip);
    if (!allowed) {
        const minutes = Math.ceil(retryAfterSeconds / 60);
        return NextResponse.json(
            { error: `錯太多次了，請等 ${minutes} 分鐘再試` },
            { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
        );
    }

    const body = await request.json().catch(() => null);
    const input = body?.password;
    if (typeof input !== 'string' || input.length > 1000 || !passwordMatches(input, password)) {
        return NextResponse.json({ error: '密碼不對，再試一次' }, { status: 401 });
    }

    await clearLoginAttempts(ip);

    const response = NextResponse.json({ success: true });
    const cookie = {
        path: '/',
        maxAge: SESSION_SECONDS,
        sameSite: 'lax' as const,
        secure: process.env.NODE_ENV === 'production',
    };
    response.cookies.set(ADMIN_COOKIE, createSessionToken(password), { ...cookie, httpOnly: true });
    response.cookies.set(ADMIN_HINT_COOKIE, '1', cookie);
    return response;
}
