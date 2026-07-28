# Project Structure

A folder-by-folder, file-by-file reference for this repo. For *how the pieces
fit together* (data flow, the CMS/site duality, build order), see
[ARCHITECTURE.md](./ARCHITECTURE.md).

## Root

| File | What it's for |
|---|---|
| `package.json` | Scripts: `dev`/`build`/`preview` (standard Astro); `check` (`astro check` - type-checks the project; not wired into `build`, so a type error doesn't fail it); `cms:proxy` (runs `decap-server`, the local git-write proxy for auth-free local editing); `build:preview` (bundles the Ignite UI web components for the CMS preview iframe via esbuild); `build:preview-css` (snapshots the compiled site CSS into `public/admin/`). |
| `astro.config.mjs` | Registers `@astrojs/mdx`; sets the Shiki code-highlighting theme (`github-light`) via the shared constant in `src/lib/shiki-theme.ts`, so the MDX-body pipeline and the content-blocks pipeline (`src/lib/render-markdown.ts`) can't silently diverge on theme; adds `node_modules` to the Sass load path (`igniteui-astro-components`' SCSS needs it). |
| `tsconfig.json` | Extends Astro's strict preset. Excludes `public/` from `check`/editor type-checking - it holds esbuild's bundled output (`igc-preview.js`/`.css`) and deliberately-vanilla ES5 browser scripts (`import.js`, `preview-templates.js`), neither meant to be held to strict TS rules. |
| `netlify.toml` | Netlify build command chains all three build steps in order: `build:preview` → `build` → `build:preview-css`. Order matters - the CMS preview assets aren't produced by `astro build` itself. |
| `README.md` | Project overview and the Decap-vs-other-CMS evaluation notes; also covers hosting/auth basics and regenerating the admin bundles before deploying. |
| `.gitignore` | Standard (`node_modules`, `dist`, etc.). |

## `src/content.config.ts` - the schema (source of truth for content shape)

Defines three Astro content collections via `glob()` loaders and Zod schemas:

- **`blog`** (`src/content/blog/**/*.{md,mdx}`) - only `title` is required; everything else (`description`, `publishDate`, `author`, `heroImage`, `section`, `tags`, `relatedPosts`, `seo`, `content`) is optional or defaulted. `content` is a Zod discriminated union (on `type`) matching every block the CMS's `list` widget can produce - this is what gives block data real TypeScript types on the Astro side.
- **`whitepapers`** and **`pages`** - schema-validated and editable in the CMS, but have **no Astro routes** - nothing renders them yet.

This file has to stay in agreement with `public/admin/config.yml`'s field list. A field the CMS writes that this schema doesn't declare gets silently stripped by Zod (harmless). A field that violates a type here (wrong shape for `tags`, an invalid `content` block) fails the *site build*, not just the CMS.

## `src/content/`

- `blog/*.mdx` - six posts. Only `bento-layout-example.mdx` uses the `content:` block builder; the other five (`building-docs-with-ignite-ui`, `free-ai-model-ignite-ui`, `ignite-ui-cli-15`, `ignite-ui-for-angular-22`, `ignite-ui-for-blazor-26-1`) are plain MDX bodies.
- `whitepapers/.gitkeep`, `pages/.gitkeep` - placeholders keeping the empty, schema-defined-but-unrendered collections in git.

## `src/pages/`

| Route file | Produces |
|---|---|
| `index.astro` | Site root - landing page listing registered CMS editor components. |
| `blog/[...page].astro` | Paginated blog index: a featured lead post + category sidebar sharing the first row, then a 3-up card grid. |
| `blog/[...slug].astro` | Individual post pages: navy hero band, then either `<ContentBlocks>` or the plain MDX `<Content>` (never both), left sticky sidebar (ToC + share), related-articles footer. |
| `blog/category/[section]/[...page].astro` | Per-category archive - same layout minus the featured card. |
| `blog/tag/[tag]/[...page].astro` | Same, filtered by tag. |

