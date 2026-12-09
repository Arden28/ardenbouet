// POST /api/admin/blog/posts/[id]/newsletter { force?, audience? } — emails a published story
// to active subscribers.
//
// audience 'language' (default): subscribers who signed up in the story's language (everyone
// for a bilingual story). 'all': every subscriber. Either way each email is in the reader's
// language and links to the story's version in that language when one is published.
import { render } from '@react-email/components';
import { prisma } from '@/lib/prisma';
import { sendMail, SITE_URL } from '@/lib/mailer';
import { NewPostEmail } from '@/emails/BlogEmails';
import { err, isAdminRequest, json, readJson } from '@/lib/apiUtil';
import { getPostBySlug, visibleWhere } from '@/lib/blog/queries';
import { postLocale, readableIn, storyPath } from '@/lib/blog/lang';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!(await isAdminRequest())) return err('Unauthorized', 401);
  const found = await prisma.post.findFirst({ where: { AND: [{ id: params.id }, visibleWhere()] }, select: { slug: true } });
  const post = found ? await getPostBySlug(found.slug) : null;
  if (!post) return err('Only published stories can be sent', 422);
  const body = await readJson(req);
  if (post.newsletterSentAt && !body?.force) return err('Already sent to subscribers', 409);
  const everyone = body?.audience === 'all' || post.language === 'both';

  const subs = await prisma.subscriber.findMany({
    where: { status: 'ACTIVE', ...(everyone ? {} : { locale: postLocale(post.language) }) },
    select: { email: true, token: true, locale: true },
  });

  // The version each language gets: this story, or its published translation in that language.
  const rows = await prisma.post.findMany({
    where: { id: { in: [post.id, ...post.versions.map(v => v.id)] } },
    select: { id: true, slug: true, title: true, subtitle: true, excerpt: true, language: true, coverUrl: true, readingMinutes: true },
  });
  const byId = new Map(rows.map(r => [r.id, r]));
  const self = byId.get(post.id)!;
  const storyFor = (locale: 'en' | 'fr') =>
    readableIn(post.language, locale) ? self : byId.get(post.versions.find(v => readableIn(v.language, locale))?.id ?? '') ?? self;

  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    const locale = sub.locale === 'fr' ? 'fr' : 'en';
    const story = storyFor(locale);
    const unsubscribeUrl = `${SITE_URL}/api/blog/unsubscribe?token=${sub.token}`;
    try {
      const html = await render(NewPostEmail({
        title: story.title,
        subtitle: story.subtitle || story.excerpt,
        coverUrl: story.coverUrl ?? self.coverUrl,
        url: SITE_URL + storyPath(story.slug, story.language),
        readingMinutes: story.readingMinutes,
        unsubscribeUrl,
        locale,
        // An untranslated story keeps its own language tag inside the reader's-language email.
        textLang: readableIn(story.language, locale) ? undefined : story.language,
      }));
      const ok = await sendMail({
        to: sub.email,
        subject: story.title,
        html,
        headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      if (ok) sent++; else failed++;
    } catch (e) {
      console.error('[newsletter] send failed for', sub.email, e);
      failed++;
    }
  }

  if (sent > 0) await prisma.post.update({ where: { id: post.id }, data: { newsletterSentAt: new Date() } });
  return json({ total: subs.length, sent, failed });
}
