// Entry bundled by esbuild into public/admin/igc-preview.js (see package.json
// "build:preview" script). Registers the Ignite UI web components used in the
// Decap preview pane. Self-hosted so the admin page has no external CDN
// dependency (esm.sh was blocked/unreachable in some environments).

// The FULL library theme palette (--ig-primary-500: #0d6efd, greys, etc.).
// esbuild emits this as a sibling public/admin/igc-preview.css, which the admin
// page links into the preview document so every component gets its real,
// library-provided default styling (not just a hand-picked variable or two).
// NB: no `dist/` segment — igniteui-theming's package `exports` map already
// points "./tailwind/*" at "./dist/tailwind/*", so the longer path fails to
// resolve and the whole bundle build dies with it.
//
// Material/light, to match src/layouts/BaseLayout.astro — the default theme
// for every igc-* component site-wide, so the preview agrees with the page
// it is previewing.
import 'igniteui-theming/tailwind/themes/light/material.css';

import {
  defineComponents,
  configureTheme,
  IgcBadgeComponent,
  IgcRatingComponent,
  IgcButtonComponent,
  IgcCardComponent,
  IgcCardHeaderComponent,
  IgcCardContentComponent,
  IgcCardActionsComponent,
} from 'igniteui-webcomponents';

// Inject the Ignite UI theme (sets the --ig-theme context so each component
// adopts its compiled material/light styles). Combined with the palette CSS
// above this gives fully styled components — nothing needs pinning by hand.
// Keep in step with configureTheme() in src/layouts/BaseLayout.astro.
configureTheme('material', 'light');

defineComponents(
  IgcBadgeComponent,
  IgcRatingComponent,
  IgcButtonComponent,
  IgcCardComponent,
  IgcCardHeaderComponent,
  IgcCardContentComponent,
  IgcCardActionsComponent,
);
