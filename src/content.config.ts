import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * The SEO fields every collection shares. Decap's `object` widget omits the
 * key entirely when nothing is filled in, hence `.optional()` on the whole
 * object rather than on each leaf.
 */
const seoBase = {
  title: z.string().optional(),
  description: z.string().optional(),
  ogImage: z.string().nullable().optional(),
  noindex: z.boolean().default(false),
  // Focus keywords (from an import's `focus_keywords`) → <meta name="keywords">.
  keywords: z.array(z.string()).default([]),
};

/**
 * Structured release metadata (mirrors ReleaseMetadata in lib/release-metadata).
 * Imported from a post's STRUCTURED_RELEASE_METADATA block and emitted as
 * schema.org JSON-LD (a SoftwareApplication node) + the metadata comment.
 */
const releaseSchema = z
  .object({
    product: z.string().optional(),
    version: z.string().optional(),
    releaseLine: z.string().optional(),
    releaseDate: z.union([z.string(), z.date()]).nullable().optional(),
    frameworks: z.array(z.string()).default([]),
    packageManager: z.string().optional(),
    packageName: z.string().optional(),
    installCommand: z.string().optional(),
    changelogUrl: z.string().nullable().optional(),
    docsUrl: z.string().nullable().optional(),
    newComponents: z.array(z.string()).default([]),
    newFeatures: z.array(z.string()).default([]),
    breakingChanges: z.boolean().optional(),
    breakingChangeSummary: z.string().optional(),
    minFrameworkVersion: z.string().optional(),
    tags: z.array(z.string()).default([]),
  })
  .optional();

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    publishDate: z.coerce.date().optional(),
    draft: z.boolean().default(false),
    author: z.string().optional(),
    heroImage: z.string().nullable().optional(),
    // A plain string rather than a z.enum mirroring the Decap select: posts
    // written before `section` existed carry no value at all, and one written
    // against an older option list would fail the build. The index derives its
    // filter from the values actually present.
    section: z.string().optional(),
    tags: z.array(z.string()).default([]),
    // Curated "Related articles"; empty falls back to tag matches then recent.
    relatedPosts: z.array(z.string()).default([]),
    seo: z.object(seoBase).optional(),
    release: releaseSchema,
  }),
});

const whitepapers = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/whitepapers' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    publishDate: z.coerce.date().optional(),
    draft: z.boolean().default(false),
    topic: z.string().optional(),
    coverImage: z.string().nullable().optional(),
    /** Path to the uploaded PDF under public/uploads. */
    asset: z.string().nullable().optional(),
    pageCount: z.number().nullable().optional(),
    gated: z.boolean().default(true),
    tags: z.array(z.string()).default([]),
    seo: z.object(seoBase).optional(),
  }),
});

const pages = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/pages' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    draft: z.boolean().default(false),
    updatedDate: z.coerce.date().nullable().optional(),
    seo: z.object(seoBase).optional(),
  }),
});

export const collections = { blog, whitepapers, pages };
