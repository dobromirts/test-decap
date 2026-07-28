#!/usr/bin/env node
// Import an article into the blog collection - from a colocated folder or a
// single standalone file.
//
//   node scripts/import-blog.mjs [--blocks] <path-to-folder-or-file>
//
// Default output is a PLAIN, single-body `.mdx` file (the same shape as the
// original hand-authored posts) - one continuous, easily-reviewed/editable
// body field, matching every other post in this collection.
//
// MDX compiles the body as JSX, which - unlike HTML - requires void elements
// to self-close: an un-self-closed `<img>`/`<br>` is a hard PARSE error that
// fails the ENTIRE site build, not just this one post (confirmed directly
// against @mdx-js/mdx), and a stray `{`/`}` in plain prose is read as a JS
// expression delimiter for the same reason. So before writing the body, this
// importer makes the legacy HTML JSX-safe: void elements (including <img>)
// are self-closed, and a stray brace outside code spans is escaped - see
// makeJsxSafe/escapeStrayBraces below. Deliberately NOT using Astro's
// <Image>/astro:assets here: doing so requires an image.remotePatterns
// allowlist, which (confirmed by testing directly) makes Astro try to fetch
// EVERY matching markdown image at build time to read its dimensions -
// including legacy Infragistics-domain paths from a decommissioned CMS
// platform that no longer resolve, which fails the whole build the exact
// same way an unclosed tag would. Plain <img /> has no such risk.
//
// A raw HTML <table> (as opposed to markdown-table syntax, which the `table`
// MDX-component override already wraps) doesn't go through that override at
// all - confirmed directly: only the markdown-compiled `<table>` got
// `.igd-table-wrap`, a raw one right next to it in the same post didn't - so
// this importer wraps it manually; see wrapRawHtmlTables below.
//
// Pass `--blocks` to get the OLDER behavior instead: the body is split into
// `content:` blocks (drag-to-reorder in Decap, one card per image/section)
// with an empty MDX body - content lives in frontmatter instead, rendered via
// ContentBlocks.astro/renderMarkdown, so none of the JSX-safety concerns
// above apply to that path at all. Worth it only for a post someone will
// actually restructure in the block editor - for a bulk, as-is import of
// already-published legacy content, the granularity mostly adds review
// overhead (see PROJECT_STRUCTURE.md/ARCHITECTURE.md for the two authoring
// paths this mirrors).
//
// Two source shapes are supported:
//   - A folder (as authored elsewhere): <folder>/<name>.md + <folder>/assets/*.png
//     (searched recursively). Every image under the folder is relocated.
//   - A single .md/.mdx file (e.g. one of many flat files exported from
//     another CMS/blog into one shared directory): no local asset scanning -
//     the containing directory is NOT assumed to belong to this one article,
//     so every image reference must already be a real URL or a root-relative
//     legacy path (see resolveImageUrl below).
//
// Two frontmatter dialects are understood and normalized to the same schema:
//   - This project's own authoring shape (meta_description, focus_keywords, …).
//   - A WordPress-export shape: flat `date`/`modified`/`excerpt`/`featuredImage`
//     plus a nested `seo: { title, description, focusKeyword, ogImage,
//     primaryCategory }` object. `seo.canonical` is intentionally NOT carried
//     over - every post here uses a self-referencing canonical (computed in
//     BaseLayout.astro), including ones that also exist on the production
//     WordPress blog, and this import keeps that same convention.
//
// Produces the same on-disk shape the Decap CMS uses, so imported posts are
// also editable in the admin:
//   src/content/blog/<slug>.mdx         normalized frontmatter + body
//   public/uploads/<slug>/*.png         relocated images, referenced as /uploads/<slug>/…
//
// Transforms: relocate + rewrite image paths (including qualifying legacy
// root-relative WordPress media paths with the production origin), strip HTML
// comments, drop the duplicate leading H1, promote the first image to
// heroImage, map the article's SEO fields into the `seo` block, and normalize
// the incoming frontmatter (both dialects) to the collection schema.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

function fail(msg) {
  console.error('✗ ' + msg);
  process.exit(1);
}

