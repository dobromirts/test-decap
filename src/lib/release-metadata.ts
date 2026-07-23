/**
 * Structured release metadata emitted in two forms.
 *
 * Search engines DO NOT read HTML comments, so the comment block alone does
 * nothing for SEO. The JSON-LD is what crawlers actually parse; the comment is
 * kept because internal tooling greps for `STRUCTURED_RELEASE_METADATA`.
 */
export interface ReleaseMetadata {
  product?: string;
  version?: string;
  releaseLine?: string;
  /** YAML turns a bare `YYYY-MM-DD` into a Date, so accept both. */
  releaseDate?: string | Date | null;
  frameworks?: readonly string[];
  packageManager?: string;
  packageName?: string;
  installCommand?: string;
  changelogUrl?: string | null;
  docsUrl?: string | null;
  newComponents?: readonly string[];
  newFeatures?: readonly string[];
  breakingChanges?: boolean;
  breakingChangeSummary?: string;
  minFrameworkVersion?: string;
  tags?: readonly string[];
}

const list = (items?: readonly string[]) => `[${(items ?? []).join(', ')}]`;

/** Keeps `-->` out of the comment body so the block can't be broken out of. */
const safe = (value: unknown) => String(value ?? '').replace(/--+>/g, '');

/** Normalises to `YYYY-MM-DD`, which both JSON-LD and the block expect. */
const isoDate = (value?: string | Date | null) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : (value ?? '');

/** Full ISO 8601 — what `article:published_time` and JSON-LD dates expect. */
export const isoDateTime = (value?: string | Date | null) => {
  if (!value) return undefined;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

/** The `STRUCTURED_RELEASE_METADATA` block, in the exact agreed format. */
export function toMetadataComment(r: ReleaseMetadata): string {
  const version = r.releaseLine
    ? `${safe(r.version)} (release line ${safe(r.releaseLine)})`
    : safe(r.version);

  const lines = [
    'STRUCTURED_RELEASE_METADATA',
    `product: ${safe(r.product)}`,
    `version: ${version}`,
    `release_date: ${isoDate(r.releaseDate)}`,
    `framework: ${(r.frameworks ?? []).join(', ')}`,
    `package_manager: ${safe(r.packageManager)}`,
    `package_name: ${safe(r.packageName)}`,
    `install_command: ${safe(r.installCommand)}`,
    `changelog_url: ${safe(r.changelogUrl)}`,
    `docs_url: ${safe(r.docsUrl)}`,
    `new_components: ${list(r.newComponents)}`,
    `new_features: ${list(r.newFeatures)}`,
    `breaking_changes: ${r.breakingChanges ? 'true' : 'false'}`,
    `breaking_change_summary: ${safe(r.breakingChangeSummary)}`,
    `min_framework_version: ${safe(r.minFrameworkVersion)}`,
    `tags: ${list(r.tags)}`,
    'END_METADATA',
  ];

  return `<!--\n${lines.join('\n')}\n-->`;
}

export interface PostMetadata {
  url: string;
  title: string;
  description?: string;
  author?: string;
  section?: string;
  tags?: readonly string[];
  publishDate?: string | Date | null;
  updatedDate?: string | Date | null;
  image?: string;
  siteName?: string;
  locale?: string;
}

const prune = (o: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) delete o[k];
  }
  return o;
};

/** `</script>` inside JSON would close the tag early. */
const encode = (data: unknown) => JSON.stringify(data, null, 2).replace(/</g, '\\u003c');

/**
 * schema.org `@graph` mirroring the shape the production Infragistics blog
 * emits: BlogPosting + WebPage + Organization + Person. A release post adds a
 * SoftwareApplication node.
 */
export function toBlogPostingJsonLd(p: PostMetadata, release?: ReleaseMetadata | null): string {
  const published = isoDateTime(p.publishDate);
  const modified = isoDateTime(p.updatedDate) || published;

  const graph: Record<string, unknown>[] = [
    prune({
      '@type': 'BlogPosting',
      '@id': `${p.url}#post`,
      headline: p.title,
      name: p.title,
      description: p.description,
      keywords: p.tags?.length ? p.tags.join(', ') : undefined,
      articleSection: p.section,
      datePublished: published,
      dateModified: modified,
      image: p.image,
      inLanguage: p.locale ?? 'en-US',
      mainEntityOfPage: { '@id': p.url },
      author: p.author ? { '@type': 'Person', name: p.author } : undefined,
      publisher: { '@type': 'Organization', name: p.siteName ?? 'Infragistics' },
    }),
    prune({
      '@type': 'WebPage',
      '@id': p.url,
      url: p.url,
      name: p.title,
      datePublished: published,
      dateModified: modified,
      inLanguage: p.locale ?? 'en-US',
    }),
  ];

  if (release) graph.push(prune(softwareApplication(release)));

  return encode({ '@context': 'https://schema.org', '@graph': graph });
}

/** schema.org `SoftwareApplication` node for a release post. */
function softwareApplication(r: ReleaseMetadata): Record<string, unknown> {
  const features = [...(r.newFeatures ?? []), ...(r.newComponents ?? [])];

  return {
    '@type': 'SoftwareApplication',
    name: r.product,
    softwareVersion: r.version,
    datePublished: isoDate(r.releaseDate) || undefined,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Cross-platform',
    url: r.docsUrl,
    releaseNotes: r.changelogUrl,
    softwareRequirements: r.minFrameworkVersion,
    featureList: features.length ? features : undefined,
    keywords: r.tags?.length ? r.tags.join(', ') : undefined,
  };
}
