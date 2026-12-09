// GET /api/admin/blog/posts?status=&q= — list stories for the admin
// POST /api/admin/blog/posts { title?, translationOf? } — create a new draft; with translationOf,
// a draft translation of that story in the other language, starting from a copy of its text.
import { prisma } from '@/lib/prisma';
import { err, isAdminRequest, json, readJson, str } from '@/lib/apiUtil';
import { toEditorPost, uniqueSlug } from '@/lib/blog/admin';
import { postLocale } from '@/lib/blog/lang';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!(await isAdminRequest())) return err('Unauthorized', 401);
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status');
  const q = sp.get('q')?.trim();

  const posts = await prisma.post.findMany({
    where: {
      ...(status && status !== 'ALL' ? { status: status as 'DRAFT' } : {}),
      ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { tags: { has: q.toLowerCase() } }] } : {}),
    },
    select: {
      id: true, slug: true, title: true, subtitle: true, excerpt: true, coverUrl: true, status: true,
      publishedAt: true, scheduledAt: true, updatedAt: true, createdAt: true, tags: true, featured: true,
      readingMinutes: true, wordCount: true, views: true, newsletterSentAt: true,
      series: { select: { title: true } },
      author: { select: { name: true, handle: true, image: true } },
      _count: { select: { comments: { where: { status: 'VISIBLE' } }, highlights: true, bookmarks: true } },
    },
    orderBy: [{ updatedAt: 'desc' }],
  });

  const claps = await prisma.clap.groupBy({ by: ['postId'], _sum: { count: true } });
  const clapMap = new Map(claps.map(c => [c.postId, c._sum.count ?? 0]));
  const counts = await prisma.post.groupBy({ by: ['status'], _count: { _all: true } });

  return json({
    posts: posts.map(p => ({ ...p, claps: clapMap.get(p.id) ?? 0 })),
    counts: Object.fromEntries(counts.map(c => [c.status, c._count._all])),
  });
}

export async function POST(req: Request) {
  if (!(await isAdminRequest())) return err('Unauthorized', 401);
  const body = await readJson(req);
  const title = str(body?.title, 300);

  const sourceId = str(body?.translationOf, 64);
  if (sourceId) {
    const src = await prisma.post.findUnique({ where: { id: sourceId } });
    if (!src) return err('Story not found', 404);
    // Translate the original, so every version hangs off the same story.
    const originalId = src.translationOfId ?? src.id;
    const language = postLocale(src.language) === 'fr' ? 'en' : 'fr';
    const taken = await prisma.post.findFirst({ where: { OR: [{ id: originalId }, { translationOfId: originalId }], language }, select: { id: true } });
    if (taken) return json({ post: { id: taken.id }, existing: true });
    const post = await prisma.post.create({
      data: {
        // A placeholder slug keeps following the (translated) title until publishing.
        slug: `draft-${Date.now().toString(36)}`,
        title: src.title,
        subtitle: src.subtitle,
        content: (src.content ?? { type: 'doc', content: [{ type: 'paragraph' }] }) as Prisma.InputJsonValue,
        bodyMd: src.bodyMd,
        coverUrl: src.coverUrl,
        coverAlt: src.coverAlt,
        coverCaption: src.coverCaption,
        tags: src.tags,
        wordCount: src.wordCount,
        readingMinutes: src.readingMinutes,
        commentsOpen: src.commentsOpen,
        authorId: src.authorId,
        language,
        translationOfId: originalId,
      },
    });
    return json({ post: toEditorPost(post) }, 201);
  }

  const post = await prisma.post.create({
    data: {
      title,
      slug: await uniqueSlug(title || `draft-${Date.now().toString(36)}`),
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    },
  });
  return json({ post: toEditorPost(post) }, 201);
}