const DEFAULT_IMAGE = 'https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg';
// Some source dialects (the legacy WordPress export) reference media by a
// root-relative path with no local copy alongside the article at all - e.g.
// `/community/cfs-filesystemfile/...`. Those paths are still live on the
// production site, so they're qualified with this origin rather than treated
// as broken/missing.
const PROD_ORIGIN = 'https://www.infragistics.com';
const IMG_RE = /\.(png|jpe?g|gif|svg|webp|avif)$/i;

// Find the first markdown file in the folder tree (top level first, then nested).
function findMarkdown(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const md = entries.find((e) => e.isFile() && /\.mdx?$/i.test(e.name));
  if (md) return path.join(dir, md.name);
  for (const e of entries) {
    if (e.isDirectory()) {
      const found = findMarkdown(path.join(dir, e.name));
      if (found) return found;
    }
  }
  return null;
}

// Collect every image file in the folder tree, keyed by basename.
function collectImages(dir, map = new Map()) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collectImages(full, map);
    else if (IMG_RE.test(e.name)) map.set(e.name, full);
  }
  return map;
}

// Lowercase keys and turn spaces into underscores, so `Title`, `Meta description`
// and `meta_description` all normalize to the same key.
function normKeys(obj) {
  const out = {};
  for (const k of Object.keys(obj || {})) out[k.toLowerCase().replace(/\s+/g, '_')] = obj[k];
  return out;
}

// The WordPress-export dialect stores title/excerpt/etc. HTML-entity-encoded
// (a raw `post_title` column value, e.g. `Enabled &amp; Disabled`) - decoded
// here so the schema holds the actual character once; Astro's own HTML
// escaping re-encodes it exactly once at render time. Left undecoded, a `&`
// in a title renders as the double-escaped `&amp;amp;`.
const ENTITY_MAP = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(str) {
  if (typeof str !== 'string') return str;
  return str.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, ent) => {
    if (ent[0] === '#') {
      const code = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    const key = ent.toLowerCase();
    return key in ENTITY_MAP ? ENTITY_MAP[key] : m;
  });
}
// Recurses into the whole parsed-frontmatter object (nested `seo: {...}`
// included) rather than patching each field the importer happens to read, so
// no field is missed by only decoding a hand-picked list.
function decodeEntitiesDeep(value) {
  if (typeof value === 'string') return decodeEntities(value);
  if (Array.isArray(value)) return value.map(decodeEntitiesDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value)) out[k] = decodeEntitiesDeep(value[k]);
    return out;
  }
  return value;
}

// Lenient line-based frontmatter parser for blocks that aren't valid YAML
// (e.g. a `_Excerpt:` whose value contains its own `: `). Splits each line on
// the FIRST colon; a `[a, b]` value becomes an array.
function looseFrontmatter(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9 _-]+?)\s*:\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    out[m[1]] = v;
  }
  return out;
}

// A non-usable image reference - a bracketed/UPPER_SNAKE placeholder or a
// *_URL / *_PENDING token - which becomes the default image.
function isPlaceholderUrl(u) {
  u = String(u || '').trim();
  return !u || /^\[.*\]$/.test(u) || /^[A-Z0-9_]+$/.test(u) || /_(url|pending)\b/i.test(u);
}

// Split a comma-separated string into a trimmed array.
const csv = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

// Parse a STRUCTURED_RELEASE_METADATA comment block into a flat key/value map.
// Returns null when the block is absent (e.g. a non-release article).
function parseReleaseBlock(text) {
  const m = text.match(/STRUCTURED_RELEASE_METADATA\s*([\s\S]*?)\s*END_METADATA/);
  if (!m) return null;
  const kv = {};
  for (const line of m[1].split(/\r?\n/)) {
    const mm = line.match(/^\s*([a-z_]+)\s*:\s*(.*)$/i);
    if (mm) kv[mm[1].trim()] = mm[2].trim();
  }
  const arr = (v) =>
    v && v.trim() && v.trim() !== '[]'
      ? v.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean)
      : [];
  // `version: X (release line Y)` → keep just the version for softwareVersion.
  let version = kv.version || undefined;
  const rl = version && version.match(/^(.*?)\s*\(release line\s*.*?\)\s*$/i);
  if (rl) version = rl[1].trim();
  return {
    product: kv.product || undefined,
    version,
    releaseDate: kv.release_date || undefined,
    changelogUrl: kv.changelog_url || undefined,
    docsUrl: kv.docs_url || undefined,
    minFrameworkVersion: kv.min_framework_version || undefined,
    newComponents: arr(kv.new_components),
    newFeatures: arr(kv.new_features),
    tags: arr(kv.tags),
  };
}

