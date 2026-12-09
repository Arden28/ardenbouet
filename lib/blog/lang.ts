// lib/blog/lang.ts — which language a story is written in, and where it lives. Pure module.
//
// Post.language is 'en', 'fr' or 'both' (a bilingual story). A story's own URL follows its
// language: English stories at /blog/x, French ones at /fr/blog/x, bilingual ones at /blog/x.
// The other locale's URL still works (the site chrome switches language), but it is not canonical.
import { localizeHref, type Locale } from '@/lib/i18n/config';

export const POST_LANGUAGES = ['en', 'fr', 'both'] as const;
export type PostLanguage = (typeof POST_LANGUAGES)[number];

export function isPostLanguage(v: unknown): v is PostLanguage {
  return typeof v === 'string' && (POST_LANGUAGES as readonly string[]).includes(v);
}

/** The locale a story is written in. Bilingual stories count as English. */
export function postLocale(language: string): Locale {
  return language === 'fr' ? 'fr' : 'en';
}

/** Whether a story is written for readers of `locale`. */
export function readableIn(language: string, locale: Locale): boolean {
  return language === 'both' || postLocale(language) === locale;
}

/** The RSS feed for a locale (feed URLs aren't locale-prefixed, see isUnlocalizedPath). */
export function rssPath(locale: Locale): string {
  return locale === 'fr' ? '/blog/rss.xml?lang=fr' : '/blog/rss.xml';
}

/** The story's canonical path, under its own language. */
export function storyPath(slug: string, language: string): string {
  return localizeHref(`/blog/${slug}`, postLocale(language));
}
