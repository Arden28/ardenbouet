// POST /api/webhooks/paystack — signed by Paystack. A charge.success is still confirmed with Paystack's verify
// API (amount, currency, reference) before the order is marked PAID and the receipt goes out.
import { NextRequest, NextResponse } from 'next/server';
import { confirmPaystack, validPaystackSignature } from '@/lib/paystack';
import { fulfillQuietly } from '@/lib/fulfillment';

export async function POST(req: NextRequest) {
  const body = await req.text();
  if (!validPaystackSignature(body, req.headers.get('x-paystack-signature') ?? '')) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  let event: { event?: string; data?: { reference?: string } } | null = null;
  try { event = JSON.parse(body); } catch { /* ignored below */ }

  const reference = event?.event === 'charge.success' ? String(event.data?.reference ?? '') : '';
  if (reference) {
    try {
      if ((await confirmPaystack(reference)) === 'paid') await fulfillQuietly(`paystack_${reference}`, 'webhooks/paystack');
    } catch (err) {
      console.error('[webhooks/paystack] confirmation failed', err);
      return NextResponse.json({ error: 'confirmation failed' }, { status: 500 }); // Paystack retries
    }
  }
  return NextResponse.json({ received: true });
}
