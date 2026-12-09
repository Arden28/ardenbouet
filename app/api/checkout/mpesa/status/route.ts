// GET /api/checkout/mpesa/status?requestId= — polled by the checkout while the buyer approves the STK push.
// Normally the Daraja callback settles the order; if it hasn't after a few seconds (callback lost or delayed),
// this asks Safaricom directly, at most every 10 s per request.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { stkPaid } from '@/lib/mpesa';

export const dynamic = 'force-dynamic';

const lastQuery = new Map<string, number>();

export async function GET(req: NextRequest) {
  const requestId = req.nextUrl.searchParams.get('requestId')?.slice(0, 100);
  if (!requestId) return NextResponse.json({ error: 'Missing requestId' }, { status: 400 });

  const order = await prisma.order.findFirst({
    where: { paymentRef: requestId, paymentProvider: 'mpesa' },
    select: { id: true, status: true, createdAt: true },
  });
  if (!order) return NextResponse.json({});
  if (order.status === 'PAID') return NextResponse.json({ confirmed: true });
  if (order.status !== 'PENDING') return NextResponse.json({ failed: true });

  const now = Date.now();
  if (now - order.createdAt.getTime() > 15_000 && now - (lastQuery.get(requestId) ?? 0) > 10_000) {
    lastQuery.set(requestId, now);
    if (lastQuery.size > 5000) lastQuery.clear();
    try {
      const paid = await stkPaid(requestId);
      if (paid === true) {
        await prisma.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'PAID' } });
        return NextResponse.json({ confirmed: true });
      }
      if (paid === false) {
        await prisma.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
        return NextResponse.json({ failed: true });
      }
    } catch (err) {
      console.error('[mpesa/status] STK query failed', err);
    }
  }
  return NextResponse.json({});
}
