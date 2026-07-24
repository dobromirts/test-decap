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
//   src/content/blog/<slug>.md          normalized frontmatter + body
//   public/uploads/<slug>/*.png         relocated images, referenced as /uploads/<slug>/…
//
// Transforms: relocate + rewrite image paths, strip HTML comments, drop the
// duplicate leading H1, promote the first image to heroImage, and normalize
// the incoming frontmatter to the collection schema.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

function fail(msg) {
  console.error('✗ ' + msg);
  process.exit(1);
}

// Parse a STRUCTURED_RELEASE_METADATA block into a ReleaseMetadata object
// (camelCase, matching src/lib/release-metadata.ts). Returns null if absent.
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
  // `version: X (release line Y)` → version X + releaseLine Y.
  let version = kv.version || undefined;
  let releaseLine;
  const rl = version && version.match(/^(.*?)\s*\(release line\s*(.*?)\)\s*$/i);
  if (rl) {
    version = rl[1].trim();
    releaseLine = rl[2].trim();
  }
  const bool = (v) => (v === 'true' ? true : v === 'false' ? false : undefined);
  const rel = {
    product: kv.product || undefined,
    version,
    releaseLine,
    releaseDate: kv.release_date || undefined,
    frameworks: arr(kv.framework),
    packageManager: kv.package_manager || undefined,
    packageName: kv.package_name || undefined,
    installCommand: kv.install_command || undefined,
    changelogUrl: kv.changelog_url || undefined,
    docsUrl: kv.docs_url || undefined,
    newComponents: arr(kv.new_components),
    newFeatures: arr(kv.new_features),
    breakingChanges: bool(kv.breaking_changes),
    breakingChangeSummary: kv.breaking_change_summary || undefined,
    minFrameworkVersion: kv.min_framework_version || undefined,
    tags: arr(kv.tags),
  };
  for (const k of Object.keys(rel)) {
    const v = rel[k];
    if (v === undefined || (Array.isArray(v) && v.length === 0)) delete rel[k];
  }
  return Object.keys(rel).length ? rel : null;
}

// Split a comma-separated string into a trimmed array.
const csv = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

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

// 2) Parse the structured-metadata block into `release` (for JSON-LD), THEN
//    strip all HTML comments from the body.
const release = parseReleaseBlock(body);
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

// 6) Normalize frontmatter to the collection schema.
const out = {
  title: data.title,
  description: data.description || data.meta_description || firstParagraph(body),
  publishDate: data.publishDate || data.date || undefined,
  draft: data.draft ?? (String(data.status || '').toLowerCase() === 'draft'),
  author: data.author || 'Infragistics',
  heroImage: heroImage || undefined,
  section: data.section || 'Uncategorized',
  tags: Array.isArray(data.tags) ? data.tags : [],
  seo: {
    description: data.meta_description || undefined,
    keywords: csv(data.focus_keywords),
    noindex: false,
  },
  release: release || undefined,
};
// Drop undefined keys for a clean file.
for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
if (!out.seo.description) delete out.seo.description;
if (!out.seo.keywords.length) delete out.seo.keywords;

const frontmatter = yaml.dump(out, { lineWidth: 100, quotingType: '"', forceQuotes: false }).trimEnd();
const finalDoc = `---\n${frontmatter}\n---\n${body.replace(/^\r?\n+/, '')}`;

const destFile = path.join(ROOT, 'src', 'content', 'blog', `${slug}.md`);
fs.writeFileSync(destFile, finalDoc, 'utf8');

console.log(`✓ Imported "${out.title}"`);
console.log(`  post:   src/content/blog/${slug}.md`);
console.log(`  images: public/uploads/${slug}/`);
console.log(`  hero:   ${out.heroImage || '(none)'}`);
