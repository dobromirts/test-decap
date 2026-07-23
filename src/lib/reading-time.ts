/**
 * Estimated reading time from the raw MDX body.
 *
 * Component tags, frontmatter and code fences are stripped first so a post full
 * of `<Figure …/>` blocks doesn't report a longer read than it is. 200 wpm is
 * the usual prose figure.
 */
const WORDS_PER_MINUTE = 200;

export function readingTimeMinutes(body: string | undefined): number {
  if (!body) return 1;

  const prose = body
    .replace(/^---[\s\S]*?---/, '') // frontmatter
    .replace(/```[\s\S]*?```/g, '') // fenced code
    .replace(/<[^>]+>/g, ' ') // JSX/HTML tags
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links → their text
    .replace(/[#*_`>|-]/g, ' ');

  const words = prose.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}
