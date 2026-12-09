// GET /blog/rss.xml[?lang=fr] — RSS 2.0 feed of published stories, in the feed's language
// (stories written in it, plus untranslated ones from the other language, see languageWhere).
import { listPosts } from '@/lib/blog/queries';
import { SITE_URL } from '@/lib/mailer';
import { localizeHref } from '@/lib/i18n/config';
import { rssPath, storyPath } from '@/lib/blog/lang';

export const dynamic = 'force-dynamic';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FEED = {
  en: { title: 'Arden BOUET · Blog', description: 'Stories on software engineering, SaaS and shipping production systems.' },
  fr: { title: 'Arden BOUET · Blog', description: 'Articles sur le génie logiciel, le SaaS et la mise en production de systèmes.' },
};

export async function GET(req: Request) {
  const locale = new URL(req.url).searchParams.get('lang') === 'fr' ? 'fr' : 'en';
  const posts = await listPosts({ take: 50, locale });
  const items = posts
    .map(p => {
      const url = `${SITE_URL}${storyPath(p.slug, p.language)}`;
      return `    <item>
      <title>${esc(p.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      ${p.publishedAt ? `<pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>` : ''}
      <description>${esc(p.subtitle || p.excerpt)}</description>
      ${p.tags.map(t => `<category>${esc(t)}</category>`).join('')}
      ${p.coverUrl ? `<enclosure url="${esc(p.coverUrl)}" type="image/jpeg" length="0" />` : ''}
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(FEED[locale].title)}</title>
    <link>${SITE_URL}${localizeHref('/blog', locale)}</link>
    <atom:link href="${esc(SITE_URL + rssPath(locale))}" rel="self" type="application/rss+xml" />
    <description>${esc(FEED[locale].description)}</description>
    <language>${locale}</language>
${items}
  </channel>
</rss>`;

  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 's-maxage=600' } });
}
