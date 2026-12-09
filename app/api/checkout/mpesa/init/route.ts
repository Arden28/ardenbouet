// POST /api/checkout/mpesa/init { phone, productId, code?, customerName, customerEmail } — sends an STK push
// for the server's price (in KES) and records the order as PENDING until Safaricom confirms it.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp, localCharge, quote, rateLimited, readBuyer } from '@/lib/checkoutPrice';
import { darajaBase, getDarajaToken, normalizeKenyanPhone, stkPassword, stkTimestamp } from '@/lib/mpesa';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const phone = normalizeKenyanPhone(body?.phone);
  if (!phone) return NextResponse.json({ error: 'Enter a Safaricom number like 0712 345 678' }, { status: 400 });
  const buyer = readBuyer(body);
  if (!buyer) return NextResponse.json({ error: 'A name and a valid email are required' }, { status: 400 });

  // STK pushes ring someone's phone: cap them per visitor and per number.
  if (rateLimited(`mpesa:ip:${clientIp(req)}`, 5, 10 * 60_000) || rateLimited(`mpesa:phone:${phone}`, 3, 10 * 60_000)) {
    return NextResponse.json({ error: 'Too many payment requests, try again in a few minutes' }, { status: 429 });
  }
  if (!process.env.MPESA_CALLBACK_URL) {
    console.error('[mpesa/init] MPESA_CALLBACK_URL is not set');
    return NextResponse.json({ error: 'M-Pesa is unavailable right now' }, { status: 503 });
  }

  // The price comes from the server (product + optional promo code), never from the request body.
  const q = await quote(body?.productId, body?.code);
  if (!q) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  if (q.amount <= 0) return NextResponse.json({ error: 'This order is free, no payment needed' }, { status: 400 });
  const { product } = q;
  const chargeKes = Math.ceil(localCharge(q, 'KES'));

  try {
    const timestamp = stkTimestamp();
    const stkRes = await fetch(`${darajaBase()}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getDarajaToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        BusinessShortCode: process.env.MPESA_SHORTCODE,
        Password: stkPassword(timestamp),
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: chargeKes,
        PartyA: phone,
        PartyB: process.env.MPESA_SHORTCODE,
        PhoneNumber: phone,
        CallBackURL: process.env.MPESA_CALLBACK_URL,
        AccountReference: product.slug.slice(0, 12), // Daraja caps this at 12 characters
        TransactionDesc: product.title.slice(0, 13),
      }),
      cache: 'no-store',
    });

    const stkJson = await stkRes.json().catch(() => ({}));
    if (stkJson.ResponseCode !== '0') {
      console.error('[mpesa/init] STK push refused', stkJson?.errorMessage ?? stkJson?.ResponseDescription);
      return NextResponse.json({ error: stkJson.ResponseDescription ?? stkJson.errorMessage ?? 'STK push failed' }, { status: 502 });
    }

    const checkoutRequestId: string = stkJson.CheckoutRequestID;
    await prisma.order.create({
      data: {
        customerName: buyer.name,
        customerEmail: buyer.email,
        productId: product.id,
        productTitle: product.title,
        amount: chargeKes, // recorded in the currency actually charged
        currency: 'KES',
        paymentRef: checkoutRequestId,
        paymentProvider: 'mpesa',
        status: 'PENDING',
      },
    });

    return NextResponse.json({ checkoutRequestId, amount: chargeKes });
  } catch (err) {
    console.error('[mpesa/init] could not start payment', err);
    return NextResponse.json({ error: 'M-Pesa is unavailable right now' }, { status: 502 });
  }
}
