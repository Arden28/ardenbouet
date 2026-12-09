// POST /api/checkout/paypal/create { productId, code?, customerName, customerEmail } — creates the PayPal order
// the buttons approve. The price comes from the server; PayPal can't settle KES, NGN or XAF, so those products
// are charged in USD there (the checkout shows the same conversion, see paypalCurrency()).
import { NextRequest, NextResponse } from 'next/server';
import { clientIp, localCharge, quote, rateLimited, readBuyer } from '@/lib/checkoutPrice';
import { paypalCurrency } from '@/lib/currency';
import { getPayPalToken } from '@/lib/paypal';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  if (rateLimited(`paypal:${clientIp(req)}`, 10, 10 * 60_000)) return NextResponse.json({ error: 'Too many attempts, try again in a few minutes' }, { status: 429 });
  const body = await req.json().catch(() => null);
  const buyer = readBuyer(body);
  if (!buyer) return NextResponse.json({ error: 'A name and a valid email are required' }, { status: 400 });

  const q = await quote(body?.productId, body?.code);
  if (!q) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  if (q.amount <= 0) return NextResponse.json({ error: 'This order is free, no payment needed' }, { status: 400 });

  const curr = paypalCurrency(q.currency);
  const value = (Math.ceil(localCharge(q, curr) * 100) / 100).toFixed(2);
  const title = q.product.title;

  try {
    const token = await getPayPalToken();
    const orderRes = await fetch(`${process.env.PAYPAL_BASE || 'https://api-m.sandbox.paypal.com'}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'PayPal-Request-Id': `arden-${q.product.id}-${Date.now()}`.slice(0, 100),
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [{
          amount: { currency_code: curr, value },
          description: title.slice(0, 127),
          custom_id: q.product.id.slice(0, 127),
        }],
      }),
      cache: 'no-store',
    });

    const orderJson = await orderRes.json().catch(() => ({}));
    if (!orderJson.id) {
      console.error('[checkout/paypal] order creation failed', orderJson?.name, orderJson?.message);
      return NextResponse.json({ error: 'PayPal order creation failed' }, { status: 502 });
    }

    await prisma.order.create({
      data: {
        id: orderJson.id,
        customerName: buyer.name,
        customerEmail: buyer.email,
        productId: q.product.id,
        productTitle: title,
        amount: Number(value), // recorded in the currency actually charged
        currency: curr,
        paymentRef: orderJson.id,
        paymentProvider: 'paypal',
        status: 'PENDING',
      },
    });

    return NextResponse.json({ id: orderJson.id });
  } catch (err) {
    console.error('[checkout/paypal] could not start payment', err);
    return NextResponse.json({ error: 'PayPal is unavailable right now' }, { status: 502 });
  }
}
