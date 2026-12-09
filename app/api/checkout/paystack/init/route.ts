// POST /api/checkout/paystack/init { productId, code?, customerName, customerEmail } — prices the order on the
// server and records it as PENDING before the Paystack popup opens. Returns what the popup must charge.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp, localCharge, quote, rateLimited, readBuyer } from '@/lib/checkoutPrice';
import { newPaystackReference, paystackCurrency } from '@/lib/paystack';

export async function POST(req: NextRequest) {
  if (!process.env.PAYSTACK_SECRET_KEY) return NextResponse.json({ error: 'Paystack is not configured' }, { status: 503 });
  if (rateLimited(`paystack:${clientIp(req)}`, 10, 10 * 60_000)) return NextResponse.json({ error: 'Too many attempts, try again in a few minutes' }, { status: 429 });
  const body = await req.json().catch(() => null);
  const buyer = readBuyer(body);
  if (!buyer) return NextResponse.json({ error: 'A name and a valid email are required' }, { status: 400 });

  const q = await quote(body?.productId, body?.code);
  if (!q) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  if (q.amount <= 0) return NextResponse.json({ error: 'This order is free, no payment needed' }, { status: 400 });

  const currency = paystackCurrency();
  // Whole units: Paystack takes subunits (amount * 100), and local prices read better rounded up.
  const amount = Math.ceil(localCharge(q, currency));
  const reference = newPaystackReference();

  await prisma.order.create({
    data: {
      id: reference,
      customerName: buyer.name,
      customerEmail: buyer.email,
      productId: q.product.id,
      productTitle: q.product.title,
      amount, // recorded in the currency actually charged
      currency,
      paymentRef: reference,
      paymentProvider: 'paystack',
      status: 'PENDING',
    },
  });

  return NextResponse.json({ reference, amount, currency });
}
