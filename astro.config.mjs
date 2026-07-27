// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import { SHIKI_THEME } from './src/lib/shiki-theme.ts';

// Decap CMS is a static SPA served from /admin — no adapter needed.
export default defineConfig({
  // Absolute canonical / og:url. Set SITE_URL in the deploy environment to your
  // real URL (e.g. https://your-site.netlify.app). Falls back to the dev origin.
  site: process.env.SITE_URL,
  integrations: [mdx()],
  markdown: {
    // Light code theme to match the light Infragistics blog look. Shared with
    // lib/render-markdown.ts (the content-block pipeline) via shiki-theme.ts,
    // so a code fence looks the same whichever authoring path produced it.
    // (@astrojs/mdx inherits this markdown config by default.)
    shikiConfig: { theme: SHIKI_THEME },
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
