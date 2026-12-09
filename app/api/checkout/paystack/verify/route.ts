// POST /api/checkout/paystack/verify { reference } — called by the popup's callback. The order was created by
// /api/checkout/paystack/init; this only asks Paystack whether that reference was paid in full.
import { NextRequest, NextResponse } from 'next/server';
import { confirmPaystack } from '@/lib/paystack';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const reference = typeof body?.reference === 'string' ? body.reference.slice(0, 100) : '';
  if (!reference) return NextResponse.json({ error: 'Missing reference' }, { status: 400 });

  try {
    const result = await confirmPaystack(reference);
    if (result === 'paid') return NextResponse.json({ ok: true });
    if (result === 'not_found') return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    if (result === 'failed') return NextResponse.json({ error: 'Payment not verified' }, { status: 402 });
    return NextResponse.json({ pending: true }, { status: 202 });
  } catch (err) {
    console.error('[paystack/verify] verification failed', err);
    return NextResponse.json({ pending: true }, { status: 202 });
  }
}
