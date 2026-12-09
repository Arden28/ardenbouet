import { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'
import { visibleWhere } from '@/lib/blog/queries'
import { postLocale, storyPath } from '@/lib/blog/lang'

const BASE_URL = 'https://arden-bouet.me'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 1. Static core pages
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: BASE_URL,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 1.0,
    },
    {
      url: `${BASE_URL}/fr`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/blog`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/fr/blog`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/shop`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/fr/shop`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/fr/blog/subscribe`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${BASE_URL}/blog/rss.xml`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.5,
    },
    {
      url: `${BASE_URL}/files/cv-v7.pdf`,
      lastModified: new Date(),
      changeFrequency: 'yearly',
      priority: 0.5,
    },
  ]

  // 2. Published blog posts (EN + FR when available)
  let postRoutes: MetadataRoute.Sitemap = []
  try {
    const posts = await prisma.post.findMany({
      where: { AND: [visibleWhere(), { canonicalUrl: null }] },
      select: {
        id: true,
        slug: true,
        updatedAt: true,
        publishedAt: true,
        language: true,
        translationOfId: true,
      },
      orderBy: { publishedAt: 'desc' },
    })

    // Translations of one story share a group (the original's id), listed as hreflang alternates.
    const groups = new Map<string, typeof posts>()
    for (const p of posts) {
      const key = p.translationOfId ?? p.id
      groups.set(key, [...(groups.get(key) ?? []), p])
    }

    postRoutes = posts.map((post) => {
      const group = groups.get(post.translationOfId ?? post.id) ?? []
      const languages: Record<string, string> = {}
      for (const v of group) {
        const l = postLocale(v.language)
        if (!languages[l]) languages[l] = `${BASE_URL}${storyPath(v.slug, v.language)}`
      }
      return {
        // Each story is listed once, at its own language's URL (its canonical).
        url: `${BASE_URL}${storyPath(post.slug, post.language)}`,
        lastModified: post.updatedAt,
        changeFrequency: 'monthly' as const,
        priority: 0.7,
        ...(group.length > 1 ? { alternates: { languages } } : {}),
      }
    })
  } catch (e) {
    console.error('Sitemap: failed to load posts', e)
  }

  // 3. Blog tags (derived from published posts)
  let tagRoutes: MetadataRoute.Sitemap = []
  try {
    const postsWithTags = await prisma.post.findMany({
      where: { status: 'PUBLISHED' },
      select: { tags: true },
    })

    const uniqueTags = Array.from(
      new Set(postsWithTags.flatMap((p) => p.tags ?? []))
    ).filter(Boolean)

    tagRoutes = uniqueTags.flatMap((tag) => [
      {
        url: `${BASE_URL}/blog/tag/${encodeURIComponent(tag)}`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.5,
      },
      {
        url: `${BASE_URL}/fr/blog/tag/${encodeURIComponent(tag)}`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.5,
      },
    ])
  } catch (e) {
    console.error('Sitemap: failed to load tags', e)
  }

  // 4. Series (if you want them indexed)
  let seriesRoutes: MetadataRoute.Sitemap = []
  try {
    const series = await prisma.series.findMany({
      select: { slug: true, updatedAt: true },
    })

    seriesRoutes = series.flatMap((s) => [
      {
        url: `${BASE_URL}/blog/series/${s.slug}`,
        lastModified: new Date(s.updatedAt),
        changeFrequency: 'monthly' as const,
        priority: 0.5,
      },
      {
        url: `${BASE_URL}/fr/blog/series/${s.slug}`,
        lastModified: new Date(s.updatedAt),
        changeFrequency: 'monthly' as const,
        priority: 0.5,
      },
    ])
  } catch (e) {
    // Series routes may not exist yet – ignore
  }

  return [...staticRoutes, ...postRoutes, ...tagRoutes, ...seriesRoutes]
}