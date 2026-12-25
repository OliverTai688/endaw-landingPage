/**
 * POST /api/payments/ecpay/query
 *
 * Queries payment status for a given MerchantTradeNo.
 *
 * 交易編號猜得到，所以只回「這筆付了沒」，不回金額、訂單編號或任何跟人有關的資料。
 * 完整的付款紀錄在後台訂單頁。
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';

const QuerySchema = z.object({
  merchantTradeNo: z.string().min(1, 'merchantTradeNo is required').max(20),
});

export async function POST(request: NextRequest) {
  try {
    const { merchantTradeNo } = QuerySchema.parse(await request.json());

    const payment = await prisma.payment.findUnique({
      where: { merchantTradeNo },
      select: { merchantTradeNo: true, paymentStatus: true },
    });

    if (!payment) {
      return NextResponse.json(
        { success: false, error: 'Payment not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: payment });
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: error.issues[0].message },
        { status: 400 }
      );
    }
    console.error('[ECPay Query] Error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: '查詢失敗，請稍後再試' }, { status: 500 });
  }
}
