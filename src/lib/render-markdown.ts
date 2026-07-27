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
import { SHIKI_THEME } from './shiki-theme';

// Building the processor is expensive and it is stateless once built, so make
// it once per build rather than once per block.
let processor: Awaited<ReturnType<typeof createMarkdownProcessor>> | undefined;

export async function renderMarkdown(input: string | undefined | null): Promise<string> {
  if (!input || !input.trim()) return '';
  // Same theme as the MDX body pipeline (astro.config.mjs) — otherwise a code
  // fence inside a content block renders in a different theme than one
  // written straight into the MDX body.
  processor ??= await createMarkdownProcessor({ shikiConfig: { theme: SHIKI_THEME } });
  const { code } = await processor.render(input);
  // A content block's markdown never goes through Astro's MDX component map
  // (Table.astro's `table` override only applies to the MDX body), so a
  // <table> emitted here is wrapped by hand — same markup Table.astro
  // produces, for the same `.igd-table-wrap` CSS in global.css.
  return code.replace(/<table>/g, '<div class="igd-table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
}
