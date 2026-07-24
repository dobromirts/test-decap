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
  function renderBlock(b, i, state) {
    // Decap's `field:` (singular) writes scalars, so a columns/grid cell IS the
    // markdown string. Bento cells use `fields:` (plural) → objects.
    var cells = b.cells || [];
    var gap = 'igd-gap--' + (b.gap || 'md');

    switch (b.type) {
      case 'text':
        return h('div', { key: i, dangerouslySetInnerHTML: { __html: md(b.body) } });

      case 'image':
        return h(
          'figure',
          { key: i, className: 'igd-figure' },
          h('img', { src: asset(b.image || '', state), alt: b.alt || '' }),
          b.caption ? h('figcaption', {}, b.caption) : null,
        );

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

      // Ignite UI web-component blocks. The <igc-*> definitions are injected into
      // the preview iframe by index.html, so they upgrade here as on the page.
      case 'rating':
        return h(
          'div',
          { key: i, className: 'igd-rating' },
          b.label ? h('span', { className: 'igd-rating__label' }, b.label) : null,
          h('igc-rating', { label: b.label || '', value: String(b.value != null ? b.value : 3), max: String(b.max != null ? b.max : 5) }),
        );

      case 'button':
        return h('igc-button', { key: i, variant: b.variant || 'contained', href: b.href || '#' }, b.label || 'Get started');

      case 'card':
        return h(
          'igc-card',
          { key: i, style: { maxWidth: '420px', margin: '1.5rem 0' } },
          h(
            'igc-card-header',
            {},
            h('h3', { slot: 'title' }, b.heading || ''),
            b.subtitle ? h('h5', { slot: 'subtitle' }, b.subtitle) : null,
          ),
          h('igc-card-content', {}, h('p', {}, b.text || '')),
          b.cta
            ? h('igc-card-actions', {}, h('igc-button', { variant: 'flat', href: b.href || '#' }, b.cta))
            : null,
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
      // Fall back to the Infragistics blog icon when no hero image is set, so
      // one always shows (mirrors DEFAULT_HERO in [...slug].astro).
      var heroImg = asset(
        g('heroImage') || 'https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg',
        state,
      );
      var author = g('author') || '';
      var section = g('section') || '';
      var date = g('publishDate') || '';
      var tagsImm = e.getIn(['data', 'tags']);
      var tags = tagsImm && tagsImm.toJS ? tagsImm.toJS() : [];

      // Blocks win, else the Markdown body via `marked` (an HTML string — no
      // React component types, so this preview cannot throw React #130 the way
      // widgetFor('body') did).
      var listImm = e.getIn(['data', 'content']);
      var blocks = listImm && listImm.toJS ? listImm.toJS() : [];
      var rawBody = g('body') || '';
      var body =
        blocks && blocks.length
          ? blocks.map(function (b, i) {
              return renderBlock(b, i, state);
            })
          : h('div', { className: 'igd-md-body', dangerouslySetInnerHTML: { __html: md(rawBody) } });

      // Styled hero — mirrors BlogHero.astro's DOM so the compiled site CSS
      // (registered below) styles it: breadcrumb, media, title, standfirst, meta.
      var heroDom = h(
        'div',
        { className: 'igd-hero' },
        h(
          'div',
          { className: 'igd-hero__inner' },
          h(
            'nav',
            { className: 'igd-hero__crumbs' },
            h('a', { href: '#' }, 'Blog'),
            section ? h('span', { className: 'igd-hero__sep' }, '/') : null,
            section ? h('span', {}, section) : null,
            h('span', { className: 'igd-hero__sep' }, '/'),
            h('span', { className: 'igd-hero__current' }, title),
          ),
          h(
            'div',
            { className: 'igd-hero__body' },
            heroImg ? h('div', { className: 'igd-hero__media' }, h('img', { src: heroImg, alt: '' })) : null,
            h(
              'div',
              { className: 'igd-hero__text' },
              h('h1', {}, title),
              desc ? h('p', { className: 'igd-hero__standfirst' }, desc) : null,
              author || date
                ? h(
                    'div',
                    { className: 'igd-hero__meta' },
                    author ? h('span', { className: 'igd-hero__author' }, author) : null,
                    date ? h('time', {}, String(date).slice(0, 10)) : null,
                  )
                : null,
            ),
          ),
        ),
      );

      // Category/tag pills at the foot of the article (mirrors BlogCategories.astro).
      var pills = [];
      if (section) pills.push(section);
      for (var ti = 0; ti < tags.length; ti++) pills.push(tags[ti]);
      var cats =
        pills.length
          ? h(
              'nav',
              { className: 'igd-cats' },
              pills.map(function (p, i) {
                return h('a', { key: i, className: 'igd-cats__pill', href: '#' }, p);
              }),
            )
          : null;

      // Same element/class chain as [...slug].astro: full-bleed hero, then the
      // post layout + prose article, so the compiled site CSS applies verbatim.
      return h(
        'div',
        {},
        heroDom,
        h(
          'main',
          { className: 'igd-main--full' },
          h(
            'div',
            { className: 'igd-post-layout' },
            h('article', { className: 'prose igd-post-body' }, body, cats),
          ),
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
      'body{background:var(--bg,#ffffff);color:var(--text,#16181d);}',
      'main{max-width:none;padding:0;}',
      '.prose img{max-width:100%;height:auto;}',
    ].join('\n'),
    { raw: true },
  );
})();
