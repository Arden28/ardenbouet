// POST /api/checkout/free { productId, code?, customerName, customerEmail } — claims a product whose server
// price is 0 (a free product, or a 100% promo code): no payment provider is involved. Fulfilment emails the
// buyer, so claims are rate limited and the same email gets its existing order back instead of a new one.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp, quote, rateLimited, readBuyer } from '@/lib/checkoutPrice';
import { fulfillOrder } from '@/lib/fulfillment';

export async function POST(req: NextRequest) {
  if (rateLimited(`free:${clientIp(req)}`, 5, 60 * 60_000)) return NextResponse.json({ error: 'Too many requests, try again later' }, { status: 429 });
  const body = await req.json().catch(() => null);
  const buyer = readBuyer(body);
  if (!buyer) return NextResponse.json({ error: 'A name and a valid email are required' }, { status: 400 });

  const q = await quote(body?.productId, body?.code);
  if (!q) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  if (q.amount > 0) return NextResponse.json({ error: 'This product is not free' }, { status: 402 });

  const existing = await prisma.order.findFirst({
    where: { productId: q.product.id, customerEmail: buyer.email, paymentProvider: 'free', status: 'PAID' },
    orderBy: { createdAt: 'desc' },
  });
  const order = existing ?? await prisma.order.create({
    data: {
      customerName: buyer.name,
      customerEmail: buyer.email,
      productId: q.product.id,
      productTitle: q.product.title,
      amount: 0,
      currency: q.currency,
      paymentProvider: 'free',
      status: 'PAID',
      notes: q.discount ? `Promo code ${q.discount.code}` : null,
    },
  });
  const paymentRef = `free_${order.id}`;
  if (!existing) await prisma.order.update({ where: { id: order.id }, data: { paymentRef } });

  try {
    const r = await fulfillOrder(paymentRef);
    return NextResponse.json({ ok: true, paymentRef, downloadToken: r.status === 'fulfilled' ? r.downloadToken : null });
  } catch (err) {
    console.error('[checkout/free] fulfillment failed', err);
    return NextResponse.json({ ok: true, paymentRef, downloadToken: null });
  }
}
