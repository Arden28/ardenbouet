// lib/paystack.ts — Paystack helpers. The server creates the order (amount, currency, reference) before the
// popup opens, and a payment only counts once Paystack's verify API confirms that exact reference, currency
// and amount. The browser callback and the signed webhook both go through confirmPaystack().
import 'server-only';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

/** Currency the Paystack account settles in (NGN, KES, GHS, ZAR or USD, per the account's country). */
export const paystackCurrency = () => (process.env.NEXT_PUBLIC_PAYSTACK_CURRENCY || 'KES').trim().toUpperCase();

export const newPaystackReference = () => `ab_${crypto.randomUUID().replace(/-/g, '')}`;

export type PaystackResult = 'paid' | 'pending' | 'failed' | 'not_found';

/** Confirms a Paystack reference with Paystack and marks its order PAID when the full amount was paid. */
export async function confirmPaystack(reference: string): Promise<PaystackResult> {
  const order = await prisma.order.findFirst({ where: { paymentRef: reference, paymentProvider: 'paystack' } });
  if (!order) return 'not_found';
  if (order.status === 'PAID') return 'paid';

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return 'pending';
  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  const data = json?.data;
  if (!json?.status || !data) return 'pending';
  if (data.status === 'failed' || data.status === 'abandoned' || data.status === 'reversed') return 'failed';
  if (data.status !== 'success') return 'pending';

  const paid = Number(data.amount ?? 0) / 100;
  const currency = String(data.currency ?? '').toUpperCase();
  if (data.reference !== reference || currency !== order.currency.toUpperCase() || paid + 0.5 < order.amount) {
    console.error('[paystack] payment does not match the order', { reference, paid, currency, expected: order.amount, expectedCurrency: order.currency });
    return 'failed';
  }
  await prisma.order.update({ where: { id: order.id }, data: { status: 'PAID' } });
  return 'paid';
}

/** Checks Paystack's x-paystack-signature (HMAC-SHA512 of the raw body with the secret key). */
export function validPaystackSignature(rawBody: string, signature: string): boolean {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
