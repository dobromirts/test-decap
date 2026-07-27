/**
 * Single source of truth for the Shiki theme, shared by astro.config.mjs
 * (the MDX body pipeline) and render-markdown.ts (the content-block
 * pipeline). Without this, the two used different themes — astro.config set
 * `github-light` for the MDX body, while `createMarkdownProcessor({})` in
 * render-markdown.ts took @astrojs/markdown-remark's own default instead,
 * so a code fence's look depended on which of the two authoring paths
 * produced it.
 */
export const SHIKI_THEME = 'github-light';