// Build a self-contained schema.org SoftwareApplication JSON-LD string from a
// parsed release block (mirrors softwareApplication() in lib/release-metadata.ts).
// Returns undefined when there is no meaningful release data.
function toSoftwareApplicationJsonLd(r) {
  if (!r || !r.product) return undefined;
  const features = [...(r.newFeatures || []), ...(r.newComponents || [])];
  const node = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: r.product,
    softwareVersion: r.version,
    datePublished: r.releaseDate,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Cross-platform',
    url: r.docsUrl,
    releaseNotes: r.changelogUrl,
    softwareRequirements: r.minFrameworkVersion,
    featureList: features.length ? features : undefined,
    keywords: r.tags && r.tags.length ? r.tags.join(', ') : undefined,
  };
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) delete node[k];
  }
  return JSON.stringify(node, null, 2);
}

// Map the incoming article's SEO fields into the collection's `seo` object
// (title / description / ogImage / keywords / structuredData / noindex). Returns
// undefined when nothing meaningful was provided, so a bare `seo:` block is
// never written. `structuredData` is the JSON-LD string built from the release.
// Cap a description at ~160 chars on a word boundary (SEO meta length).
function seoDesc(s) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length <= 160 ? s : s.slice(0, 160).replace(/\s+\S*$/, '') + '…';
}

// Build a COMPLETE seo object - every field populated from the article's own
// data, falling back to the resolved title/description/hero/tags. So an imported
// post always carries a full SEO set (title, description, ogImage, keywords)
// plus structuredData JSON-LD when the article has release metadata.
// `resolved` = { title, description, ogImage, keywords[] } computed for the post.
function buildSeo(data, structuredData, resolved) {
  // The WordPress-export dialect nests everything under a single `seo:`
  // object instead of flat `seo_title`/`meta_description`/… keys - normKeys()
  // only lowercases the TOP level, so this object's own keys (title,
  // description, focusKeyword, ogImage, primaryCategory, canonical) survive
  // exactly as authored. `canonical` is intentionally not read here: every
  // post in this project (including ones that also exist on the production
  // WordPress blog) uses a self-referencing canonical, computed in
  // BaseLayout.astro, and this import keeps that same convention rather than
  // introducing a one-off cross-domain override.
  const seoBlock = data.seo || {};
  const flatKw = csv(data.focus_keywords);
  const nestedKw = seoBlock.focusKeyword || seoBlock.focus_keyword;
  const kw = flatKw.length ? flatKw : nestedKw ? [nestedKw] : [];
  const seo = {
    title: data.seo_title || data.meta_title || seoBlock.title || resolved.title,
    description: seoDesc(
      data.meta_description || data.seo_description || seoBlock.description || resolved.description,
    ),
    ogImage: resolveImageUrl(data.og_image || data.social_image || seoBlock.ogImage) || resolved.ogImage,
    keywords: kw.length ? kw : resolved.keywords || [],
    structuredData: structuredData || undefined,
    noindex:
      data.noindex === true ||
      String(data.noindex).toLowerCase() === 'true' ||
      seoBlock.noindex === true,
  };
  for (const k of Object.keys(seo)) {
    const v = seo[k];
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete seo[k];
  }
  return seo;
}

const argv = process.argv.slice(2);
const useBlocks = argv.includes('--blocks');
const src = argv.find((a) => !a.startsWith('--'));
if (!src) fail('Usage: node scripts/import-blog.mjs [--blocks] <path-to-article-folder-or-file>');
const argPath = path.resolve(src);
if (!fs.existsSync(argPath)) fail(`Not found: ${argPath}`);

// A single file is one article with no colocated assets folder (e.g. a batch
// export where many articles' .md files sit flat in one shared directory -
// treating that shared directory itself as "this article's asset folder"
// would scan and relocate every other article's images too). A folder is the
// original per-article shape: the .md plus its own assets/ subfolder.
const isFile = fs.statSync(argPath).isFile();
const srcDir = isFile ? path.dirname(argPath) : argPath;
const mdPath = isFile ? argPath : findMarkdown(argPath);
if (!mdPath) fail(`No .md/.mdx file found under ${argPath}`);
const raw = fs.readFileSync(mdPath, 'utf8');

