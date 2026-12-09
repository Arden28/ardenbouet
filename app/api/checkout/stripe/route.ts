// POST /api/checkout/stripe { productId, code?, customerName, customerEmail } — creates the PaymentIntent the
// card form confirms on-page. The price comes from the server (product + optional promo code), never the body.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getStripe } from '@/lib/stripe';
import { clientIp, quote, rateLimited, readBuyer } from '@/lib/checkoutPrice';
import { toMinorUnits } from '@/lib/currency';

export async function POST(req: NextRequest) {
  if (rateLimited(`stripe:${clientIp(req)}`, 10, 10 * 60_000)) return NextResponse.json({ error: 'Too many attempts, try again in a few minutes' }, { status: 429 });
  const body = await req.json().catch(() => null);
  const buyer = readBuyer(body);
  if (!buyer) return NextResponse.json({ error: 'A name and a valid email are required' }, { status: 400 });

  const q = await quote(body?.productId, body?.code);
  if (!q) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  if (q.amount <= 0) return NextResponse.json({ error: 'This order is free, no payment needed' }, { status: 400 });
  const { product } = q;

  try {
    const intent = await getStripe().paymentIntents.create({
      amount: toMinorUnits(q.amount, q.currency),
      currency: q.currency.toLowerCase(),
      description: product.title,
      metadata: { productId: product.id, customerName: buyer.name, customerEmail: buyer.email, ...(q.discount ? { promo: q.discount.code } : {}) },
      receipt_email: buyer.email,
    });

    await prisma.order.create({
      data: {
        customerName: buyer.name,
        customerEmail: buyer.email,
        productId: product.id,
        productTitle: product.title,
        amount: q.amount,
        currency: q.currency,
        stripeId: intent.id,
        paymentProvider: 'stripe',
        status: 'PENDING',
      },
    });

    return NextResponse.json({ clientSecret: intent.client_secret });
  } catch (err) {
    console.error('[checkout/stripe] could not start payment', err);
    const message = err instanceof Error && 'type' in err && String((err as { type?: string }).type).startsWith('Stripe') ? err.message : 'Card payment is unavailable right now';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
