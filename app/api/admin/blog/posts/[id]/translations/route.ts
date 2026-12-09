// GET /api/admin/blog/posts/[id]/translations — the story's language versions, and the
// stories it could be linked to as a translation (originals in the other language).
import { prisma } from '@/lib/prisma';
import { err, isAdminRequest, json } from '@/lib/apiUtil';
import { postLocale } from '@/lib/blog/lang';

export const dynamic = 'force-dynamic';

const pick = { id: true, title: true, slug: true, language: true, status: true } as const;

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (!(await isAdminRequest())) return err('Unauthorized', 401);
  const post = await prisma.post.findUnique({
    where: { id: params.id },
    select: {
      id: true, language: true,
      translationOf: { select: { ...pick, translations: { select: pick } } },
      translations: { select: pick },
    },
  });
  if (!post) return err('Not found', 404);

  const versions = post.translationOf
    ? [post.translationOf, ...post.translationOf.translations.filter(t => t.id !== post.id)]
    : post.translations;
  const strip = (v: { id: string; title: string; slug: string; language: string; status: string }) =>
    ({ id: v.id, title: v.title, slug: v.slug, language: v.language, status: v.status });

  // Only an original with no translations of its own can become a translation.
  const candidates = post.translations.length
    ? []
    : await prisma.post.findMany({
        where: { id: { not: post.id }, translationOfId: null, status: { not: 'ARCHIVED' } },
        select: { ...pick, translations: { where: { id: { not: post.id } }, select: { language: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 300,
      });

  return json({
    original: post.translationOf ? strip(post.translationOf) : null,
    versions: versions.map(strip),
    // In the other language, and without a version in this story's language already.
    candidates: candidates
      .filter(c => postLocale(c.language) !== postLocale(post.language))
      .filter(c => !c.translations.some(t => postLocale(t.language) === postLocale(post.language)))
      .map(strip),
  });
}
