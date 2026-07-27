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

  /**
   * Render a markdown string via the `marked` CDN build (see index.html).
   * Wraps any table the same way lib/render-markdown.ts does server-side
   * (`.igd-table-wrap` in global.css — display:block on <table> itself
   * breaks its own layout, so the wrapper owns the scroll/border/margin).
   */
  function md(s) {
    if (!s) return '';
    try {
      var html = window.marked ? (window.marked.parse ? window.marked.parse(s) : window.marked(s)) : String(s);
      return html.replace(/<table>/g, '<div class="igd-table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
    } catch (e) {
      return String(s);
    }
  }

  /**
   * Byline avatars — MUST be kept in sync with AUTHOR_AVATARS in
   * src/lib/blog.ts. Duplicated rather than imported because this file is a
   * plain browser script with no build step (see the file header); the two
   * runtimes mirroring each other by hand is the same pattern import.js and
   * scripts/import-blog.mjs already use.
   */
  var AUTHOR_AVATARS = {
    'Radoslav Mirchev':
      'https://secure.gravatar.com/avatar/44593f84101e630ba3aedc00a95528641f68bb6225523d5160ba7c99263d4ff0?s=64&d=mm&r=g',
    'Marina Stoyanova':
      'https://secure.gravatar.com/avatar/7ea91f3e3ef601f620636062c06135aa8d58f33d5baf4a4acdfc935d07ab2cc3?s=64&d=mm&r=g',
    'Plamen Dobrev':
      'https://secure.gravatar.com/avatar/2b7ed00464ea4e9ca63a181f6f62396c4d96c012d99bc4e833326be97aa8965c?s=64&d=mm&r=g',
    'Ivan Petrov':
      'https://secure.gravatar.com/avatar/e9e578fd00af81efc4f9e67af1ba45c60a84090506baf2ae8ad44e67b217bbd4?s=64&d=mm&r=g',
    'John McGuigan':
      'https://secure.gravatar.com/avatar/1fb9070423ff1be9892282f51946617f8315af5fb5c616743ade8ee8f46f0ad0?s=64&d=mm&r=g',
  };
  var DEFAULT_AVATAR = 'https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg';
  function authorAvatar(name) {
    return (name && AUTHOR_AVATARS[name]) || DEFAULT_AVATAR;
  }

  /**
   * Slug generator matching the one Astro's markdown pipeline uses
   * (github-slugger, via rehype-slug) closely enough for typical ASCII
   * headings: lowercase, strip punctuation, spaces -> hyphens, and
   * de-duplicate repeats with a -1/-2 suffix. Scoped to one call so dedup
   * counts reset per preview render, mirroring extractContentHeadings() in
   * src/lib/content-headings.ts (the real, server-side equivalent).
   */
  function makeSlugger() {
    var counts = {};
    return function (text) {
      var base = String(text)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-');
      var n = counts[base];
      counts[base] = n === undefined ? 0 : n + 1;
      return n === undefined ? base : base + '-' + n;
    };
  }

  /**
   * Like `md()`, but also stamps an `id` on every h2/h3 (marked's default
   * output has none) and appends {depth, slug, text} to `headingsOut` — the
   * ToC below is built from that list, so its anchors resolve to real
   * elements in this same preview instead of just linking nowhere.
   */
  function mdWithHeadings(raw, slugger, headingsOut) {
    var html = md(raw);
    return html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, function (whole, depth, inner) {
      var text = inner.replace(/<[^>]+>/g, '').trim();
      var slug = slugger(text);
      headingsOut.push({ depth: Number(depth), slug: slug, text: text });
      return '<h' + depth + ' id="' + slug + '">' + inner + '</h' + depth + '>';
    });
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
  function renderBlock(b, i, state, slugger, headingsOut) {
    // Decap's `field:` (singular) writes scalars, so a columns/grid cell IS the
    // markdown string. Bento cells use `fields:` (plural) → objects.
    var cells = b.cells || [];
    var gap = 'igd-gap--' + (b.gap || 'md');

    switch (b.type) {
      case 'text':
        return h('div', { key: i, dangerouslySetInnerHTML: { __html: mdWithHeadings(b.body, slugger, headingsOut) } });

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
          h('div', { dangerouslySetInnerHTML: { __html: mdWithHeadings(b.body, slugger, headingsOut) } }),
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
      // Collects every h2/h3 found while rendering, in DOM order — the ToC
      // below is built from this, so it's populated by the same pass that
      // renders the body rather than a second, possibly-inconsistent one.
      var slugger = makeSlugger();
      var tocHeadings = [];
      var body =
        blocks && blocks.length
          ? blocks.map(function (b, i) {
              return renderBlock(b, i, state, slugger, tocHeadings);
            })
          : h('div', {
              className: 'igd-md-body',
              dangerouslySetInnerHTML: { __html: mdWithHeadings(rawBody, slugger, tocHeadings) },
            });

      // Mirrors PostToc.astro: only h2/h3, and only shown once there's more
      // than one — matching the real page's own threshold.
      var tocItems = tocHeadings.filter(function (hd) {
        return hd.depth === 2 || hd.depth === 3;
      });
      var tocDom =
        tocItems.length > 1
          ? h(
              'aside',
              { className: 'igd-post-aside' },
              h(
                'nav',
                { className: 'igd-toc', 'aria-labelledby': 'igd-toc-heading' },
                h('p', { className: 'igd-toc__heading', id: 'igd-toc-heading' }, 'Table of Contents'),
                h(
                  'ul',
                  {},
                  tocItems.map(function (hd, i) {
                    return h(
                      'li',
                      { key: i, className: 'igd-toc__item' + (hd.depth === 3 ? ' igd-toc__item--sub' : '') },
                      h('a', { href: '#' + hd.slug }, hd.text),
                    );
                  }),
                ),
              ),
            )
          : null;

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
                    author
                      ? h(
                          'span',
                          { className: 'igd-hero__author' },
                          h('img', { className: 'igd-hero__avatar', src: authorAvatar(author), alt: '' }),
                          author,
                        )
                      : null,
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
      // post layout + prose article + TOC aside, so the compiled site CSS
      // (including the two-column grid) applies verbatim.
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
            tocDom,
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
