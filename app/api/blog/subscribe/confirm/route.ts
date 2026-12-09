// GET /api/blog/subscribe/confirm?token= — activates a subscriber, then redirects to /blog/subscribe
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { localizeHref } from '@/lib/i18n/config';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token') ?? '';
  const sub = token ? await prisma.subscriber.findUnique({ where: { token } }) : null;
  if (sub && sub.status !== 'UNSUBSCRIBED') {
    await prisma.subscriber.update({
      where: { id: sub.id },
      data: { status: 'ACTIVE', confirmedAt: sub.confirmedAt ?? new Date() },
    });
  }
  const page = localizeHref('/blog/subscribe', sub?.locale === 'fr' ? 'fr' : 'en');
  return NextResponse.redirect(new URL(`${page}?status=${sub ? 'confirmed' : 'invalid'}`, url));
}
