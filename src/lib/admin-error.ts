import 'server-only';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

/** 擋下來的原因要直接給後台的人看 */
export class AdminConflict extends Error {}

/** 後台存檔失敗時的回應：說得出原因的用白話說 */
export function adminError(error: unknown): NextResponse {
    const reply = (message: string, status: number) =>
        NextResponse.json({ success: false, error: message }, { status });

    if (error instanceof AdminConflict) return reply(error.message, 409);
    if (error instanceof ZodError) return reply(error.issues[0].message, 400);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') return reply('網址用的英文名稱已經有人用了，請換一個', 409);
        if (error.code === 'P2003') return reply('已經有訂單或學員用到，不能刪除', 409);
        if (error.code === 'P2025') return reply('找不到這筆資料，可能已經被刪掉了，請重新整理', 404);
    }
    console.error('[Admin]', error instanceof Error ? error.message : error);
    return reply('存檔沒有成功，請稍後再試', 500);
}
