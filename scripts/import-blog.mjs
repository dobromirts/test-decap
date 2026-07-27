#!/usr/bin/env node
// Import a colocated article folder into the blog collection.
//
//   node scripts/import-blog.mjs <path-to-folder>
//
// Source folder shape (as authored elsewhere):
//   <folder>/<name>.md          frontmatter + body, images as ./assets/…
//   <folder>/assets/*.png
//
// Produces the same on-disk shape the Decap CMS uses, so imported posts are
// also editable in the admin:
//   src/content/blog/<slug>.mdx         normalized frontmatter + body
//   public/uploads/<slug>/*.png         relocated images, referenced as /uploads/<slug>/…
//
// Transforms: relocate + rewrite image paths, strip HTML comments, drop the
// duplicate leading H1, promote the first image to heroImage, map the article's
// SEO fields (meta_description, focus_keywords, …) into the `seo` block, and
// normalize the incoming frontmatter to the collection schema.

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

// A non-usable image reference — a bracketed/UPPER_SNAKE placeholder or a
// *_URL / *_PENDING token — which becomes the default image.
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

// Build a COMPLETE seo object — every field populated from the article's own
// data, falling back to the resolved title/description/hero/tags. So an imported
// post always carries a full SEO set (title, description, ogImage, keywords)
// plus structuredData JSON-LD when the article has release metadata.
// `resolved` = { title, description, ogImage, keywords[] } computed for the post.
function buildSeo(data, structuredData, resolved) {
  const kw = csv(data.focus_keywords);
  const seo = {
    title: data.seo_title || data.meta_title || resolved.title,
    description: seoDesc(data.meta_description || data.seo_description || resolved.description),
    ogImage: data.og_image || data.social_image || resolved.ogImage,
    keywords: kw.length ? kw : resolved.keywords || [],
    structuredData: structuredData || undefined,
    noindex: data.noindex === true || String(data.noindex).toLowerCase() === 'true',
  };
  for (const k of Object.keys(seo)) {
    const v = seo[k];
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete seo[k];
  }
  return seo;
}

const src = process.argv[2];
if (!src) fail('Usage: node scripts/import-blog.mjs <path-to-article-folder>');
const srcDir = path.resolve(src);
if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) fail(`Not a folder: ${srcDir}`);

// Locate the markdown file (searches nested folders too).
const mdPath = findMarkdown(srcDir);
if (!mdPath) fail(`No .md/.mdx file found under ${srcDir}`);
const raw = fs.readFileSync(mdPath, 'utf8');

// Split frontmatter / body. Frontmatter is optional; keys are normalized so
// `Title` / `Meta description` / `_Excerpt` are read the same as lowercase.
const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
let fmData = {};
if (fm) {
  try {
    fmData = yaml.load(fm[1]) || {};
  } catch (e) {
    fmData = looseFrontmatter(fm[1]); // not valid YAML — parse leniently
  }
}
const data = normKeys(fmData);
let body = fm ? fm[2] : raw;

const slug = String(data.slug || path.basename(srcDir)).trim();

// 1) Relocate EVERY image in the folder tree to public/uploads/<slug>/, then
//    rewrite each markdown image reference:
//    - real http(s) URLs (e.g. shields.io badges) are kept as-is,
//    - placeholders ([HERO_ASSET_URL], *_PENDING, …) become the default image,
//    - a relative/local path is matched to a copied image by basename, or the
//      default image when the referenced file isn't present.
const images = collectImages(srcDir);
if (images.size) {
  const destAssets = path.join(ROOT, 'public', 'uploads', slug);
  fs.mkdirSync(destAssets, { recursive: true });
  for (const [name, full] of images) fs.copyFileSync(full, path.join(destAssets, name));
}
body = body.replace(/(!\[[^\]]*\]\()\s*([^)\s]+)([^)]*\))/g, (m, pre, url, post) => {
  url = url.trim();
  if (/^https?:\/\//i.test(url)) return pre + url + post; // real URL — keep
  if (isPlaceholderUrl(url)) return pre + DEFAULT_IMAGE + post;
  const base = url.split(/[\\/]/).pop();
  return pre + (images.has(base) ? `/uploads/${slug}/${base}` : DEFAULT_IMAGE) + post;
});

// 2) Parse the STRUCTURED_RELEASE_METADATA block into JSON-LD BEFORE stripping
//    comments, then remove all HTML comments (the block must not render).
const structuredData = toSoftwareApplicationJsonLd(parseReleaseBlock(body));
body = body.replace(/<!--[\s\S]*?-->/g, '');

// 3) Capture, then drop, a leading H1 — the layout renders the title as the
//    page H1. The captured text is a title fallback when frontmatter has none.
const leadingH1 = (body.match(/^\s*#\s+(.+?)\s*$/m) || [])[1];
body = body.replace(/^\s*#\s+.*(\r?\n)+/, '');

// 4) Promote the first image to heroImage, then remove it from the body.
let heroImage = data.heroimage || data.hero_image || null;
const firstImg = body.match(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/);
if (!heroImage && firstImg) {
  heroImage = firstImg[1];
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

// 6) Break the body into content blocks (text sections + separate image blocks).
const content = splitIntoBlocks(body);

// 7) Normalize frontmatter to the collection schema.
// Excerpt/description: prefer meta description, then a frontmatter _Excerpt
// (strip its surrounding italic underscores), then the first prose paragraph.
const excerpt = data._excerpt ? String(data._excerpt).replace(/^_+|_+$/g, '').trim() : undefined;
const title = data.title || leadingH1 || slug;
const description = data.description || data.meta_description || excerpt || firstParagraph(body) || '';
const tags = Array.isArray(data.tags) ? data.tags : [];
const resolvedHero = heroImage || DEFAULT_IMAGE;

const out = {
  title,
  description,
  publishDate: data.publishdate || data.date || undefined,
  draft: data.draft ?? (String(data.status || '').toLowerCase() === 'draft'),
  author: data.author || 'Infragistics',
  heroImage: heroImage || undefined,
  section: data.section || 'Uncategorized',
  tags,
  content: content.length ? content : undefined,
  // Every SEO field is populated — title/description/ogImage/keywords fall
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
// The body is empty — content lives in the `content` blocks, which the layout
// renders when present. Keeps the .mdx body free of raw markdown and comments.
const finalDoc = `---\n${frontmatter}\n---\n`;

const destFile = path.join(ROOT, 'src', 'content', 'blog', `${slug}.mdx`);
fs.writeFileSync(destFile, finalDoc, 'utf8');

const imageCount = content.filter((b) => b.type === 'image').length;
console.log(`✓ Imported "${out.title}"`);
console.log(`  post:   src/content/blog/${slug}.mdx`);
console.log(`  images: public/uploads/${slug}/`);
console.log(`  hero:   ${out.heroImage || '(none)'}`);
console.log(`  blocks: ${content.length} (${content.length - imageCount} text, ${imageCount} image)`);
console.log(`  seo:    ${out.seo ? Object.keys(out.seo).join(', ') : '(none)'}`);