// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';

// Decap CMS is a static SPA served from /admin — no adapter needed.
export default defineConfig({
  // Absolute canonical / og:url. Set SITE_URL in the deploy environment to your
  // real URL (e.g. https://your-site.netlify.app). Falls back to the dev origin.
  site: process.env.SITE_URL,
  integrations: [mdx()],
  markdown: {
    // Light code theme to match the light Infragistics blog look. (@astrojs/mdx
    // inherits this markdown config by default.)
    shikiConfig: { theme: 'github-light' },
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
