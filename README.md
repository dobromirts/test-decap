# Decap CMS + Astro POC

A proof of concept: the **Git-based Decap CMS** managing an Astro blog that mixes
custom Astro components and **Ignite UI web components**.

## Why Decap

- Mature, free, YAML-configured, works as a static SPA (no build step for the CMS).
- **In-CMS publish flow.** With `publish_mode: editorial_workflow`, each entry is a
  draft → in review → ready **Pull Request**, and editors click **Publish** inside
  the CMS UI — they never need to open GitHub or merge a PR manually.
- Custom components are supported via `CMS.registerEditorComponent` (see
  `public/admin/index.html`) — one manual registration per component, which is
  more work and clunkier than Keystatic's typed content components.

## Components in this demo

Custom components (mirrored from `igniteui-astro-components`):
`Badge`, `DocsAside`, `PlatformBlock`.

Ignite UI web components (`igniteui-webcomponents`):
`igc-badge` (via `Badge`), `igc-rating` (via `IgcRating`), `igc-button` (via `ProductCard`).

## Content blocks (the block builder)

The blog collection has two authoring paths:

1. **Content blocks** — a `list` widget of typed blocks (Text, Callout, Columns,
   Grid, CTA banner). Blocks are stored in **frontmatter** as YAML.
2. **Body (markdown)** — the original single markdown field, used only when
   there are no Content blocks. Existing posts keep rendering through it.

`src/pages/blog/[...slug].astro` renders the blocks when present and falls back
to `<Content>` otherwise, so the builder is opt-in per post.

### Why it exists

`widget: markdown` is a single markdown **string**. Components inserted with
`registerEditorComponent` are shortcodes inside that text, so there is no block
to grab — **the markdown widget has no drag-and-drop reordering**. The `list`
widget is the only Decap widget with reordering, and `types:` lets each item be
a different kind of block.

### What is native Decap vs. what is custom

Native, zero code — the whole editing experience comes from configuration:

| Feature | Source |
| --- | --- |
| `widget: list` | Built-in widget |
| Drag-to-reorder handles | Built-in list behaviour |
| `types:` — different block kinds in one list | Built-in ("typed lists") |
| `＋ Add` menu, `summary:` on collapsed items | Built-in |
| Nested lists (the `cells` of Columns/Grid) | Built-in |
| YAML serialisation into frontmatter | Built-in |

Custom — everything that turns stored YAML into pixels:

| File | Job |
| --- | --- |
| `src/components/ContentBlocks.astro` | block → Astro component, for the site |
| `src/lib/render-markdown.ts` | block prose lives in frontmatter, so it needs its own markdown pass |
| `contentBlock` in `src/content.config.ts` | Zod discriminated union so Astro can type the data |
| `renderBlock()` in `public/admin/preview-templates.js` | block → DOM, for the editor pane |

### The finding

**Decap gives you the authoring UI for free and renders nothing.** Every block
type costs *two* implementations — one for the site, one for the preview — and
they can silently drift.

Keystatic makes the same trade in different clothes: `repeating`/`wrapper` hand
you the editing structure, but you still write the Astro component *and* the
React `ContentView`. Same two implementations.

So this is not a Decap weakness. It is inherent to any headless CMS: the CMS
owns the form, you own the rendering — twice, because the preview is a different
runtime from the site. Only a coupled CMS like WordPress escapes it, because the
theme renders both — which is the coupling this evaluation is trying to leave.

Where the two genuinely differ is **cost per block**: Decap's is config plus two
renderers; Keystatic's is a schema plus two renderers, but with round-trip
safety Decap does not offer.

### Gotchas

- **Block prose is markdown, not MDX.** A `<Badge />` typed into a Text block is
  passed through as raw HTML and dropped by the browser — it does not become the
  component. Inline components only work in the markdown **body** path.
- Decap's `field:` (singular) stores a list of **scalars**; `fields:` (plural)
  stores objects. The `cells` lists use `field:`, so each cell is the markdown
  string itself — the Zod schema and both renderers must match that shape.

## Preview pane

`public/admin/preview-templates.js` registers a `registerPreviewTemplate` for the
blog collection that reproduces the **real** layout DOM (`<main><article
class="prose">…`) and loads the **real compiled site CSS** via
`registerPreviewStyle`. The preview therefore tracks the site automatically —
change `global.css`, rebuild, and the editor follows, with nothing to keep in
sync. (Pattern ported from the Marketing-Reveal project.)

