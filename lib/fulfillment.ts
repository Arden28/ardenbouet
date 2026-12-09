import { prisma } from '@/lib/prisma';
import { sendPurchaseEmail } from '@/lib/mailer';
import { getStripe } from '@/lib/stripe';
import { toMinorUnits } from '@/lib/currency';
import type { ContentBundle } from '@/app/admin/types';

export type FulfillResult =
  | { status: 'fulfilled'; downloadToken: string | null }
  | { status: 'pending' }
  | { status: 'not_found' };

/** Resolves the DB order from a provider-prefixed paymentRef ("stripe_pi_…", "paypal_…", "paystack_…", "mpesa_…", "free_…"). */
async function findOrder(paymentRef: string) {
  const i = paymentRef.indexOf('_');
  const provider = i === -1 ? paymentRef : paymentRef.slice(0, i);
  const ref = i === -1 ? '' : paymentRef.slice(i + 1);
  if (!ref) return null;
  if (provider === 'stripe') return prisma.order.findFirst({ where: { stripeId: ref } });
  if (provider === 'paypal') return prisma.order.findUnique({ where: { id: ref } });
  if (provider === 'free') return prisma.order.findFirst({ where: { id: ref, paymentProvider: 'free' } });
  if (provider === 'paystack' || provider === 'mpesa') return prisma.order.findFirst({ where: { paymentRef: ref, paymentProvider: provider } });
  return null;
}

/** Stripe: confirm with Stripe that the intent succeeded for the full order amount before treating it as paid. */
async function confirmStripe(order: { id: string; stripeId: string | null; amount: number; currency: string }, paymentRef: string): Promise<boolean> {
  if (!order.stripeId || !process.env.STRIPE_SECRET_KEY) return false;
  const intent = await getStripe().paymentIntents.retrieve(order.stripeId);
  const ok = intent.status === 'succeeded'
    && intent.currency.toUpperCase() === order.currency.toUpperCase()
    && intent.amount_received >= toMinorUnits(order.amount, order.currency);
  if (ok) await prisma.order.update({ where: { id: order.id }, data: { status: 'PAID', paymentRef } });
  return ok;
}

const latestToken = (orderId: string) =>
  prisma.downloadToken.findFirst({ where: { orderId }, orderBy: { createdAt: 'desc' }, select: { id: true } });

/**
 * Issues the download link and receipt for a PAID order. Everything (product, customer, amount) comes from the
 * order as created by the payment routes; nothing from the caller except the payment reference.
 *
 * Safe to call any number of times, from the browser and from webhooks: the order is claimed atomically
 * (fulfilledAt), so the receipt goes out exactly once, and later calls get the same download token back.
 */
export async function fulfillOrder(paymentRef: string): Promise<FulfillResult> {
  const order = await findOrder(paymentRef);
  if (!order) return { status: 'not_found' };

  if (order.status !== 'PAID') {
    const confirmed = paymentRef.startsWith('stripe_') ? await confirmStripe(order, paymentRef).catch(() => false) : false;
    if (!confirmed) return { status: 'pending' };
  }

  // Orders fulfilled before fulfilledAt existed: their token is the proof, no second email.
  const existing = await latestToken(order.id);
  if (existing) {
    if (!order.fulfilledAt) await prisma.order.updateMany({ where: { id: order.id, fulfilledAt: null }, data: { fulfilledAt: new Date() } });
    return { status: 'fulfilled', downloadToken: existing.id };
  }

  const claim = await prisma.order.updateMany({ where: { id: order.id, fulfilledAt: null }, data: { fulfilledAt: new Date() } });
  if (claim.count === 0) {
    // Another call (webhook or browser) is fulfilling this order right now: wait briefly for its token.
    for (let i = 0; i < 4; i++) {
      const t = await latestToken(order.id);
      if (t) return { status: 'fulfilled', downloadToken: t.id };
      await new Promise(r => setTimeout(r, 400));
    }
    return { status: 'fulfilled', downloadToken: null };
  }

  const row = await prisma.content.findUnique({ where: { id: 1 } });
  const product = (row?.data as ContentBundle | null)?.products?.find(p => p.id === order.productId);
  const isService = product?.category === 'service';
  const fileUrl = product?.fileUrl ?? null;

  let downloadTokenId: string | null = null;
  try {
    if (!isService && fileUrl) {
      const token = await prisma.downloadToken.create({
        data: {
          orderId: order.id, productId: order.productId, productTitle: order.productTitle,
          customerEmail: order.customerEmail, customerName: order.customerName,
          fileUrl, expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        },
      });
      downloadTokenId = token.id;
    }
  } catch (err) {
    // Release the claim so the next call (browser retry or provider webhook retry) can try again.
    await prisma.order.update({ where: { id: order.id }, data: { fulfilledAt: null } }).catch(() => {});
    throw err;
  }

  try {
    await sendPurchaseEmail({
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      productTitle: order.productTitle,
      amount: order.amount,
      currency: order.currency,
      paymentRef,
      isService,
      downloadToken: downloadTokenId,
    });
  } catch (err) {
    console.error('[fulfillment] email failed (non-fatal):', err);
  }

  return { status: 'fulfilled', downloadToken: downloadTokenId };
}

/** Fulfils from a webhook: never throws (the provider would retry forever on a mail outage). */
export async function fulfillQuietly(paymentRef: string, source: string) {
  try {
    await fulfillOrder(paymentRef);
  } catch (err) {
    console.error(`[${source}] fulfillment failed`, err);
  }
}
