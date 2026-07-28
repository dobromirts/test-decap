# Decap CMS + Astro POC

A proof of concept: the **Git-based Decap CMS** managing an Astro blog that mixes
custom Astro components and **Ignite UI web components**.

> For a file-by-file reference, see [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md).
> For how the pieces fit together (data flow, the CMS/site duality, build
> order), see [ARCHITECTURE.md](./ARCHITECTURE.md).

## Why Decap

- Mature, free, YAML-configured, works as a static SPA (no build step for the CMS).
- **In-CMS publish flow.** With `publish_mode: editorial_workflow`, each entry is a
  draft → in review → ready **Pull Request**, and editors click **Publish** inside
  the CMS UI - they never need to open GitHub or merge a PR manually.
- Custom components are supported via `CMS.registerEditorComponent` (see
  `public/admin/index.html`) - one manual registration per component, which is
  more work and clunkier than Keystatic's typed content components.

## Components in this demo

Custom components (mirrored from `igniteui-astro-components`):
`Badge`, `DocsAside`.

Ignite UI web components (`igniteui-webcomponents`), registered globally in
`BaseLayout.astro` so raw `<igc-*>` tags upgrade on load: `igc-badge` (via
`Badge`), `igc-rating`, `igc-button` (via `ProductCard`, or standalone),
`igc-card`.

## Content blocks (the block builder)

The blog collection has two authoring paths:

1. **Content blocks** - a `list` widget of typed blocks (Text, Image, Callout,
   Columns, Grid, Bento, CTA banner, plus Ignite UI Rating/Button/Card).
   Blocks are stored in **frontmatter** as YAML.
2. **Body (markdown)** - the original single markdown field, used when the
   entry has no Content blocks. Five of the six current posts render through
   this path; only `bento-layout-example.mdx` uses blocks.

Either path is optional - `content` and `body` are both non-required, and an
entry just needs one of the two to have real content.

`src/pages/blog/[...slug].astro` renders the blocks when present and falls back
to `<Content>` otherwise, so the builder is opt-in per post.

### Why it exists

`widget: markdown` is a single markdown **string**. Components inserted with
`registerEditorComponent` are shortcodes inside that text, so there is no block
to grab - **the markdown widget has no drag-and-drop reordering**. The `list`
widget is the only Decap widget with reordering, and `types:` lets each item be
a different kind of block.

### What is native Decap vs. what is custom

Native, zero code - the whole editing experience comes from configuration:

| Feature | Source |
| --- | --- |
| `widget: list` | Built-in widget |
| Drag-to-reorder handles | Built-in list behaviour |
| `types:` - different block kinds in one list | Built-in ("typed lists") |
| `＋ Add` menu, `summary:` on collapsed items | Built-in |
| Nested lists (the `cells` of Columns/Grid) | Built-in |
| YAML serialisation into frontmatter | Built-in |

Custom - everything that turns stored YAML into pixels:

| File | Job |
| --- | --- |
| `src/components/ContentBlocks.astro` | block → Astro component, for the site |
| `src/lib/render-markdown.ts` | block prose lives in frontmatter, so it needs its own markdown pass |
| `contentBlock` in `src/content.config.ts` | Zod discriminated union so Astro can type the data |
| `renderBlock()` in `public/admin/preview-templates.js` | block → DOM, for the editor pane |

### The finding

**Decap gives you the authoring UI for free and renders nothing.** Every block
type costs *two* implementations - one for the site, one for the preview - and
they can silently drift.

Keystatic makes the same trade in different clothes: `repeating`/`wrapper` hand
you the editing structure, but you still write the Astro component *and* the
React `ContentView`. Same two implementations.

So this is not a Decap weakness. It is inherent to any headless CMS: the CMS
owns the form, you own the rendering - twice, because the preview is a different
runtime from the site. Only a coupled CMS like WordPress escapes it, because the
theme renders both - which is the coupling this evaluation is trying to leave.

Where the two genuinely differ is **cost per block**: Decap's is config plus two
renderers; Keystatic's is a schema plus two renderers, but with round-trip
safety Decap does not offer.

### Gotchas

- **Block prose is markdown, not MDX.** A `<Badge />` typed into a Text block is
  passed through as raw HTML and dropped by the browser - it does not become the
  component. Inline components only work in the markdown **body** path.
- Decap's `field:` (singular) stores a list of **scalars**; `fields:` (plural)
  stores objects. The `cells` lists use `field:`, so each cell is the markdown
  string itself - the Zod schema and both renderers must match that shape.

## Preview pane

