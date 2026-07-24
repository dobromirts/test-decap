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
function buildSeo(data, structuredData) {
  const seo = {
    title: data.seo_title || data.meta_title || undefined,
    description: data.meta_description || data.seo_description || undefined,
    ogImage: data.og_image || data.ogImage || data.social_image || undefined,
    keywords: csv(data.focus_keywords),
    structuredData: structuredData || undefined,
    noindex: data.noindex === true || String(data.noindex).toLowerCase() === 'true',
  };
  for (const k of Object.keys(seo)) {
    const v = seo[k];
    if (v === undefined || (Array.isArray(v) && v.length === 0)) delete seo[k];
  }
  // Only the default `noindex: false` left → nothing worth writing.
  const keys = Object.keys(seo);
  if (keys.length === 0 || (keys.length === 1 && keys[0] === 'noindex' && seo.noindex === false)) {
    return undefined;
  }
  return seo;
}

const src = process.argv[2];
if (!src) fail('Usage: node scripts/import-blog.mjs <path-to-article-folder>');
const srcDir = path.resolve(src);
if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) fail(`Not a folder: ${srcDir}`);

// Locate the single markdown file in the folder.
const mdName = fs.readdirSync(srcDir).find((f) => /\.mdx?$/i.test(f));
if (!mdName) fail(`No .md/.mdx file in ${srcDir}`);
const raw = fs.readFileSync(path.join(srcDir, mdName), 'utf8');

// Split frontmatter / body.
const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
if (!fm) fail('File has no frontmatter block');
const data = yaml.load(fm[1]) || {};
let body = fm[2];

const slug = String(data.slug || path.basename(srcDir)).trim();

// 1) Relocate images: <folder>/assets/* -> public/uploads/<slug>/*
const assetsDir = path.join(srcDir, 'assets');
if (fs.existsSync(assetsDir)) {
  const destAssets = path.join(ROOT, 'public', 'uploads', slug);
  fs.mkdirSync(destAssets, { recursive: true });
  for (const f of fs.readdirSync(assetsDir)) {
    fs.copyFileSync(path.join(assetsDir, f), path.join(destAssets, f));
  }
}
// Rewrite ./assets/x and assets/x -> /uploads/<slug>/x
body = body.replace(/\]\(\s*\.?\/?assets\//g, `](/uploads/${slug}/`);

// 2) Parse the STRUCTURED_RELEASE_METADATA block into JSON-LD BEFORE stripping
//    comments, then remove all HTML comments (the block must not render).
const structuredData = toSoftwareApplicationJsonLd(parseReleaseBlock(body));
body = body.replace(/<!--[\s\S]*?-->/g, '');

// 3) Drop a leading H1 — the layout renders the title as the page H1.
body = body.replace(/^\s*#\s+.*(\r?\n)+/, '');

// 4) Promote the first image to heroImage, then remove it from the body.
let heroImage = data.heroImage || null;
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
const out = {
  title: data.title,
  description: data.description || data.meta_description || firstParagraph(body),
  publishDate: data.publishDate || data.date || undefined,
  draft: data.draft ?? (String(data.status || '').toLowerCase() === 'draft'),
  author: data.author || 'Infragistics',
  heroImage: heroImage || undefined,
  section: data.section || 'Uncategorized',
  tags: Array.isArray(data.tags) ? data.tags : [],
  content: content.length ? content : undefined,
  seo: buildSeo(data, structuredData),
};
// Drop undefined keys for a clean file.
for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];

const frontmatter = yaml.dump(out, { lineWidth: 100, quotingType: '"', forceQuotes: false }).trimEnd();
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