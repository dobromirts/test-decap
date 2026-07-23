/* Decap CMS in-editor preview for the `blog` collection.
 *
 * Ported from the Marketing-Reveal project's admin-decap/preview-templates.js.
 * The idea it contributes: instead of hand-writing preview markup and
 * hand-maintaining preview styles, reproduce the REAL layout DOM with the SAME
 * class names and load the REAL compiled site CSS. The preview then tracks the
 * site automatically — a change to global.css shows up in the editor after the
 * next `npm run build && npm run build:preview-css`, with nothing to sync.
 *
 * Mirrors src/pages/blog/[...slug].astro:
 *   <main><article class="prose"><h1/><p class="lead"/>{body}</article></main>
 *
 * Load order (index.html): decap-cms.js -> marked -> igc-preview.js -> this.
 * Authored as plain hyperscript (no JSX/build step), matching the source.
 */
(function () {
  if (
    typeof window === 'undefined' ||
    !window.CMS ||
    typeof window.CMS.registerPreviewTemplate !== 'function'
  ) {
    return;
  }
  var CMS = window.CMS;
  var h = window.h || (CMS && CMS.h);
  var createClass = window.createClass || (CMS && CMS.createClass);
  if (!h || !createClass) return;

  /**
   * Look up a repo-relative media path in Decap's in-memory media store and
   * return a loadable URL.
   *
   * Freshly UPLOADED files live here under the media_folder path (e.g.
   * "public/uploads/foo.png") with a blob: URL — the only way to preview them,
   * since /uploads/foo.png isn't served until the entry is committed. Decap's
   * own getAsset() can't be used: it treats a "/"-prefixed value as an absolute
   * URL and returns it verbatim instead of resolving the upload.
   *
   * Matches by basename, preferring a blob (uncommitted upload) over any http
   * (already committed).
   */
  function fromMediaStore(p, state) {
    var medias = state && state.medias;
    if (!medias) return null;
    var base = String(p).split('/').pop();
    var keys = medias.keySeq ? medias.keySeq().toArray() : Object.keys(medias);
    var httpFallback = null;
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i]).split('/').pop() !== base) continue;
      var rec = medias.get ? medias.get(keys[i]) : medias[keys[i]];
      var a = rec && (rec.asset || (rec.get && rec.get('asset')));
      var url = a && (a.url || (a.get && a.get('url')));
      if (!url) continue;
      if (url.indexOf('blob:') === 0) return url;
      if (/^https?:/i.test(url) && !httpFallback) httpFallback = url;
    }
    return httpFallback;
  }

  /** Absolute URLs pass through; everything else resolves via the media store. */
  function asset(p, state) {
    if (!p) return '';
    p = String(p);
    if (/^https?:\/\//.test(p)) return p;
    return fromMediaStore(p, state) || p;
  }

  /** Render a markdown string via the `marked` CDN build (see index.html). */
  function md(s) {
    if (!s) return '';
    try {
      return window.marked ? (window.marked.parse ? window.marked.parse(s) : window.marked(s)) : String(s);
    } catch (e) {
      return String(s);
    }
  }

  /**
   * Mirror of src/components/ContentBlocks.astro.
   *
   * Emits the SAME class names the Astro components emit and carries NO inline
   * geometry: layout comes entirely from /admin/layout.css (registered below),
   * the exact stylesheet the page uses. So the preview pane and the published
   * page are the same CSS on the same markup — what you see is what you get.
   * The pane is narrow, so the responsive breakpoints in layout.css collapse
   * the grid here exactly as they do on a phone-width page (still WYSIWYG).
   */
  function renderBlock(b, i) {
    // Decap's `field:` (singular) writes scalars, so a columns/grid cell IS the
    // markdown string. Bento cells use `fields:` (plural) → objects.
    var cells = b.cells || [];
    var gap = 'igd-gap--' + (b.gap || 'md');

    switch (b.type) {
      case 'text':
        return h('div', { key: i, dangerouslySetInnerHTML: { __html: md(b.body) } });

      case 'callout':
        return h(
          'aside',
          { key: i, className: 'igd-aside igd-aside--' + (b.variant || 'note') },
          b.title ? h('span', { className: 'igd-aside__title' }, b.title) : null,
          h('div', { dangerouslySetInnerHTML: { __html: md(b.body) } }),
        );

      case 'columns':
        return h(
          'div',
          {
            key: i,
            className: 'igd-columns igd-columns--' + (b.layout || '50-50') + ' ' + gap,
            style: { alignItems: b.align || 'start' },
          },
          cells.map(function (cell, j) {
            return h('div', {
              key: j,
              className: 'igd-column',
              dangerouslySetInnerHTML: { __html: md(cell) },
            });
          }),
        );

      case 'grid':
        return h(
          'div',
          {
            key: i,
            className:
              'igd-grid igd-grid--cols-' + (b.columns || '3') + ' igd-grid--' + (b.variant || 'plain') + ' ' + gap,
          },
          cells.map(function (cell, j) {
            return h('div', {
              key: j,
              className: 'igd-grid__cell',
              dangerouslySetInnerHTML: { __html: md(cell) },
            });
          }),
        );

      case 'bento':
        return h(
          'div',
          { key: i, className: 'igd-bento igd-bento--cols-' + (b.columns || '4') + ' ' + gap },
          cells.map(function (cell, j) {
            var cls = ['igd-bento__item'];
            if (cell.colSpan && cell.colSpan !== '1') cls.push('igd-bento__item--col-' + cell.colSpan);
            if (cell.rowSpan === '2') cls.push('igd-bento__item--row-2');
            if (cell.feature) cls.push('igd-bento__item--feature');
            return h('div', {
              key: j,
              className: cls.join(' '),
              dangerouslySetInnerHTML: { __html: md(cell.body) },
            });
          }),
        );

      case 'cta':
        return h(
          'aside',
          { key: i, className: 'igd-cta' },
          h('p', { className: 'igd-cta__headline' }, b.headline || ''),
          b.message ? h('p', { className: 'igd-cta__msg' }, b.message) : null,
          h('a', { className: 'igd-cta__button', href: b.buttonLink || '#' }, b.buttonText || 'Get started'),
        );

      default:
        return h('pre', { key: i }, JSON.stringify(b, null, 2));
    }
  }

  var BlogPreview = createClass({
    render: function () {
      var e = this.props.entry;
      var state = this.props.state;
      var g = function (k) {
        return e.getIn(['data', k]);
      };

      var title = g('title') || '';
      var desc = g('description') || '';
      var hero = asset(g('heroImage') || '', state);
      var author = g('author') || '';
      var section = g('section') || '';
      var date = g('publishDate') || '';
      var tagsImm = e.getIn(['data', 'tags']);
      var tags = tagsImm && tagsImm.toJS ? tagsImm.toJS() : [];

      // Same precedence as [...slug].astro: blocks win, else the MDX body.
      // widgetFor('body') renders through Decap's own pipeline, which is what
      // keeps the registered editor components live in the fallback path.
      var listImm = e.getIn(['data', 'content']);
      var blocks = listImm && listImm.toJS ? listImm.toJS() : [];
      var body =
        blocks && blocks.length
          ? blocks.map(function (b, i) {
              return renderBlock(b, i);
            })
          : this.props.widgetFor('body');

      var meta =
        section || date || author
          ? h(
              'p',
              { className: 'igd-index-card__meta', style: { margin: '0 0 1rem' } },
              section ? h('span', { className: 'igd-index-card__section' }, section) : null,
              date ? h('time', {}, String(date).slice(0, 10)) : null,
              author ? h('span', {}, author) : null,
            )
          : null;

      var tagsBox =
        tags && tags.length
          ? h(
              'p',
              { className: 'igd-index-card__footer', style: { margin: '2rem 0 0' } },
              h(
                'span',
                { className: 'igd-index-card__tags' },
                tags.map(function (t, i) {
                  return h('span', { key: i, className: 'igd-index-card__tag' }, '#' + t);
                }),
              ),
            )
          : null;

      // Same element/class chain as BaseLayout.astro + [...slug].astro, so the
      // compiled site CSS applies without a single preview-only rule.
      return h(
        'main',
        {},
        h(
          'article',
          { className: 'prose' },
          h('h1', {}, title),
          desc ? h('p', { className: 'lead' }, desc) : null,
          meta,
          hero
            ? h('img', {
                src: hero,
                alt: '',
                style: { width: '100%', height: 'auto', borderRadius: '0.4rem', margin: '1.5rem 0' },
              })
            : null,
          body,
          tagsBox,
        ),
      );
    },
  });

  CMS.registerPreviewTemplate('blog', BlogPreview);

  // The real compiled site CSS (see scripts/build-preview-css.mjs) plus the
  // Ignite UI palette. registerPreviewStyle is Decap's supported way into the
  // preview document — no manual <link> injection needed for CSS.
  CMS.registerPreviewStyle('/admin/site-preview.css');
  CMS.registerPreviewStyle('/admin/igc-preview.css');
  // Columns/Grid/Bento — loaded directly (not only via site-preview.css) so the
  // preview matches the page even before a full `npm run build`. Kept in sync
  // with src/styles/layout.css by build:preview-css.
  CMS.registerPreviewStyle('/admin/layout.css');

  // Gap-fillers only — the preview pane has no <body> from the site shell, and
  // the pane is narrower than the article column. Deliberately NO `igc-*` rules:
  // configureTheme('bootstrap', 'light') in igc-preview-entry.js ships each
  // component's own compiled theme, so they must render with library defaults.
  // If an Ignite UI element looks wrong here, fix the theme setup — do not pin
  // a colour.
  CMS.registerPreviewStyle(
    [
      'body{background:var(--bg,#0b0e14);color:var(--text,#e6e9ef);}',
      'main{max-width:none;padding:1.25rem;}',
      '.prose img{max-width:100%;height:auto;}',
    ].join('\n'),
    { raw: true },
  );
})();
