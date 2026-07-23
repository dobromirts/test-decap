import { defineMiddleware } from 'astro:middleware';
import type { PlatformContext } from 'igniteui-astro-components/lib/types';

/**
 * The igniteui-astro-components MDX components (PlatformBlock, ApiLink, Sample)
 * read `Astro.locals.platformContext`. In the full docs template this is
 * provided by the package integration; here we set a minimal context so the
 * components work in this standalone POC. Change `name`/`lower`/`prefix` to
 * switch the active platform (drives <PlatformBlock for="..."> visibility).
 */
const platformContext: PlatformContext = {
  name: 'React',
  lower: 'react',
  prefix: 'Igr',
  productName: 'Ignite UI for React',
  productSpinal: 'ignite-ui-react',
  apiPackages: {
    core: { docRoot: '', packageId: 'igniteui-react' },
  },
  packages: { common: '', charts: '', grids: '', gauges: '', maps: '' },
  links: { github: '', forums: '', repoSamples: '' },
};

export const onRequest = defineMiddleware((context, next) => {
  context.locals.platformContext = platformContext;
  return next();
});
