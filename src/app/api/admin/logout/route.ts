/** POST /api/admin/logout — 把這台瀏覽器的登入記號清掉 */
import { NextResponse } from 'next/server';
import { ADMIN_COOKIE, ADMIN_HINT_COOKIE, isSameOrigin } from '@/lib/admin-session';

export async function POST(request: Request) {
    if (!isSameOrigin(request.headers)) {
        return NextResponse.json({ error: '來源不是這個網站' }, { status: 403 });
    }
    const response = NextResponse.json({ success: true });
    const cleared = { path: '/', maxAge: 0, secure: process.env.NODE_ENV === 'production' };
    response.cookies.set(ADMIN_COOKIE, '', { ...cleared, httpOnly: true });
    response.cookies.set(ADMIN_HINT_COOKIE, '', cleared);
    return response;
}
