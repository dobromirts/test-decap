/**
 * Render a markdown string to HTML at build time.
 *
 * Content blocks store their prose as markdown in the entry's FRONTMATTER, not
 * in the MDX body, so `render()` from astro:content doesn't apply — it only
 * renders an entry's body. This uses the same processor Astro itself uses, so a
 * block's markdown behaves like the rest of the site's markdown.
 *
 * Note: block markdown is plain markdown, NOT MDX — component tags inside a
 * block are escaped, not executed. Layout comes from the block type itself.
 */
import { createMarkdownProcessor } from '@astrojs/markdown-remark';

// Building the processor is expensive and it is stateless once built, so make
// it once per build rather than once per block.
let processor: Awaited<ReturnType<typeof createMarkdownProcessor>> | undefined;

export async function renderMarkdown(input: string | undefined | null): Promise<string> {
  if (!input || !input.trim()) return '';
  processor ??= await createMarkdownProcessor({});
  const { code } = await processor.render(input);
  return code;
}