// Split frontmatter / body. Frontmatter is optional; keys are normalized so
// `Title` / `Meta description` / `_Excerpt` are read the same as lowercase.
const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
let fmData = {};
if (fm) {
  try {
    fmData = yaml.load(fm[1]) || {};
  } catch (e) {
    fmData = looseFrontmatter(fm[1]); // not valid YAML - parse leniently
  }
}
const data = decodeEntitiesDeep(normKeys(fmData));
let body = decodeEntities(fm ? fm[2] : raw);

const slug = String(
  data.slug || (isFile ? path.basename(mdPath).replace(/\.mdx?$/i, '') : path.basename(srcDir)),
).trim();

// 1) Relocate EVERY image in the folder tree to public/uploads/<slug>/ (skipped
//    in single-file mode - see the isFile comment above), then resolve every
//    image reference (in the body AND in heroImage/featuredImage/seo.ogImage):
//    - real http(s) URLs (e.g. shields.io badges) are kept as-is,
//    - an already-relocated `/uploads/...` path (re-running the import) is kept,
//    - placeholders ([HERO_ASSET_URL], *_PENDING, …) become the default image,
//    - a relative/local path is matched to a copied image by basename,
//    - any other root-relative path (`/community/...`, `/blogs/wp-content/...`)
//      is a legacy media path with no local copy - qualified with PROD_ORIGIN
//      rather than lost, since it's still live in production,
//    - anything else falls back to the default image.
const images = isFile ? new Map() : collectImages(srcDir);
if (images.size) {
  const destAssets = path.join(ROOT, 'public', 'uploads', slug);
  fs.mkdirSync(destAssets, { recursive: true });
  for (const [name, full] of images) fs.copyFileSync(full, path.join(destAssets, name));
}
function resolveImageUrl(url) {
  url = String(url || '').trim();
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/uploads/')) return url;
  if (isPlaceholderUrl(url)) return DEFAULT_IMAGE;
  const base = url.split(/[\\/]/).pop();
  if (images.has(base)) return `/uploads/${slug}/${base}`;
  if (url.startsWith('/')) return PROD_ORIGIN + url;
  return DEFAULT_IMAGE;
}
body = body.replace(/(!\[[^\]]*\]\()\s*([^)\s]+)([^)]*\))/g, (m, pre, url, post) => pre + resolveImageUrl(url) + post);

// 2) Parse the STRUCTURED_RELEASE_METADATA block into JSON-LD BEFORE stripping
//    comments, then remove all HTML comments (the block must not render).
const structuredData = toSoftwareApplicationJsonLd(parseReleaseBlock(body));
body = body.replace(/<!--[\s\S]*?-->/g, '');

