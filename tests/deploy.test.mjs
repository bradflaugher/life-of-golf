// The published site: staged and fingerprinted the way .github/workflows/deploy.yml does it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function publish(t, change = () => {}) {
  const site = mkdtempSync(path.join(tmpdir(), 'life-of-golf-site-'));
  t.after(() => rmSync(site, { recursive: true, force: true }));
  for (const f of ['index.html', '404.html', 'favicon.svg', 'favicon.ico', 'site.webmanifest', 'src', 'models', 'vendor']) {
    cpSync(path.join(root, f), path.join(site, f), { recursive: true });
  }
  change(site);
  execFileSync('python3', [path.join(root, 'scripts/fingerprint_assets.py'), site]);
  const [app, vendor] = ['app-', 'vendor-'].map((p) => readdirSync(path.join(site, 'assets')).find((d) => d.startsWith(p)));
  return { site, app, vendor, html: readFileSync(path.join(site, 'index.html'), 'utf8') };
}

test('all code is published at content-hashed paths that exist', (t) => {
  const { site, app, vendor, html } = publish(t);
  assert.match(app, /^app-[0-9a-f]{8}$/);
  assert.match(vendor, /^vendor-[0-9a-f]{8}$/);
  assert.ok(html.includes(`src="./assets/${app}/src/main.js"`));
  for (const dir of ['src', 'models', 'vendor']) {
    assert.doesNotMatch(html, new RegExp(`["']\\./${dir}/`), `index.html still points at ./${dir}/`);
    assert.ok(!existsSync(path.join(site, dir)));
  }
  const refs = [...html.matchAll(/["']\.\/(assets\/[^"'?]+)/g)].map((m) => m[1]);
  assert.ok(refs.length >= 4);
  for (const ref of refs) assert.ok(existsSync(path.join(site, ref)), `missing ${ref}`);
  // The model is loaded relative to the module, so it follows the code
  assert.match(readFileSync(path.join(root, 'src/main.js'), 'utf8'), /new URL\('\.\.\/models\/caddie_net\.json', import\.meta\.url\)/);
  assert.ok(existsSync(path.join(site, 'assets', app, 'models/caddie_net.json')));
});

test('changing any module changes the path of the whole app, but not of the vendored library', (t) => {
  const before = publish(t);
  const same = publish(t);
  const after = publish(t, (site) => appendFileSync(path.join(site, 'src/terrain.js'), '\n// changed\n'));
  assert.equal(same.app, before.app);
  assert.notEqual(after.app, before.app);
  assert.equal(after.vendor, before.vendor);
});

test('a missing file is a real 404, and startup is guarded', () => {
  const read = (f) => readFileSync(path.join(root, f), 'utf8');
  assert.ok(existsSync(path.join(root, '404.html')), 'without 404.html the host answers missing files with the home page');
  assert.match(read('.github/workflows/deploy.yml'), /cp index\.html 404\.html/);
  const html = read('index.html');
  assert.ok(html.indexOf('__bootReady') < html.indexOf('type="module"'), 'the guard must run before any module');
  assert.match(read('src/main.js'), /window\.__bootReady\?\.\(\)/);
});
