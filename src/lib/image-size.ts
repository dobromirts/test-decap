/**
 * Build-time image dimensions for files in `public/`.
 *
 * Keystatic uploads land in `public/uploads`, which Astro serves verbatim — it
 * never passes through `astro:assets`, so nothing knows how big the image is.
 * Open Graph wants `og:image:width` / `height` (crawlers use them to decide
 * whether to render a large card), so read them off the file instead.
 *
 * `sharp` is already an Astro dependency. This runs during prerender only —
 * `.astro` frontmatter never reaches the browser.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export interface ImageSize {
  width: number;
  height: number;
  /** MIME type, e.g. `image/jpeg`. */
  type?: string;
}

// One build touches the same OG image on many pages; read each file once.
const cache = new Map<string, ImageSize | undefined>();

/**
 * `publicPath` is a root-relative URL as stored by `fields.image`
 * (e.g. `/uploads/post/seo/ogImage.jpg`). Returns `undefined` for remote URLs
 * and for anything unreadable, so callers can simply omit the meta tags.
 */
export async function getPublicImageSize(
  publicPath?: string | null,
): Promise<ImageSize | undefined> {
  if (!publicPath || !publicPath.startsWith('/')) return undefined;
  if (cache.has(publicPath)) return cache.get(publicPath);

  const file = path.join(process.cwd(), 'public', publicPath.replace(/^\/+/, ''));
  let size: ImageSize | undefined;

  if (existsSync(file)) {
    try {
      const { width, height, format } = await sharp(file).metadata();
      if (width && height) {
        size = { width, height, type: format ? `image/${format}` : undefined };
      }
    } catch {
      // Corrupt or unsupported file — fall through and emit no dimensions.
    }
  }

  cache.set(publicPath, size);
  return size;
}
