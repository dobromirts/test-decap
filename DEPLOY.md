# Deploying this Decap POC

## TL;DR on hosting

| Host | Blog (public pages) | `/admin` UI loads | Editing (saving) works |
| --- | --- | --- | --- |
| **GitHub Pages** | ✅ | ✅ (static SPA) | ⚠️ only with an external GitHub OAuth relay |
| **Netlify** | ✅ | ✅ | ✅ (easiest — built-in Git Gateway / Identity) |
| **Vercel** | ✅ | ✅ | ✅ (add a small OAuth function) |

Unlike Keystatic, Decap's admin is a **static single-page app** — it runs
entirely in the browser, so **any static host (including GitHub Pages) can serve
both the blog and the CMS UI.** The catch is **authentication for saving edits.**

### The editing/auth catch (read this)

The current `public/admin/config.yml` uses:
```yaml
backend: { name: git-gateway }
local_backend: true
```
- `local_backend: true` only works on your machine, with `npm run cms:proxy`
  running. It does nothing on a deployed site.
- `git-gateway` needs **Netlify Identity**, which Netlify has stopped enabling
  for new sites.

So on a **real** environment, to let testers save content you must switch to the
**GitHub backend**:
```yaml
backend:
  name: github
  repo: your-org/your-repo
  branch: main
```
GitHub's OAuth sign-in needs a server-side callback to exchange the code for a
token. **GitHub Pages can't run that callback.** Your options:

- **Netlify** — enable Identity + Git Gateway (if still available on your account)
  or use Netlify's OAuth; zero extra infra. *Simplest path for "others can edit."*
- **A tiny OAuth relay** — a serverless function (Vercel/Cloudflare/AWS) or a
  community relay. Point `base_url` in `config.yml` at it.
- **No relay** — testers can still **view the blog** and **open the admin UI**,
  but can only *save* by running the CMS locally (`npm run cms:proxy` + `npm run
  dev`). Fine if the POC is "look at the migrated content + try the editor UI."

## Recommended for "others test on a real environment": Netlify

1. Push this folder to a GitHub repo.
2. In Netlify: **New site from Git**, build command `npm run build`, publish
   directory `dist`.
3. Set env var `SITE_URL` to the Netlify URL (canonical/OG tags).
4. Switch `config.yml` `backend` to `github` (see above) **or** enable Netlify
   Identity + Git Gateway.
5. Editors visit `https://your-site/admin/`, sign in, and saves open a PR /
   commit (editorial workflow is already on).

## GitHub Pages — genuinely works for viewing; editing needs the relay above

Good enough if the POC goal is "share the migrated blog + let people click around
the admin." Two things to handle:

- **Base path:** a project site serves at `user.github.io/repo/`, but this project
  uses root-absolute links (`/blog/…`, `/uploads/…`, `/admin/…`). Use a
  **user/org site** (`user.github.io`) or a **custom domain** so the base stays
  `/` and nothing breaks.
- **Preview assets:** regenerate them before building (see below).

A ready-to-use workflow is included at `.github/workflows/deploy.yml`.

## Build — regenerate the admin preview assets first

The admin preview pane loads generated files that are **not** produced by
`astro build`. Always run:
```bash
npm install
npm run build:preview        # -> public/admin/igc-preview.js + igc-preview.css
npm run build                # -> dist/  (the static site)
npm run build:preview-css    # -> public/admin/site-preview.css (reads dist/)
```
Commit the regenerated `public/admin/*.css|js` so the deployed admin preview
matches the site. (The included workflow runs these in order.)

## Before deploying — checklist

- [ ] `npm install` (standalone; all deps from npm).
- [ ] `backend` switched from `git-gateway`/`local_backend` to `github` for a
      public editable site (or Netlify Identity).
- [ ] `SITE_URL` set in the host.
- [ ] Preview assets regenerated and committed (`build:preview`, `build:preview-css`).
- [ ] If GitHub Pages: root base path (user site or custom domain).
