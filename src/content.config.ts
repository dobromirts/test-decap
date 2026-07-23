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
};

/**
 * Content blocks from the Decap `list` widget. Decap writes each item with a
 * `type` key matching the block name, which makes this a discriminated union.
 *
 * Every block's prose is markdown held in frontmatter (see lib/render-markdown),
 * not MDX — so a component tag typed into a block is escaped, not executed.
 */
const contentBlock = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), body: z.string().default('') }),
  z.object({
    type: z.literal('callout'),
    variant: z.enum(['note', 'info', 'warning']).default('note'),
    title: z.string().optional(),
    body: z.string().default(''),
  }),
  z.object({
    type: z.literal('columns'),
    layout: z.string().default('50-50'),
    align: z.enum(['start', 'center', 'stretch']).default('start'),
    gap: z.enum(['sm', 'md', 'lg']).default('md'),
    // Decap's `field:` (singular) writes a list of SCALARS — `fields:` (plural)
    // is what produces objects. So each cell is the markdown string itself.
    cells: z.array(z.string()).default([]),
  }),
  z.object({
    type: z.literal('grid'),
    columns: z.enum(['2', '3', '4']).default('3'),
    gap: z.enum(['sm', 'md', 'lg']).default('md'),
    variant: z.enum(['plain', 'card']).default('plain'),
    // Decap's `field:` (singular) writes a list of SCALARS — `fields:` (plural)
    // is what produces objects. So each cell is the markdown string itself.
    cells: z.array(z.string()).default([]),
  }),
  z.object({
    type: z.literal('bento'),
    columns: z.enum(['3', '4', '6']).default('4'),
    gap: z.enum(['sm', 'md', 'lg']).default('md'),
    // Bento cells are objects (per-tile spans), unlike columns/grid scalars.
    cells: z
      .array(
        z.object({
          body: z.string().default(''),
          colSpan: z.enum(['1', '2', '3']).default('1'),
          rowSpan: z.enum(['1', '2']).default('1'),
          feature: z.boolean().default(false),
        }),
      )
      .default([]),
  }),
  z.object({
    type: z.literal('cta'),
    headline: z.string().default(''),
    message: z.string().optional(),
    buttonText: z.string().default('Get started'),
    buttonLink: z.string().default('https://www.infragistics.com'),
  }),
]);

export type ContentBlock = z.infer<typeof contentBlock>;

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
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
    // When non-empty the layout renders these and ignores the MDX body, so
    // posts written before the block builder existed are unaffected.
    content: z.array(contentBlock).default([]),
    seo: z.object(seoBase).optional(),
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
