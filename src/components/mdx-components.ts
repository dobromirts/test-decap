// Custom, self-contained web-component wrapper (native igniteui-webcomponents).
// NOTE: igc-rating is NOT wrapped here — it is registered globally in
// BaseLayout.astro and authored as a raw <igc-rating> tag in the MDX body.
import ProductCard from './ProductCard.astro';
import Table from './Table.astro';

// Layout primitives. Unlike the Keystatic POC these have no registered editor
// component: Decap's markdown widget passes raw MDX straight through, so an
// author writes the tags by hand and nothing needs to model them.
import Column from './Column.astro';
import Columns from './Columns.astro';
import Grid from './Grid.astro';
import GridCell from './GridCell.astro';

// Docs MDX components consumed from the published npm package
// `igniteui-astro-components` (each .astro is imported via its full subpath):
import Badge from 'igniteui-astro-components/components/mdx/Badge.astro';
import DocsAside from 'igniteui-astro-components/components/mdx/DocsAside.astro';
import PlatformBlock from 'igniteui-astro-components/components/mdx/PlatformBlock.astro';

/**
 * Component map passed to <Content components={components} /> so CMS-authored
 * MDX can use these tags WITHOUT `import` statements in the content file.
 */
export const components = {
  Badge,
  DocsAside,
  PlatformBlock,
  ProductCard,
  Column,
  Columns,
  Grid,
  GridCell,
  // Wraps every markdown table for horizontal scroll — see Table.astro.
  table: Table,
};
