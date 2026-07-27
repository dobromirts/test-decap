/* "Import article" button for the Decap admin.
 *
 * Browser port of scripts/import-blog.mjs. Lets an editor pick a colocated
 * article folder (an .md + an assets/ folder) and imports it as a draft:
 *   1. parse + normalize the markdown in the browser (js-yaml from CDN),
 *   2. relocate images to public/uploads/<slug>/ and rewrite their paths,
 *   3. map the article's SEO fields (meta_description, focus_keywords, …) into
 *      the collection's `seo` block,
 *   4. promote the first image to heroImage,
 *   5. write the entry + assets in one persistEntry call to the local proxy.
 *
 * Keep the transforms in sync with scripts/import-blog.mjs (two runtimes, one
 * behaviour — same pattern as preview-templates.js mirroring the site).
 *
 * Two backends: in local dev it writes via the decap-server proxy
 * (localhost:8081, `local_backend: true`); on the deployed site (no proxy) it
 * commits the .md + images in one commit via the GitHub Git Data API using the
 * signed-in CMS session's token. The post lands as a draft either way.
 */
(function () {
  var PROXY = 'http://localhost:8081/api/v1';
  var BRANCH = 'main';
  // Must match `backend.repo` in config.yml — used for the deployed (GitHub)
  // import path when the local proxy isn't running (e.g. on Netlify).
  var REPO = 'dobromirts/test-decap';
  var GITHUB_API = 'https://api.github.com';

  // ---- transforms (mirror scripts/import-blog.mjs) -----------------------
  var DEFAULT_IMAGE = 'https://static.infragistics.com/marketing/Website/blogs/infragistics-blog-icon.svg';
  var IMG_RE = /\.(png|jpe?g|gif|svg|webp|avif)$/i;

  var csv = function (v) {
    return typeof v === 'string' ? v.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
  };

  // Lowercase keys + spaces→underscores so `Title`/`Meta description` normalize.
  function normKeys(obj) {
    var out = {};
    for (var k in obj || {}) out[k.toLowerCase().replace(/\s+/g, '_')] = obj[k];
    return out;
  }

  // Lenient frontmatter parser for blocks that aren't valid YAML (e.g. a
  // `_Excerpt:` whose value contains its own `: `). Splits on the first colon.
  function looseFrontmatter(text) {
    var out = {};
    text.split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*([A-Za-z0-9 _-]+?)\s*:\s*(.*)$/);
      if (!m) return;
      var v = m[2].trim();
      if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      out[m[1]] = v;
    });
    return out;
  }

  // A non-usable image reference (placeholder / *_URL / *_PENDING) → default image.
  function isPlaceholderUrl(u) {
    u = String(u || '').trim();
    return !u || /^\[.*\]$/.test(u) || /^[A-Z0-9_]+$/.test(u) || /_(url|pending)\b/i.test(u);
  }

  // Parse a STRUCTURED_RELEASE_METADATA comment block into a flat map, or null.
  function parseReleaseBlock(text) {
    var m = text.match(/STRUCTURED_RELEASE_METADATA\s*([\s\S]*?)\s*END_METADATA/);
    if (!m) return null;
    var kv = {};
    m[1].split(/\r?\n/).forEach(function (line) {
      var mm = line.match(/^\s*([a-z_]+)\s*:\s*(.*)$/i);
      if (mm) kv[mm[1].trim()] = mm[2].trim();
    });
    var arr = function (v) {
      return v && v.trim() && v.trim() !== '[]'
        ? v.replace(/^\[|\]$/g, '').split(',').map(function (s) { return s.trim(); }).filter(Boolean)
        : [];
    };
    var version = kv.version || undefined;
    var rl = version && version.match(/^(.*?)\s*\(release line\s*.*?\)\s*$/i);
    if (rl) version = rl[1].trim();
    return {
      product: kv.product || undefined,
      version: version,
      releaseDate: kv.release_date || undefined,
      changelogUrl: kv.changelog_url || undefined,
      docsUrl: kv.docs_url || undefined,
      minFrameworkVersion: kv.min_framework_version || undefined,
      newComponents: arr(kv.new_components),
      newFeatures: arr(kv.new_features),
      tags: arr(kv.tags),
    };
  }

  // Build a self-contained schema.org SoftwareApplication JSON-LD string.
  function toSoftwareApplicationJsonLd(r) {
    if (!r || !r.product) return undefined;
    var features = (r.newFeatures || []).concat(r.newComponents || []);
    var node = {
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
    Object.keys(node).forEach(function (k) {
      var v = node[k];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) delete node[k];
    });
    return JSON.stringify(node, null, 2);
  }

  // Cap a description at ~160 chars on a word boundary (SEO meta length).
  function seoDesc(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length <= 160 ? s : s.slice(0, 160).replace(/\s+\S*$/, '') + '…';
  }

  // Build a COMPLETE seo object — every field populated from the article's own
  // data, falling back to the post's resolved title/description/hero/tags, so
  // an imported post always carries a full SEO set.
  // `resolved` = { title, description, ogImage, keywords[] }.
  function buildSeo(data, structuredData, resolved) {
    var kw = csv(data.focus_keywords);
    var seo = {
      title: data.seo_title || data.meta_title || resolved.title,
      description: seoDesc(data.meta_description || data.seo_description || resolved.description),
      ogImage: data.og_image || data.social_image || resolved.ogImage,
      keywords: kw.length ? kw : (resolved.keywords || []).slice(),
      structuredData: structuredData || undefined,
      noindex: data.noindex === true || String(data.noindex).toLowerCase() === 'true',
    };
    Object.keys(seo).forEach(function (k) {
      var v = seo[k];
      if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete seo[k];
    });
    return seo;
  }

  function firstParagraph(text) {
    var blocks = text.split(/\r?\n\s*\r?\n/);
    for (var i = 0; i < blocks.length; i++) {
      var line = blocks[i].trim();
      if (!line || /^[#>\-*!`|]/.test(line) || line.indexOf('```') === 0) continue;
      var clean = line
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[*_`]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return clean.length <= 200 ? clean : clean.slice(0, 200).replace(/\s+\S*$/, '') + '…';
    }
    return undefined;
  }

  // Split body markdown into content blocks: a standalone image line becomes an
  // `image` block; prose between images becomes `text` blocks, one per H2.
  function splitIntoBlocks(md) {
    var blocks = [];
    var buf = [];
    function flushText() {
      var text = buf.join('\n').replace(/^\s+|\s+$/g, '');
      buf = [];
      if (!text) return;
      text.split(/\n(?=## )/).forEach(function (seg) {
        var s = seg.replace(/^\s*-{3,}\s*$/gm, '').replace(/^\s+|\s+$/g, '');
        if (s) blocks.push({ type: 'text', body: s });
      });
    }
    md.split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)[^)]*\)\s*$/);
      if (m) {
        flushText();
        blocks.push({ type: 'image', image: m[2], alt: m[1] || '' });
      } else {
        buf.push(line);
      }
    });
    flushText();
    return blocks;
  }

  // `imageNames` is the set of image basenames found in the picked folder.
  function normalize(raw, topDir, imageNames) {
    var have = {};
    (imageNames || []).forEach(function (n) { have[n] = true; });
    var fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    var fmData = {};
    if (fm) {
      try { fmData = window.jsyaml.load(fm[1]) || {}; }
      catch (e) { fmData = looseFrontmatter(fm[1]); }
    }
    var data = normKeys(fmData);
    var body = fm ? fm[2] : raw;
    var slug = String(data.slug || topDir).trim();

    // Rewrite image refs: real URLs kept, placeholders → default, a local path
    // matched to a picked image by basename (or default if missing).
    body = body.replace(/(!\[[^\]]*\]\()\s*([^)\s]+)([^)]*\))/g, function (m, pre, url, post) {
      url = url.trim();
      if (/^https?:\/\//i.test(url)) return pre + url + post;
      if (isPlaceholderUrl(url)) return pre + DEFAULT_IMAGE + post;
      var base = url.split(/[\\/]/).pop();
      return pre + (have[base] ? '/uploads/' + slug + '/' + base : DEFAULT_IMAGE) + post;
    });

    var structuredData = toSoftwareApplicationJsonLd(parseReleaseBlock(body));
    body = body.replace(/<!--[\s\S]*?-->/g, '');
    var leadingH1 = (body.match(/^\s*#\s+(.+?)\s*$/m) || [])[1];
    body = body.replace(/^\s*#\s+.*(\r?\n)+/, '');

    var heroImage = data.heroimage || data.hero_image || null;
    var firstImg = body.match(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/);
    if (!heroImage && firstImg) {
      heroImage = firstImg[1];
      body = body.replace(firstImg[0], '').replace(/^\s+/, '');
    }

    var excerpt = data._excerpt ? String(data._excerpt).replace(/^_+|_+$/g, '').trim() : undefined;
    var title = data.title || leadingH1 || slug;
    var description = data.description || data.meta_description || excerpt || firstParagraph(body) || '';
    var tags = Array.isArray(data.tags) ? data.tags : [];
    var resolvedHero = heroImage || DEFAULT_IMAGE;

    var out = {
      title: title,
      description: description,
      publishDate: data.publishdate || data.date || undefined,
      draft: data.draft != null ? data.draft : String(data.status || '').toLowerCase() === 'draft',
      author: data.author || 'Infragistics',
      heroImage: heroImage || undefined,
      section: data.section || 'Uncategorized',
      tags: tags,
      content: undefined,
      // Every SEO field populated — falls back to the post's own resolved
      // values, so the block is never sparse.
      seo: buildSeo(data, structuredData, { title: title, description: description, ogImage: resolvedHero, keywords: tags }),
    };
    var content = splitIntoBlocks(body);
    if (content.length) out.content = content;
    Object.keys(out).forEach(function (k) { if (out[k] === undefined) delete out[k]; });

    // noRefs: prevents js-yaml emitting &anchor/*alias when two fields (e.g.
    // seo.keywords falling back to tags) share the same array reference.
    var fmStr = window.jsyaml
      .dump(out, { lineWidth: 100, quotingType: '"', forceQuotes: false, noRefs: true })
      .replace(/\s+$/, '');
    // Body is empty — content lives in the `content` blocks.
    var mdRaw = '---\n' + fmStr + '\n---\n';
    return { slug: slug, title: out.title, raw: mdRaw };
  }

  // ---- file reading ------------------------------------------------------
  function readText(file) {
    return file.text ? file.text() : new Promise(function (res) {
      var r = new FileReader();
      r.onload = function () { res(r.result); };
      r.readAsText(file);
    });
  }
  function readBase64(file) {
    return new Promise(function (res) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result); res(s.slice(s.indexOf(',') + 1)); };
      r.readAsDataURL(file);
    });
  }

  // ---- persistence: local proxy (dev) OR GitHub API (deployed) -----------

  // Is the local decap-server proxy running? (true only in local dev.)
  function proxyReachable() {
    return fetch(PROXY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"action":"info","params":{}}',
    })
      .then(function (r) { return r.ok; })
      .catch(function () { return false; });
  }

  // Decap stores the logged-in GitHub token in localStorage; read it for the
  // deployed import path. (Key differs across Decap/Netlify CMS versions.)
  function githubToken() {
    var keys = ['decap-cms-user', 'netlify-cms-user'];
    for (var i = 0; i < keys.length; i++) {
      try {
        var v = window.localStorage.getItem(keys[i]);
        if (v) {
          var u = JSON.parse(v);
          if (u && u.token) return u.token;
        }
      } catch (e) {}
    }
    return null;
  }

  // Thin GitHub REST helper.
  function gh(path, opts) {
    opts = opts || {};
    var headers = {
      Authorization: 'token ' + githubToken(),
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };
    for (var k in opts.headers || {}) headers[k] = opts.headers[k];
    return fetch(GITHUB_API + path, { method: opts.method || 'GET', headers: headers, body: opts.body }).then(
      function (r) {
        if (!r.ok) return r.text().then(function (t) { throw new Error('GitHub ' + r.status + ': ' + t); });
        return r.json();
      },
    );
  }

  // Local dev: write the entry + assets in one persistEntry call to the proxy.
  function persistViaProxy(slug, raw, assets, title) {
    return fetch(PROXY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'persistEntry',
        params: {
          branch: BRANCH,
          dataFiles: [{ slug: slug, path: 'src/content/blog/' + slug + '.mdx', raw: raw }],
          assets: assets,
          options: {
            useWorkflow: true,
            status: 'draft',
            unpublished: true,
            collectionName: 'blog',
            commitMessage: 'Import ' + title,
          },
        },
      }),
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t); });
    });
  }

  // Deployed (e.g. Netlify): commit the .md + all images in ONE commit to
  // `branch` via the GitHub Git Data API (blobs → tree → commit → update ref),
  // using the token from the signed-in CMS session. The post lands as a draft
  // (draft:true), so it's added but not published until an editor publishes it.
  function persistViaGitHub(slug, raw, assets, title) {
    var ref = 'heads/' + BRANCH;
    // Import lands on its own branch — no commit to main, no PR.
    var branch = 'cms/blog/' + slug;
    var baseCommit, baseTree;
    var files = [{ path: 'src/content/blog/' + slug + '.mdx', content: raw, encoding: 'utf-8' }].concat(
      assets.map(function (a) { return { path: a.path, content: a.content, encoding: 'base64' }; }),
    );
    return gh('/repos/' + REPO + '/git/ref/' + ref)
      .then(function (r) {
        baseCommit = r.object.sha;
        return gh('/repos/' + REPO + '/git/commits/' + baseCommit);
      })
      .then(function (c) {
        baseTree = c.tree.sha;
        return Promise.all(
          files.map(function (f) {
            return gh('/repos/' + REPO + '/git/blobs', {
              method: 'POST',
              body: JSON.stringify({ content: f.content, encoding: f.encoding }),
            }).then(function (b) {
              return { path: f.path, mode: '100644', type: 'blob', sha: b.sha };
            });
          }),
        );
      })
      .then(function (tree) {
        return gh('/repos/' + REPO + '/git/trees', {
          method: 'POST',
          body: JSON.stringify({ base_tree: baseTree, tree: tree }),
        });
      })
      .then(function (t) {
        return gh('/repos/' + REPO + '/git/commits', {
          method: 'POST',
          body: JSON.stringify({ message: 'Import ' + title, tree: t.sha, parents: [baseCommit] }),
        });
      })
      .then(function (commit) {
        // Create the per-post branch at this commit (parent = main HEAD, so the
        // branch is main + the import). If it already exists, move it there.
        return gh('/repos/' + REPO + '/git/refs', {
          method: 'POST',
          body: JSON.stringify({ ref: 'refs/heads/' + branch, sha: commit.sha }),
        }).catch(function () {
          return gh('/repos/' + REPO + '/git/refs/heads/' + branch, {
            method: 'PATCH',
            body: JSON.stringify({ sha: commit.sha, force: true }),
          });
        });
      })
      .then(function () {
        return { branch: branch };
      });
  }

  // Pick the backend: local proxy if running, else the GitHub API.
  function persist(slug, raw, assets, title) {
    return proxyReachable().then(function (ok) {
      if (ok) return persistViaProxy(slug, raw, assets, title);
      if (githubToken()) return persistViaGitHub(slug, raw, assets, title);
      throw new Error('No local proxy and not signed in to GitHub — cannot import.');
    });
  }

  async function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);
    var mdFile = files.find(function (f) { return /\.mdx?$/i.test(f.name); });
    if (!mdFile) { alert('No .md/.mdx file in the selected folder.'); return; }
    var topDir = (mdFile.webkitRelativePath || mdFile.name).split('/')[0];

    // Every image anywhere in the picked folder (not just assets/).
    var imageFiles = files.filter(function (f) { return IMG_RE.test(f.name); });
    var imageNames = imageFiles.map(function (f) { return f.name; });

    setStatus('Parsing…');
    var raw = await readText(mdFile);
    var norm = normalize(raw, topDir, imageNames);

    var assets = [];
    for (var i = 0; i < imageFiles.length; i++) {
      setStatus('Reading images (' + (i + 1) + '/' + imageFiles.length + ')…');
      var name = imageFiles[i].name;
      assets.push({ path: 'public/uploads/' + norm.slug + '/' + name, content: await readBase64(imageFiles[i]), encoding: 'base64' });
    }

    setStatus('Writing entry…');
    var result = await persist(norm.slug, norm.raw, assets, norm.title);
    setStatus('');
    if (result && result.branch) {
      // Deployed path: the import went to its own branch (not main, no PR).
      alert(
        'Imported "' + norm.title + '" to branch "' + result.branch + '" (' + assets.length +
          ' images). It is NOT on main — open/merge that branch when you want to publish.',
      );
    } else {
      // Local proxy path: written to disk; reload so it appears in the list.
      alert('Imported "' + norm.title + '" as a draft (' + assets.length + ' images). Reloading…');
      location.reload();
    }
  }

  // ---- UI ----------------------------------------------------------------
  var statusEl;
  function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }

  function mount() {
    if (document.getElementById('igc-import-btn')) return;
    if (!document.body) return setTimeout(mount, 300);

    var input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.multiple = true;
    input.style.display = 'none';
    input.addEventListener('change', function () {
      handleFiles(input.files).catch(function (e) {
        setStatus('');
        alert('Import failed: ' + (e && e.message ? e.message : e));
        console.error('[import]', e);
      });
      input.value = '';
    });

    var btn = document.createElement('button');
    btn.id = 'igc-import-btn';
    btn.type = 'button';
    btn.textContent = '⬆ Import article';
    btn.title = 'Import a colocated article folder (.md + assets/) as a draft';
    btn.style.cssText =
      'position:fixed;right:20px;bottom:20px;z-index:99999;padding:10px 16px;border:0;border-radius:8px;' +
      'background:#2a7de1;color:#fff;font:600 14px/1 sans-serif;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.25)';
    btn.addEventListener('click', function () {
      // Local dev uses the proxy; on the deployed site it commits via the
      // GitHub API using the signed-in session. Allow either.
      proxyReachable().then(function (ok) {
        if (ok || githubToken()) {
          input.click();
        } else {
          alert('Import needs the local proxy (npm run cms:proxy) or being signed in to GitHub in the CMS.');
        }
      });
    });

    statusEl = document.createElement('div');
    statusEl.style.cssText =
      'position:fixed;right:20px;bottom:60px;z-index:99999;color:#2a7de1;font:600 12px/1.4 sans-serif;text-align:right';

    document.body.appendChild(input);
    document.body.appendChild(btn);
    document.body.appendChild(statusEl);
  }

  if (window.jsyaml) mount();
  else {
    // Wait for the js-yaml CDN script (added in index.html) before mounting.
    var t = setInterval(function () { if (window.jsyaml) { clearInterval(t); mount(); } }, 200);
    setTimeout(function () { clearInterval(t); if (window.jsyaml) mount(); }, 8000);
  }
})();