All three archive routes share one component, `BlogArchive.astro`, so the featured/sidebar/grid/pagination layout exists in exactly one place.

## `src/layouts/BaseLayout.astro`

The HTML shell every page goes through: `<head>` with SEO/OG/Twitter meta and JSON-LD (built from `src/lib/release-metadata.ts`), the site header nav, and two client `<script>`s - one registers the Ignite UI web components globally (`igc-rating`, `igc-button`, `igc-card`) so raw `<igc-*>` tags typed into any post upgrade on load; the other injects a "Copy" button into every Shiki code block on the page.

## `src/components/`

**Blog-page components:**
`BlogHero.astro` (post hero band), `BlogArchive.astro` + `BlogFeatured.astro` + `BlogCard.astro` + `BlogSidebar.astro` + `BlogPagination.astro` (index/archive machinery), `PostToc.astro` (sticky ToC - sourced from Astro's own heading extraction for MDX-body posts, or `lib/content-headings.ts` for block-based posts), `BlogShare.astro`, `BlogCategories.astro` (footer category/tag pills), `RelatedArticles.astro`.

**Content-block renderer:**
`ContentBlocks.astro` - the switch statement turning one `content:` array entry into matching Astro markup: `text` → markdown via `renderMarkdown()`, `image` → `<figure>`, `callout` → `<aside>`, `columns`/`grid`/`bento` → the layout primitives below, `cta`/`rating`/`button`/`card` → literal markup or `<igc-*>` tags.

**Layout primitives** (used by content blocks and hand-typed in a plain MDX body alike): `Columns.astro` + `Column.astro` (fixed-ratio side-by-side), `Grid.astro` + `GridCell.astro` (equal reflowing cells), `Bento.astro` + `BentoItem.astro` (uneven spanning tiles). Their CSS lives in `src/styles/layout.css`, not `global.css` - deliberately, since that file is also loaded directly into the CMS preview pane and must be the single source of truth for both.

**MDX-only components** (resolve only inside `.mdx` bodies, via `mdx-components.ts`'s component map): `Badge`, `DocsAside` (from the `igniteui-astro-components` npm package), `ProductCard.astro` (local, wraps an `<igc-button>`), `Table.astro` (overrides the native `table` tag to add the `.igd-table-wrap` scroll container).

## `src/lib/`

| File | Job |
|---|---|
| `blog.ts` | Shared blog helpers: `slugify`, `resolvePostImage` (fallback chain: heroImage → seo.ogImage → shared default logo), `authorAvatar` (hard-coded Gravatar map, mirrored in the CMS's `preview-templates.js`), section/tag faceting for the archive sidebars. |
| `content-headings.ts` | Re-derives ToC headings for block-based posts by re-rendering each text/callout block's markdown and reading the `id` attributes already stamped on the headings, rather than reimplementing the slug algorithm a second time. |
| `render-markdown.ts` | Markdown → HTML for content blocks (separate from Astro's MDX-body rendering, since block prose lives in frontmatter, not the body). Wraps tables in `.igd-table-wrap`; uses the same Shiki theme as the main site. |
| `shiki-theme.ts` | One shared constant so `astro.config.mjs` and `render-markdown.ts` can't drift on which Shiki theme they use. |
| `image-size.ts` | Reads real pixel dimensions off files under `public/` via `sharp`, for OG meta tags. |
| `reading-time.ts` | Word-count estimate from the raw MDX body (strips code fences/tags/frontmatter first). |
| `release-metadata.ts` | Builds both the `STRUCTURED_RELEASE_METADATA` HTML comment (internal tooling greps for it) and the actual JSON-LD `@graph` (BlogPosting/WebPage/SoftwareApplication) search engines read. |

## `src/styles/`

`global.css` - a thin entry point that just `@import`s the partials below, in what used to be their order inside one 624-line file (selector namespaces don't overlap between them, so this is purely organizational): `tokens.css` (design tokens), `base.css` (reset, `.sr-only`, page chrome), `content-blocks.css` (DocsAside/Rating/Card/CTA/image-figure - the small block styles), `blog-listing.css` (index/archive/card/pagination), `post-layout.css` (single-post hero/ToC/share/category-pills), `prose.css` (markdown table/code-block/copy-button typography), `related-articles.css`. `layout.css` - just Columns/Grid/Bento geometry, kept as its own top-level import (not folded into global.css) specifically so it can be the one file both the live site and the CMS preview load.

## `src/admin-preview/igc-preview-entry.js`

Source bundled by esbuild into `public/admin/igc-preview.js` + `.css` (via `npm run build:preview`) - registers the same Ignite UI web components inside the CMS preview iframe, self-hosted rather than CDN-loaded. See [ARCHITECTURE.md](./ARCHITECTURE.md#web-components-registration-theming-and-the-adminsite-split) for why this registration is duplicated across three separate documents (live site, admin page, preview iframe) and how the admin's list differs from the live site's.

## `public/admin/` - the CMS

| File | Job |
|---|---|
| `config.yml` | Collections/fields/widgets config. `backend.branch: staging` (not `main`) - every editorial-workflow PR targets `staging`; promoting to `main` is a separate, manual PR outside Decap. `backend.commit_messages` gives Decap's own commits a clean, greppable format. Blog collection highlights: a `slug` field (reserved name - overrides the filename when set, otherwise the `slug:` template derives one from the title), a combined save-blocking `pattern` on `body` (rejects HTML comments and relative-path images - both are guaranteed to break the site build or 404 on the live page), `content` optional and NOT pre-seeded (a new post defaults to the plain `body` field; the block builder is opt-in via ＋ Add, not the default). |
| `index.html` | Loads Decap, `marked`, a Shiki CDN module, `preview-templates.js`, `import.js`. Registers every custom editor component (Badge, DocsAside, ProductCard, igc-rating/button/card). Runs the `MutationObserver`/`setInterval` polling that injects web-component definitions, Shiki-highlighted code, and copy buttons into the preview iframe - `registerPreviewTemplate` can't reach iframe internals any other way, and React refs don't reliably fire on preview nodes there. |
| `preview-templates.js` | The custom `BlogPreview` template: rebuilds the real page's DOM class-for-class (hero with author avatar, ToC using the same slug-generation logic as the real site, table wrapping) so the compiled site CSS styles it identically to the live page. |
| `import.js` | The "⬆ Import article" button. Two backends: local dev writes through the `decap-server` proxy; the deployed/Netlify path commits directly via the GitHub Git Data API using the signed-in session's OAuth token. |
| `layout.css`, `igc-preview.css`, `site-preview.css` | Generated snapshots (`build:preview` / `build:preview-css`) - never hand-edited. |

## `public/uploads/`

Where `media_folder`/`public_folder` point. Images referenced from posts must live here (as `/uploads/...`) or be a full external URL - a relative `./assets/...` path is rejected at save time by the `body` field's pattern.

## `scripts/`

`import-blog.mjs` - the CLI twin of `import.js` (verified byte-for-byte identical output for the same input - same transforms, run as `node scripts/import-blog.mjs [--blocks] <folder-or-file>` instead of the browser button, useful for batch imports without opening the CMS). Understands two frontmatter dialects (this project's own, and a WordPress-export shape with a nested `seo: {...}` block), decodes HTML entities, and - since MDX compiles the body as JSX - makes the body JSX-safe before writing it (self-closes void elements, escapes stray `{`/`}` outside code spans, wraps any raw HTML `<table>` in `.igd-table-wrap`). Default output is a plain single-body `.mdx` file, matching every hand-authored post; `--blocks` opts into the older content-block-splitting behavior instead. `build-preview-css.mjs` - concatenates `dist/_astro/*.css` into the stable `public/admin/site-preview.css` path `registerPreviewStyle` loads.

## `.astro/`

Fully generated (schemas, type declarations, the content data store). Never hand-edited - regenerated on every `astro dev` / `astro build`.