It also carries over `fromMediaStore()`, which resolves an uploaded-but-not-yet-
committed image to its `blob:` URL. Decap's own `getAsset()` returns
`/`-prefixed paths verbatim instead of resolving the upload, so hero images
would otherwise show broken until commit.

Preview runs in Decap's **iframe** (the default). Frameless would inject 100 kB
of site CSS into the admin UI itself. The Ignite UI custom elements are carried
into that iframe by the injector in `public/admin/index.html` — there is no
official Decap API for getting script definitions into the preview document,
only for CSS.

**No `igc-*` colours are pinned anywhere.** `configureTheme('bootstrap', 'light')`
in `src/admin-preview/igc-preview-entry.js` ships each component's own compiled
theme. If an Ignite UI element looks wrong in the preview, fix the theme setup —
do not hardcode a colour.

## Collections

| Collection | Folder | Notes |
| --- | --- | --- |
| `blog` | `src/content/blog` | Content blocks + markdown fallback, `section` select, `tags` |
| `whitepapers` | `src/content/whitepapers` | `widget: file` for the PDF, `gated` flag, `topic` select |
| `pages` | `src/content/pages` | Standalone marketing pages — no date/author/section |

`section` is a **select**, not free text: the blog index builds its category
filter from it, and free text meant every author invented a new category. The
index derives its pills from the values actually present, so a retired option
still resolves.

> Whitepapers and Pages are authorable but not yet rendered — there are no
> Astro routes for them.

## Run it (local, no auth)

```bash
npm install

# Terminal 1 — the local Git proxy so the CMS can write to your file system
npm run cms:proxy

# Terminal 2 — the Astro site
npm run dev
```

- Site: http://localhost:4321
- CMS Admin UI: http://localhost:4321/admin/

Insert components from the rich-text toolbar (the "+" / "Add component" menu),
save — Decap writes an `.mdx` file to `src/content/blog/`. Or use **Content
blocks** above the body and drag them into order.

> Decap fetches `config.yml` **once** at page load. After changing it,
> hard-reload `/admin/` or the editor keeps showing the old fields.

### Regenerating the admin bundles

Two generated artefacts under `public/admin/` are **not** rebuilt by `astro dev`:

```bash
# Ignite UI web components + theme palette for the preview
#   -> public/admin/igc-preview.js + igc-preview.css
npm run build:preview

# The compiled site CSS the preview pane is styled with
#   -> public/admin/site-preview.css   (reads dist/, so build first)
npm run build && npm run build:preview-css
```

Re-run `build:preview-css` whenever `global.css` changes, or the preview will
drift from the site.

> `npm run build:preview` swallows esbuild's error output — a failure surfaces
> as a bare Node stack trace with `stdout: null`. To see the real diagnostic,
> run the binary directly:
> `./node_modules/@esbuild/win32-x64/esbuild.exe src/admin-preview/igc-preview-entry.js --bundle --format=iife --minify --outfile=public/admin/igc-preview.js`

## GitHub + PR + staging workflow

Switch `backend` in `public/admin/config.yml` to your Git provider (e.g. GitHub
with an OAuth app). `publish_mode: editorial_workflow` then creates a PR per entry.
Editors approve/publish in the CMS; a GitHub Action can auto-merge those PRs into
`staging` and a second workflow deploys the staging site.

## SEO metadata

The `seo` object field (title, description, ogImage, noindex) is written to
frontmatter and read by `src/pages/blog/[...slug].astro`.

## Caveats

- Decap's markdown editor stores custom components as raw MDX text via the
  `registerEditorComponent` round-trip. It works, but the authoring experience
  for component-heavy content is weaker than Keystatic — and there is **no
  reordering** in that field (see [Content blocks](#content-blocks-the-block-builder)).
- Because the markdown widget passes raw MDX straight through, `Columns`/`Grid`
  can also be hand-written as tags in the body with no editor component at all.
  Cheap, but with no guardrails: nothing validates the attributes. The block
  builder is the better path.
- A component ends up implemented **twice** — once as an Astro component for the
  site, once as `toPreview`/`renderBlock` DOM for the admin. They can diverge
  silently. `igniteui-astro-components` renders the published page only; it
  plays no part in the preview pane.
