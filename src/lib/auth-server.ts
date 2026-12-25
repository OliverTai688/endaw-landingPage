import 'server-only';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
    ADMIN_COOKIE,
    isSameOrigin,
    readAdminPassword,
    verifySessionToken,
} from '@/lib/admin-session';

/** 現在這個人有沒有登入後台 */
export async function isAdmin(): Promise<boolean> {
    const cookieStore = await cookies();
    return verifySessionToken(cookieStore.get(ADMIN_COOKIE)?.value, readAdminPassword());
}

/**
 * 每一支後台介面的第一行都要叫這個：
 *
 *     const denied = await requireAdmin(req);
 *     if (denied) return denied;
 *
 * 沒登入回 401；改資料的動作如果不是從自己的網站送來，回 403。
 */
export async function requireAdmin(request: Request): Promise<NextResponse | null> {
    if (!(await isAdmin())) {
        return NextResponse.json({ success: false, error: '請先登入後台' }, { status: 401 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD' && !isSameOrigin(request.headers)) {
        return NextResponse.json({ success: false, error: '來源不是這個網站' }, { status: 403 });
    }
    return null;
}
