import 'server-only';
import { NextResponse } from 'next/server';
import { checkoutLimits, clientIp } from '@/lib/ratelimit';

/** 報名、付款：同一個網路短時間送太多次時回 429，不然回 null */
export async function refuseIfTooMany(request: Request, kind: keyof typeof checkoutLimits): Promise<NextResponse | null> {
  const { allowed, retryAfterSeconds } = await checkoutLimits[kind].take(clientIp(request.headers));
  if (allowed) return null;

  const minutes = Math.ceil(retryAfterSeconds / 60);
  return NextResponse.json(
    {
      success: false,
      error: `你用的這個網路，剛剛送出的次數太多了。請等 ${minutes} 分鐘，再按一次「前往付款」。這一頁填好的資料都還在，先不要關掉。`,
    },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
  );
}
