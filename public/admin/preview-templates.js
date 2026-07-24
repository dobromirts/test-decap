/* Decap CMS in-editor preview for the `blog` collection.
 *
 * Reproduces the site's post layout DOM (<main><article class="prose">…) and
 * loads the compiled site CSS (registerPreviewStyle), so the preview tracks the
 * published page. The Markdown body is rendered with `marked` into an HTML
 * string — NOT with widgetFor('body'), whose Slate/React path threw React #130
 * for some content. An HTML-string body resolves no React component types, so
 * the preview cannot crash. Plain hyperscript (no JSX/build step).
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
   * Resolve a media path to a loadable URL. Freshly UPLOADED files live in
   * Decap's in-memory media store under the media_folder path with a blob: URL
   * (the only way to preview them before commit). Matches by basename,
   * preferring a blob (uncommitted) over any http (already committed).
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
      var rawBody = g('body') || '';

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

      // Same element/class chain as BaseLayout.astro + [...slug].astro so the
      // compiled site CSS applies. The body is an HTML string (marked) — no
      // React component types, so this preview can't throw React #130.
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
          h('div', { className: 'igd-md-body', dangerouslySetInnerHTML: { __html: md(rawBody) } }),
          tagsBox,
        ),
      );
    },
  });

  CMS.registerPreviewTemplate('blog', BlogPreview);

  // The real compiled site CSS (scripts/build-preview-css.mjs) + the shared
  // Columns/Grid/Bento layout stylesheet, so the preview matches the page.
  CMS.registerPreviewStyle('/admin/site-preview.css');
  CMS.registerPreviewStyle('/admin/layout.css');
  CMS.registerPreviewStyle(
    [
      'body{background:var(--bg,#0b0e14);color:var(--text,#e6e9ef);}',
      'main{max-width:none;padding:1.25rem;}',
      '.prose img{max-width:100%;height:auto;}',
    ].join('\n'),
    { raw: true },
  );
})();
