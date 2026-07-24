/* "Import article" button for the Decap admin.
 *
 * Browser port of scripts/import-blog.mjs. Lets an editor pick a colocated
 * article folder (an .md + an assets/ folder) and imports it as a draft:
 *   1. parse + normalize the markdown in the browser (js-yaml from CDN),
 *   2. relocate images to public/uploads/<slug>/ and rewrite their paths,
 *   3. parse STRUCTURED_RELEASE_METADATA -> release, focus_keywords -> seo,
 *   4. promote the first image to heroImage,
 *   5. write the entry + assets in one persistEntry call to the local proxy.
 *
 * Keep the transforms in sync with scripts/import-blog.mjs (two runtimes, one
 * behaviour — same pattern as preview-templates.js mirroring the site).
 *
 * Local workflow only: it talks to the decap-server proxy (localhost:8081),
 * which is what `local_backend: true` uses. On the deployed site the button
 * reports that importing is a local action (a GitHub-API path is a follow-up).
 */
(function () {
  var PROXY = 'http://localhost:8081/api/v1';
  var BRANCH = 'main';

  // ---- transforms (mirror scripts/import-blog.mjs) -----------------------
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
    var releaseLine;
    var rl = version && version.match(/^(.*?)\s*\(release line\s*(.*?)\)\s*$/i);
    if (rl) { version = rl[1].trim(); releaseLine = rl[2].trim(); }
    var bool = function (v) { return v === 'true' ? true : v === 'false' ? false : undefined; };
    var rel = {
      product: kv.product || undefined,
      version: version,
      releaseLine: releaseLine,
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
    Object.keys(rel).forEach(function (k) {
      var v = rel[k];
      if (v === undefined || (Array.isArray(v) && v.length === 0)) delete rel[k];
    });
    return Object.keys(rel).length ? rel : null;
  }

  var csv = function (v) {
    return typeof v === 'string' ? v.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
  };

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

  function normalize(raw, topDir) {
    var fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!fm) throw new Error('File has no frontmatter block');
    var data = window.jsyaml.load(fm[1]) || {};
    var body = fm[2];
    var slug = String(data.slug || topDir).trim();

    body = body.replace(/\]\(\s*\.?\/?assets\//g, '](/uploads/' + slug + '/');
    var release = parseReleaseBlock(body);
    body = body.replace(/<!--[\s\S]*?-->/g, '');
    body = body.replace(/^\s*#\s+.*(\r?\n)+/, '');

    var heroImage = data.heroImage || null;
    var firstImg = body.match(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/);
    if (!heroImage && firstImg) {
      heroImage = firstImg[1];
      body = body.replace(firstImg[0], '').replace(/^\s+/, '');
    }

    var out = {
      title: data.title,
      description: data.description || data.meta_description || firstParagraph(body),
      publishDate: data.publishDate || data.date || undefined,
      draft: data.draft != null ? data.draft : String(data.status || '').toLowerCase() === 'draft',
      author: data.author || 'Infragistics',
      heroImage: heroImage || undefined,
      section: data.section || 'Uncategorized',
      tags: Array.isArray(data.tags) ? data.tags : [],
      seo: { description: data.meta_description || undefined, keywords: csv(data.focus_keywords), noindex: false },
      release: release || undefined,
    };
    Object.keys(out).forEach(function (k) { if (out[k] === undefined) delete out[k]; });
    if (!out.seo.description) delete out.seo.description;
    if (!out.seo.keywords.length) delete out.seo.keywords;

    var fmStr = window.jsyaml.dump(out, { lineWidth: 100, quotingType: '"', forceQuotes: false }).replace(/\s+$/, '');
    var mdRaw = '---\n' + fmStr + '\n---\n' + body.replace(/^\r?\n+/, '');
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

  function persist(slug, raw, assets, title) {
    return fetch(PROXY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'persistEntry',
        params: {
          branch: BRANCH,
          dataFiles: [{ slug: slug, path: 'src/content/blog/' + slug + '.md', raw: raw }],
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

  async function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);
    var mdFile = files.find(function (f) { return /\.mdx?$/i.test(f.name); });
    if (!mdFile) { alert('No .md/.mdx file in the selected folder.'); return; }
    var topDir = (mdFile.webkitRelativePath || mdFile.name).split('/')[0];

    setStatus('Parsing…');
    var raw = await readText(mdFile);
    var norm = normalize(raw, topDir);

    var assetFiles = files.filter(function (f) { return /(^|\/)assets\//i.test(f.webkitRelativePath || ''); });
    var assets = [];
    for (var i = 0; i < assetFiles.length; i++) {
      setStatus('Reading images (' + (i + 1) + '/' + assetFiles.length + ')…');
      var name = (assetFiles[i].webkitRelativePath || assetFiles[i].name).split('/').pop();
      assets.push({ path: 'public/uploads/' + norm.slug + '/' + name, content: await readBase64(assetFiles[i]), encoding: 'base64' });
    }

    setStatus('Writing entry…');
    await persist(norm.slug, norm.raw, assets, norm.title);
    setStatus('');
    alert('Imported "' + norm.title + '" as a draft (' + assets.length + ' images). Reloading…');
    location.reload();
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
      // Not reachable on the deployed site (no local proxy).
      fetch(PROXY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"info","params":{}}' })
        .then(function (r) { if (!r.ok) throw 0; input.click(); })
        .catch(function () {
          alert('Import needs the local decap-server proxy (npm run cms:proxy). It is a local/dev action.');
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
