/**
 * Shared helpers for the blog index and the category/tag archives — kept in
 * one place so the URL slug a link points to and the slug a route matches on
 * can never drift apart.
 */
import type { CollectionEntry } from 'astro:content';

export type BlogPost = CollectionEntry<'blog'>;

const UNCATEGORIZED = 'Uncategorized';

/**
 * The one fallback image for every post-shaped picture on the site — hero
 * band, OG tag, index/featured card, related-article card. A post with no
 * `heroImage` and no `seo.ogImage` always shows this instead of a blank box,
 * so "the OG image" and "the hero image" are never two different defaults.
 */
export const DEFAULT_HERO_IMAGE =
  'https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg';

/** heroImage -> seo.ogImage -> the shared default. Never empty. */
export function resolvePostImage(post: BlogPost): string {
  return post.data.heroImage || post.data.seo?.ogImage || DEFAULT_HERO_IMAGE;
}

/**
 * Byline avatars for the handful of real authors pulled from
 * infragistics.com/blogs itself (their actual Gravatar hashes) — this project
 * has no Gravatar/author-profile system of its own, so an author with no
 * entry here (e.g. the generic "Infragistics" byline) falls back to the
 * shared default image instead of a broken image or Gravatar's mystery-man.
 */
const AUTHOR_AVATARS: Record<string, string> = {
  'Radoslav Mirchev':
    'https://secure.gravatar.com/avatar/44593f84101e630ba3aedc00a95528641f68bb6225523d5160ba7c99263d4ff0?s=64&d=mm&r=g',
  'Marina Stoyanova':
    'https://secure.gravatar.com/avatar/7ea91f3e3ef601f620636062c06135aa8d58f33d5baf4a4acdfc935d07ab2cc3?s=64&d=mm&r=g',
  'Plamen Dobrev':
    'https://secure.gravatar.com/avatar/2b7ed00464ea4e9ca63a181f6f62396c4d96c012d99bc4e833326be97aa8965c?s=64&d=mm&r=g',
  'Ivan Petrov':
    'https://secure.gravatar.com/avatar/e9e578fd00af81efc4f9e67af1ba45c60a84090506baf2ae8ad44e67b217bbd4?s=64&d=mm&r=g',
  'John McGuigan':
    'https://secure.gravatar.com/avatar/1fb9070423ff1be9892282f51946617f8315af5fb5c616743ade8ee8f46f0ad0?s=64&d=mm&r=g',
};

/** Author name -> avatar. Falls back to the shared default (the Infragistics logo). */
export function authorAvatar(author?: string | null): string {
  return (author && AUTHOR_AVATARS[author]) || DEFAULT_HERO_IMAGE;
}

/** `"Ignite UI CLI"` -> `"ignite-ui-cli"`. Mirrors Decap's `slugify` filter. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function byPublishDateDesc(a: BlogPost, b: BlogPost): number {
  return (b.data.publishDate?.valueOf() ?? 0) - (a.data.publishDate?.valueOf() ?? 0);
}

export function sortedPosts(posts: BlogPost[]): BlogPost[] {
  return [...posts].sort(byPublishDateDesc);
}

export function sectionOf(post: BlogPost): string {
  return post.data.section?.trim() || UNCATEGORIZED;
}

export interface Facet {
  label: string;
  slug: string;
  count: number;
}

/**
 * Grouped by slug rather than the raw string: content authored by hand
 * carries inconsistent casing ("Angular" vs "angular"), and two labels that
 * collide on their slug must merge into one archive page instead of one
 * silently overwriting the other's generated route.
 */
function countBy(values: string[]): Facet[] {
  const bySlug = new Map<string, { labels: Map<string, number>; count: number }>();
  for (const v of values) {
    const slug = slugify(v);
    const entry = bySlug.get(slug) ?? { labels: new Map(), count: 0 };
    entry.labels.set(v, (entry.labels.get(v) ?? 0) + 1);
    entry.count += 1;
    bySlug.set(slug, entry);
  }
  return [...bySlug.entries()]
    .map(([slug, { labels, count }]) => {
      // Display label: whichever exact casing occurs most often for this slug.
      const label = [...labels.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { label, slug, count };
    })
    .sort(
      (a, b) =>
        Number(a.slug === slugify(UNCATEGORIZED)) - Number(b.slug === slugify(UNCATEGORIZED)) ||
        b.count - a.count ||
        a.label.localeCompare(b.label),
    );
}

export function sectionFacets(posts: BlogPost[]): Facet[] {
  return countBy(posts.map(sectionOf));
}

export function tagFacets(posts: BlogPost[]): Facet[] {
  return countBy(posts.flatMap((p) => p.data.tags));
}
