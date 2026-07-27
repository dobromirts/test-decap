/**
 * Table-of-contents source for block-based posts.
 *
 * Astro's `render(post)` hands back a heading list for free — but only for
 * the MDX BODY. A block-based post (`content: [...]`, which is what every
 * imported post and every post authored with the block builder produces) has
 * an EMPTY body: all its prose, including its `## H2`s, lives in frontmatter
 * instead. `render()` genuinely has nothing to find, so the TOC silently
 * came up empty even though the headings are right there in the blocks.
 *
 * Rather than reimplementing the heading-slug algorithm (and risking it
 * drifting from the real one), this re-derives headings from the SAME
 * rendered HTML ContentBlocks.astro produces via renderMarkdown() — which
 * already stamps a matching `id` on every heading — so the slug a TOC link
 * points to is guaranteed to match what's actually in the DOM.
 */
import type { ContentBlock } from '../content.config';
import { renderMarkdown } from './render-markdown';

export interface TocHeading {
  depth: number;
  slug: string;
  text: string;
}

const HEADING_RE = /<h([23])\s+id="([^"]+)">([\s\S]*?)<\/h\1>/g;

export async function extractContentHeadings(blocks: ContentBlock[]): Promise<TocHeading[]> {
  const headings: TocHeading[] = [];
  for (const block of blocks) {
    // Only these two block types hold markdown prose that could contain a
    // heading; the rest are structured fields (image, cta, rating, …).
    if (block.type !== 'text' && block.type !== 'callout') continue;
    const html = await renderMarkdown(block.body);
    for (const match of html.matchAll(HEADING_RE)) {
      headings.push({
        depth: Number(match[1]),
        slug: match[2],
        text: match[3].replace(/<[^>]+>/g, '').trim(),
      });
    }
  }
  return headings;
}