`public/admin/preview-templates.js` registers a `registerPreviewTemplate` for the
blog collection that reproduces the **real** layout DOM (`<main><article
class="prose">…`) and loads the **real compiled site CSS** via
`registerPreviewStyle`. The preview therefore tracks the site automatically -
change `global.css`, rebuild, and the editor follows, with nothing to keep in
sync. (Pattern ported from the Marketing-Reveal project.)

It also carries over `fromMediaStore()`, which resolves an uploaded-but-not-yet-
committed image to its `blob:` URL. Decap's own `getAsset()` returns
`/`-prefixed paths verbatim instead of resolving the upload, so hero images
would otherwise show broken until commit.

Preview runs in Decap's **iframe** (the default). Frameless would inject 100 kB
of site CSS into the admin UI itself. The Ignite UI custom elements are carried
into that iframe by the injector in `public/admin/index.html` - there is no
official Decap API for getting script definitions into the preview document,
only for CSS.

**No `igc-*` colours are pinned anywhere.** `configureTheme('material', 'light')`
in `src/admin-preview/igc-preview-entry.js` ships each component's own compiled
theme. If an Ignite UI element looks wrong in the preview, fix the theme setup -
do not hardcode a colour.

The preview also reproduces, independently of the real page's Astro
rendering: the post hero's author avatar (a small hard-coded name→Gravatar
map, mirrored from `src/lib/blog.ts`), a working table of contents (built by
re-slugifying headings client-side with a JS port of the same
github-slugger-style algorithm the real site uses), wrapped/scrollable
markdown tables, and real Shiki-highlighted code blocks with a working "Copy"
button (Shiki loaded async from a CDN; `marked`'s plain code-fence output is
swapped for the highlighted HTML once it's ready). All of this DOM injection
is done by polling (`MutationObserver` + `setInterval`), not React refs -
refs don't reliably fire on preview nodes in this setup, the same reason
`index.html`'s Ignite-UI-custom-element injector already used polling before
any of this was added.

## Collections

| Collection | Folder | Notes |
| --- | --- | --- |
| `blog` | `src/content/blog` | Content blocks + markdown fallback, `section` select, `tags` |
| `whitepapers` | `src/content/whitepapers` | `widget: file` for the PDF, `gated` flag, `topic` select |
| `pages` | `src/content/pages` | Standalone marketing pages - no date/author/section |

`section` is a **select**, not free text: the blog index builds its category
filter from it, and free text meant every author invented a new category. The
index derives its pills from the values actually present, so a retired option
still resolves.

> Whitepapers and Pages are authorable but not yet rendered - there are no
> Astro routes for them.

## Blog index, categories, and tags

The blog index (`src/pages/blog/[...page].astro`) mirrors
infragistics.com/blogs: a featured lead post + a categories sidebar share the
first row, then a paginated 3-up card grid. `src/pages/blog/category/[section]/[...page].astro`
and `.../tag/[tag]/[...page].astro` render the same layout filtered to one
section/tag - all three routes share one component, `BlogArchive.astro`, so
there's a single place that owns the featured/sidebar/grid/pagination
arrangement. Section and tag values are grouped by their **slug**, not their
raw string, so hand-authored casing differences (`Angular` vs `angular`)
merge into one archive page instead of silently generating two.

Each post page's table of contents is sourced from whichever authoring path
the post uses: Astro's own heading extraction for a plain MDX body, or
`src/lib/content-headings.ts` for content-block posts (whose prose lives in
frontmatter, so Astro's body-based extraction finds nothing there) - see
[ARCHITECTURE.md](./ARCHITECTURE.md#the-two-authoring-paths-and-how-the-site-picks-one).

## Run it (local, no auth)

```bash
npm install

# Terminal 1 - the local Git proxy so the CMS can write to your file system
npm run cms:proxy

# Terminal 2 - the Astro site
npm run dev
```

- Site: http://localhost:4321
- CMS Admin UI: http://localhost:4321/admin/

Insert components from the rich-text toolbar (the "+" / "Add component" menu),
save - Decap writes an `.mdx` file to `src/content/blog/`. A new post's
**Content blocks** field is deliberately empty (not pre-seeded) - the plain
**Body (markdown)** field below it is the default authoring path, matching
every imported post; use **＋ Add** on Content blocks yourself if you
specifically want the drag-to-reorder builder for that post.

Run `npm run check` (`astro check`) any time to type-check the project -
it's not wired into the build yet, so a type error won't fail `npm run
build`/the Netlify deploy on its own.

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

> `npm run build:preview` swallows esbuild's error output - a failure surfaces
> as a bare Node stack trace with `stdout: null`. To see the real diagnostic,
> run the binary directly:
> `./node_modules/@esbuild/win32-x64/esbuild.exe src/admin-preview/igc-preview-entry.js --bundle --format=iife --minify --outfile=public/admin/igc-preview.js`

**Before deploying anywhere that doesn't run these steps itself**, regenerate
and commit the three files: `npm run build:preview`, then `npm run build &&
npm run build:preview-css`. `public/admin/igc-preview.js`/`.css` and
`public/admin/site-preview.css` are committed, generated artefacts - a host
serving this repo as static files needs them already present in git, since
nothing on that host will build them for you. `netlify.toml` already chains
all three steps in the correct order as its build command, so this only
matters for a deploy path that doesn't run `npm run build` itself.

## GitHub + PR + staging workflow

`public/admin/config.yml` points `backend` at GitHub (`repo:
dobromirts/test-decap`, `branch: staging`) - on the deployed site, sign-in
goes through Netlify's built-in GitHub OAuth provider (a different host needs
its own way to complete that OAuth handshake - GitHub Pages, for instance,
can't run the callback itself, since it only serves static files).
`publish_mode: editorial_workflow` means every save gets its own
`cms/blog/<slug>` branch (Decap's fixed, non-configurable naming) and a draft
→ review → publish Pull Request **against `staging`, never `main` directly**;
editors approve and publish from inside the CMS UI. Clicking **Publish**
merges that PR into `staging` and deletes the branch - no GitHub Action
needed for that part, it's native Decap behavior once `backend.branch` points
at `staging` instead of `main`.

Promoting `staging` to production is a **separate, manually-opened
`staging -> main` PR**, outside Decap entirely - nothing automates this today
(same pattern the Marketing-Reveal project uses for its own staging → main
promotion). Two things this *doesn't* enforce, which are GitHub repo settings
rather than anything in this codebase:

- **Branch protection on `main`** - this config stops *Decap* from ever
  targeting `main`, but doesn't stop a human from pushing/PR-ing into it
  directly. Add a required-PR branch protection rule on GitHub if you want
  that actually enforced.
- **A Netlify branch-deploy for `staging`** - without one, a merged PR has no
  live preview URL to review against before promoting to `main`.

`commit_messages` in the same `backend:` block gives every Decap-created
commit a clean, greppable format (`content(blog): <slug> - create/update/delete`,
`media: upload/delete <path>`) instead of Decap's noisy default - but only for
saves that actually go through the GitHub backend. The `local_backend` proxy
path (below) makes no git commit at all, so this has nothing to apply to
there.

## SEO metadata

The `seo` object field (title, description, ogImage, noindex) is written to
frontmatter and read by `src/pages/blog/[...slug].astro`.

## Caveats

- Decap's markdown editor stores custom components as raw MDX text via the
  `registerEditorComponent` round-trip. It works, but the authoring experience
  for component-heavy content is weaker than Keystatic - and there is **no
  reordering** in that field (see [Content blocks](#content-blocks-the-block-builder)).
- Because the markdown widget passes raw MDX straight through, `Columns`/`Grid`
  can also be hand-written as tags in the body with no editor component at all.
  Cheap, but with no guardrails: nothing validates the attributes. The block
  builder is the better path.
- A component ends up implemented **twice** - once as an Astro component for the
  site, once as `toPreview`/`renderBlock` DOM for the admin. They can diverge
  silently. `igniteui-astro-components` renders the published page only; it
  plays no part in the preview pane.
- Decap's markdown widget (the `body` field) is built on Slate, and Slate has
  a real, reproduced history in this project of throwing `React #130` on save
  for some existing content - the markdown → Slate AST → markdown round-trip
  hit a node it couldn't serialize. The field was forced into `modes: ['raw']`
  (a plain textarea, bypassing that round-trip entirely) as the fix; it's
  since been switched back to try Decap's default WYSIWYG mode, on the
  reasoning that the *other* historical crash (the default preview pane
  calling `widgetFor('body')` through that same Slate value) no longer
  applies now that the custom `BlogPreview` template renders `body` as a
  plain string via `marked` instead. If default mode throws that same error
  again on save, put `modes: ['raw']` back - it's not worth re-debugging
  Slate's internals to keep WYSIWYG editing.
- The `body` field also has a save-blocking `pattern` (Decap's per-field regex
  validator) rejecting two constructs that are always wrong here: an HTML
  comment (MDX has no `<!-- -->` syntax at all, and this fails the site
  *build*, not just the CMS save, with a much less clear error) and a
  markdown image with a relative path (this project's images must resolve to
  `/uploads/...` or a full URL - a relative path can never resolve and just
  404s on the live page). Both are things `import.js`/`import-blog.mjs`
  already strip/rewrite automatically; the pattern exists for content pasted
  directly into the field, bypassing the importer.
