// lib/checkoutPrice.ts — the server decides what a product costs. Checkout routes never trust an amount
// sent by the browser: they quote the product (and an optional promo code) here and charge that.
import 'server-only';
import type { DiscountCode, ShopProduct } from '@/app/admin/types';
import { getContentBundle } from '@/lib/blog/queries';
import { findCode } from '@/lib/publicContent';
import { convert } from '@/lib/currency';

export type Quote = { product: ShopProduct; amount: number; currency: string; discount: DiscountCode | null };

/** Price of a published product after an (optional) valid promo code, in the product's currency. */
export async function quote(productId: unknown, code?: unknown): Promise<Quote | null> {
  if (typeof productId !== 'string' || !productId) return null;
  const product = ((await getContentBundle()).products ?? []).find(p => p.id === productId && p.status === 'published');
  if (!product) return null;
  const discount = typeof code === 'string' && code ? findCode(product, code) : null;
  const price = Math.max(0, Number(product.price) || 0);
  let amount = price;
  if (discount?.type === 'percent') amount = price * (1 - Math.min(100, Math.max(0, discount.value)) / 100);
  else if (discount?.type === 'fixed') amount = price - Math.max(0, discount.value);
  return { product, amount: Math.max(0, Math.round(amount * 100) / 100), currency: (product.currency || 'USD').toUpperCase(), discount };
}

/** Converts a quote to USD with the site's rates (the same table the checkout displays). */
export function quoteInUsd(q: Pick<Quote, 'amount' | 'currency'>): number {
  return convert(q.amount, q.currency, 'USD');
}

/** Amount in another currency for providers that charge in KES/NGN/USD (same rates the checkout shows). */
export function localCharge(q: Pick<Quote, 'amount' | 'currency'>, target: string): number {
  return convert(q.amount, q.currency, target);
}

export type Buyer = { name: string; email: string };

/** Validated buyer details from a checkout request body, or null. */
export function readBuyer(body: Record<string, unknown> | null): Buyer | null {
  const name = typeof body?.customerName === 'string' ? body.customerName.trim().slice(0, 120) : '';
  const email = typeof body?.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase().slice(0, 200) : '';
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { name, email };
}

/** Client IP for rate limiting (Vercel sets x-forwarded-for). */
export const clientIp = (req: Request) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';

// In-memory sliding window, per server instance: a brake on abuse, not a hard guarantee.
const hits = new Map<string, number[]>();
/** True when `key` made more than `max` calls in the last `windowMs`. */
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) hits.clear();
  return recent.length > max;
}