// 2b) Normalize raw HTML widgets some source dialects embed directly in the
// body:
// - A companion "expand/collapse" button some legacy tables ship with targets
//   client-side JS this project doesn't have (there's no matching script
//   anywhere in the site) - it would render as dead, unstyled chrome, so it's
//   dropped rather than carried over non-functional.
// - A raw <table>'s own wrapper div (e.g. a legacy Bootstrap
//   `table-responsive`/`mw-100` container) references a CSS framework that
//   isn't loaded here - unwrapped so the table is left bare here. Who wraps it
//   in THIS project's own `.igd-table-wrap` depends on --blocks (see the
//   table-wrap step near the end): in --blocks mode lib/render-markdown.ts
//   already does it at build time, so this importer leaves the table bare on
//   purpose; in the default plain-body mode nothing else will, so this
//   importer wraps it itself, below.
body = body.replace(/<button\b[^>]*\b(?:id|class)=["'][^"']*expand[^"']*["'][^>]*>[\s\S]*?<\/button>\s*/gi, '');
body = body.replace(/<div\b[^>]*>\s*(<table\b[\s\S]*?<\/table>)\s*<\/div>/gi, '$1');

// 3) Capture, then drop, a leading H1 - the layout renders the title as the
//    page H1. The captured text is a title fallback when frontmatter has none.
const leadingH1 = (body.match(/^\s*#\s+(.+?)\s*$/m) || [])[1];
body = body.replace(/^\s*#\s+.*(\r?\n)+/, '');

// 4) Promote the first image to heroImage, then remove it from the body.
// `featuredimage` is the WordPress-export dialect's key (normKeys lowercases
// `featuredImage`); it's a real, already-fully-qualified or legacy-relative
// URL rather than a local file, hence resolveImageUrl rather than a raw copy.
let heroImage = data.heroimage || data.hero_image || data.featuredimage || null;
if (heroImage) heroImage = resolveImageUrl(heroImage);
const firstImg = body.match(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/);
if (!heroImage && firstImg) {
  heroImage = firstImg[1]; // already resolved - the body rewrite above already ran
  body = body.replace(firstImg[0], '').replace(/^\s+/, '');
}

// 5) Derive a description from the first prose paragraph when none is given.
function firstParagraph(text) {
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const line = block.trim();
    if (!line || /^[#>\-*!`|]/.test(line) || line.startsWith('```')) continue;
    const clean = line
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links -> text
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length <= 200) return clean;
    // Cut on a word boundary and add an ellipsis.
    return clean.slice(0, 200).replace(/\s+\S*$/, '') + '…';
  }
  return undefined;
}

// Plain-body mode only (see header comment): wrap any raw HTML <table> left
// bare by the widget-cleanup step above in this project's own
// `.igd-table-wrap` - confirmed directly that the `table` MDX-component
// override does NOT catch this (only a markdown-syntax table compiles to a
// form the override sees; a literal <table> typed straight into the body
// passes through untouched). Mirrors lib/render-markdown.ts's fix for the
// same concern in the content-block pipeline, but this call site never
// re-runs over its own output, so it doesn't need that fix's idempotency
// guard.
function wrapRawHtmlTables(text) {
  return text.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (m) => `<div class="igd-table-wrap">${m}</div>`);
}

// Plain-body mode only: MDX requires void elements to self-close (<img>,
// <br>, <hr>) - confirmed directly against @mdx-js/mdx that an un-self-closed
// one is a hard parse error, failing the whole site build. Deliberately does
// NOT upgrade <img> to Astro's <Image> component - see header comment for why
// (a build-time fetch for a legacy image's dimensions can fail even on an
// Infragistics-owned domain, since old CMS-platform paths can 404 same as any
// third-party link).
function makeJsxSafe(text) {
  text = text.replace(/<br\s*>/gi, '<br />').replace(/<hr\s*>/gi, '<hr />');
  return text.replace(/<img\b([^>]*)>/gi, (full, attrs) =>
    /\/\s*$/.test(attrs) ? full : `<img${attrs.replace(/\s*$/, '')} />`,
  );
}

// Plain-body mode only: MDX reads a stray `{`/`}` in plain prose as a JS
// expression delimiter, which can fail the build the same way an unclosed
// tag does. Fenced (```) and inline (`) code spans are exempt - MDX treats
// their contents as a literal string, not JSX - so the text is split on
// those (keeping the delimiters via the capturing group) and only the
// non-code segments (the even indices) are escaped, using HTML entities so
// the character still displays correctly rather than vanishing.
function escapeStrayBraces(text) {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => (i % 2 === 0 ? part.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;') : part))
    .join('');
}

// Split the body markdown into content blocks so imported posts are fully
// drag-drop: a standalone image line becomes its own `image` block; the prose
// between images becomes `text` blocks, one per `##` (H2) section.
function splitIntoBlocks(md) {
  const blocks = [];
  let buf = [];
  const flushText = () => {
    const text = buf.join('\n').trim();
    buf = [];
    if (!text) return;
    for (const seg of text.split(/\n(?=## )/)) {
      // Drop lone horizontal-rule lines (`---`) left between template sections.
      const s = seg.replace(/^\s*-{3,}\s*$/gm, '').trim();
      if (s) blocks.push({ type: 'text', body: s });
    }
  };
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)[^)]*\)\s*$/);
    if (m) {
      flushText();
      blocks.push({ type: 'image', image: m[2], alt: m[1] || '' });
    } else {
      buf.push(line);
    }
  }
  flushText();
  return blocks;
}

// 6) Break the body into content blocks (text sections + separate image
//    blocks) - only in --blocks mode; the default plain-body mode keeps the
//    body as one continuous field (see the header comment for why).
const content = useBlocks ? splitIntoBlocks(body) : [];

// 7) Normalize frontmatter to the collection schema.
// Excerpt/description: prefer meta description, then a frontmatter _Excerpt
// or excerpt (strip _Excerpt's surrounding italic underscores), then the
// first prose paragraph.
const excerptRaw = data._excerpt ?? data.excerpt;
const excerpt = excerptRaw ? String(excerptRaw).replace(/^_+|_+$/g, '').trim() : undefined;
const title = data.title || leadingH1 || slug;
const description = data.description || data.meta_description || excerpt || firstParagraph(body) || '';
const tags = Array.isArray(data.tags) ? data.tags : [];
const resolvedHero = heroImage || DEFAULT_IMAGE;
// `section`: an explicit `section` wins; the WordPress-export dialect carries
// its category as `seo.primaryCategory` instead (its top-level `categories`
// list is consistently empty in that export, so it's a fallback of last resort).
const section =
  data.section ||
  data.seo?.primaryCategory ||
  (Array.isArray(data.categories) && data.categories.find(Boolean)) ||
  'Uncategorized';
// `modified` (WordPress-export dialect) → updatedDate, so article:modified_time
// / og:updated_time reflect the post's real edit history instead of silently
// falling back to publishDate (see BaseLayout.astro's `modified` computation).
const updatedDate = data.modified || data.updateddate || undefined;

// 8) Plain-body mode: wrap raw HTML tables and make the body JSX-safe, now
// that description/excerpt derivation above is done reading the ORIGINAL body
// text (a wrapped table becomes a `<div class="igd-table-wrap">` line, which
// firstParagraph()'s skip-filter doesn't recognize as non-prose the way it
// recognizes a `|` table row).
if (!useBlocks) {
  body = wrapRawHtmlTables(body);
  body = makeJsxSafe(body);
  body = escapeStrayBraces(body);
}

const out = {
  title,
  description,
  publishDate: data.publishdate || data.date || undefined,
  updatedDate,
  draft: data.draft ?? (String(data.status || '').toLowerCase() === 'draft'),
  author: data.author || 'Infragistics',
  heroImage: heroImage || undefined,
  section,
  tags,
  content: content.length ? content : undefined,
  // Every SEO field is populated - title/description/ogImage/keywords fall
  // back to the post's own resolved values, so the block is never sparse.
  seo: buildSeo(data, structuredData, { title, description, ogImage: resolvedHero, keywords: tags }),
};
// Drop undefined keys for a clean file.
for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];

// noRefs: prevents js-yaml from emitting &anchor/*alias when two fields share
// the same array reference (e.g. seo.keywords falling back to `tags`).
const frontmatter = yaml
  .dump(out, { lineWidth: 100, quotingType: '"', forceQuotes: false, noRefs: true })
  .trimEnd();
// --blocks: body is empty - content lives in the `content` blocks, which the
// layout renders when present.
// Default: the JSX-safe processed body itself.
const finalDoc = useBlocks ? `---\n${frontmatter}\n---\n` : `---\n${frontmatter}\n---\n\n${body.trim()}\n`;

const destFile = path.join(ROOT, 'src', 'content', 'blog', `${slug}.mdx`);
fs.writeFileSync(destFile, finalDoc, 'utf8');

const imageCount = content.filter((b) => b.type === 'image').length;
console.log(`✓ Imported "${out.title}"`);
console.log(`  post:   src/content/blog/${slug}.mdx`);
console.log(`  images: ${images.size ? `public/uploads/${slug}/ (${images.size})` : '(none - no local assets to relocate)'}`);
console.log(`  hero:   ${out.heroImage || '(none)'}`);
console.log(
  useBlocks
    ? `  blocks: ${content.length} (${content.length - imageCount} text, ${imageCount} image)`
    : `  body:   plain (pass --blocks for the drag-drop block builder instead)`,
);
console.log(`  seo:    ${out.seo ? Object.keys(out.seo).join(', ') : '(none)'}`);