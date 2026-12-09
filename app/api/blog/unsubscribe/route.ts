// GET (link) / POST (RFC 8058 one-click) /api/blog/unsubscribe?token=
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { localizeHref } from '@/lib/i18n/config';

export const dynamic = 'force-dynamic';

async function unsubscribe(token: string) {
  if (!token) return null;
  const sub = await prisma.subscriber.findUnique({ where: { token }, select: { id: true, locale: true } });
  if (sub) await prisma.subscriber.update({ where: { id: sub.id }, data: { status: 'UNSUBSCRIBED' } });
  return sub;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sub = await unsubscribe(url.searchParams.get('token') ?? '');
  const page = localizeHref('/blog/subscribe', sub?.locale === 'fr' ? 'fr' : 'en');
  return NextResponse.redirect(new URL(`${page}?status=${sub ? 'unsubscribed' : 'invalid'}`, url));
}

export async function POST(req: Request) {
  await unsubscribe(new URL(req.url).searchParams.get('token') ?? '');
  return NextResponse.json({ ok: true });
}
