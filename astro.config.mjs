// @ts-check
import { defineConfig } from 'astro/config';

// Fallback when a markdown image points at something Astro can't resolve.
const DEFAULT_IMAGE =
  'https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg';

// A src is safe (served verbatim, never imported) when it is a real URL or a
// root-absolute public path (/uploads/…, /…).
const isSafeImageSrc = (url) =>
  typeof url === 'string' && (/^https?:\/\//i.test(url) || url.startsWith('/'));

/**
 * Rewrite unresolvable markdown image sources to DEFAULT_IMAGE so imported or
 * hand-authored content can't break the build. A src is left untouched when it
 * is a real URL (http/https) or a root-absolute public path (/uploads/…, /…);
 * anything else (a placeholder token, a stray relative path) is swapped for the
 * default rather than compiled to a failing import.
 */
function remarkDefaultImage() {
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'image' && !isSafeImageSrc(node.url)) node.url = DEFAULT_IMAGE;
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  return (tree) => walk(tree);
}

// Plain-Markdown blog: no MDX integration. Astro renders .md natively; posts
// come from the import script/button or the Decap admin — both plain Markdown.
// Decap CMS is a static SPA served from /admin — no adapter needed.
export default defineConfig({
  // Absolute canonical / og:url. Set SITE_URL in the deploy environment to your
  // real URL (e.g. https://your-site.netlify.app). Falls back to the dev origin.
  site: process.env.SITE_URL,
  markdown: {
    remarkPlugins: [remarkDefaultImage],
  },
  vite: {
    css: {
      preprocessorOptions: {
        // The igniteui-astro-components SCSS uses bare `@use 'igniteui-theming/...'`
        // specifiers; add node_modules to the Sass load path so they resolve.
        scss: { loadPaths: ['node_modules'] },
      },
    },
  },
});
