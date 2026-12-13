// Guards against the mistakes that only show up on a device: a file missing
// from the offline cache, a missing translation, a broken manifest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { STRINGS } from '../js/i18n.js';
import { CAMERA_ERROR_CODES } from '../js/camera.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const listDir = (dir) => readdirSync(new URL(dir, root)).map((name) => `${dir}/${name}`);

function swAssets() {
  const match = read('sw.js').match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(match, 'ASSETS array not found in sw.js');
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test('sw.js precaches only files that exist', () => {
  for (const asset of swAssets()) {
    const path = asset === './' ? 'index.html' : asset;
    assert.ok(existsSync(new URL(path, root)), `missing precached file: ${asset}`);
  }
});

test('sw.js precaches every shipped static file (offline support)', () => {
  const assets = new Set(swAssets());
  const shipped = [
    'index.html',
    'privacy.html',
    'manifest.webmanifest',
    ...listDir('css'),
    ...listDir('js'),
    ...listDir('icons'),
  ];
  for (const file of shipped) assert.ok(assets.has(file), `not precached: ${file}`);
});

test('every translation key used in the markup and code exists', () => {
  const keys = new Set(Object.keys(STRINGS.id));
  const used = new Set();
  for (const m of read('index.html').matchAll(/data-i18n(?:-aria|-alt)?="([^"]+)"/g)) used.add(m[1]);
  for (const file of listDir('js')) {
    for (const m of read(file).matchAll(/\bt(?:List)?\(\s*'([^']+)'/g)) used.add(m[1]);
  }
  for (const code of CAMERA_ERROR_CODES) used.add(`error.${code}.title`).add(`error.${code}.body`);
  for (const platform of ['android', 'ios', 'desktop']) used.add(`error.denied.${platform}`);

  const missing = [...used].filter((key) => !keys.has(key));
  assert.deepEqual(missing, []);
});

test('manifest is installable', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.ok(manifest.name && manifest.short_name && manifest.start_url);
  assert.ok(['standalone', 'fullscreen', 'minimal-ui'].includes(manifest.display));
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, root)), `missing ${icon.src}`);
});

test('vercel.json sets the security headers', () => {
  const config = JSON.parse(read('vercel.json'));
  const global = config.headers.find((h) => h.source === '/(.*)').headers;
  const get = (key) => global.find((h) => h.key === key)?.value ?? '';
  assert.match(get('Permissions-Policy'), /camera=\(self\)/);
  assert.match(get('Content-Security-Policy'), /script-src 'self'/);
  assert.doesNotMatch(get('Content-Security-Policy'), /unsafe-inline|unsafe-eval/);
  const sw = config.headers.find((h) => h.source === '/sw.js').headers;
  assert.ok(sw.some((h) => h.key === 'Cache-Control' && h.value === 'no-cache'));
});

test('no inline scripts or style attributes (strict CSP)', () => {
  for (const page of ['index.html', 'privacy.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, `${page}: inline <script>`);
    assert.doesNotMatch(html, /\sstyle="/, `${page}: style attribute`);
    assert.doesNotMatch(html, /\son[a-z]+="/, `${page}: inline event handler`);
  }
});
