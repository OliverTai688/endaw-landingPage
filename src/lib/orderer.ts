import 'server-only';
import prisma from '@/lib/prisma';

const NAME_KEY = '這次填的訂購人姓名';
const PHONE_KEY = '這次填的訂購人電話';

/**
 * 用 email 找客人，沒有就建一筆。
 *
 * 填表單的人不一定是那個 email 的主人，所以**不改**已經存在的客人資料
 * （改了會連他以前的訂單一起變）。這次填的跟原本不一樣時，記在這張訂單自己身上，
 * 後台訂單頁的「課程額外資訊」看得到。
 */
export async function findOrCreateOrderer(input: { name: string; email: string; phone: string }) {
    await prisma.customer.createMany({
        data: [{ name: input.name, email: input.email, phone: input.phone }],
        skipDuplicates: true,
    });
    const customer = await prisma.customer.findUniqueOrThrow({ where: { email: input.email } });

    const differences: Record<string, string> = {};
    if (customer.name !== input.name) differences[NAME_KEY] = input.name;
    if (customer.phone !== input.phone) differences[PHONE_KEY] = input.phone;
    return { customerId: customer.id, differences };
}

/** 對外（付款頁、確認信）稱呼訂購人時，用這張訂單自己填的姓名 */
export function ordererName(order: { fieldValues: unknown; customer: { name: string } }): string {
    const values = order.fieldValues as Record<string, unknown> | null;
    const written = values?.[NAME_KEY];
    return typeof written === 'string' && written ? written : order.customer.name;
}
