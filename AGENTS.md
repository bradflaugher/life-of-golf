# Maintainer & Agent Guide — Life of Golf (`lifeofgolf.win`)

## Standard Maintenance Checklist
- **Automatic cache busting**: Never hardcode `?v=...` or hashed paths. At deploy time `scripts/fingerprint_assets.py` moves `src/`, `models/` and `vendor/` to content-hashed directories under `assets/` (cached forever), and stamps icons, the manifest and the OG image with `?v=<hash>`. `index.html` is never cached. Load files from JS relative to `import.meta.url`, not the page.
- **Startup must recover**: `404.html` keeps missing files from being served as the home page, and the boot guard in `index.html` refetches everything once if startup fails, then shows the error. `init()` must end by calling `window.__bootReady()`.
- **Visual / UI changes**: After changing gameplay art, HUD layout, or themes, run `node scripts/capture_media.mjs` to refresh `og-image.png`.
- **100% self-contained & private**: Keep all fonts, scripts, libraries, and models self-hosted with zero external runtime requests, zero trackers, and strict CSP in `_headers`.
- **Verification & PRs**: Run `node --test tests/*.test.mjs` locally, submit changes via pull request, wait for CI to pass, and merge to `main` (which deploys automatically to Cloudflare Pages).
