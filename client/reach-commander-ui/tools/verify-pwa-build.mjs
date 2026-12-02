import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, 'dist', 'reach-commander-ui', 'browser');
const baseHref = process.argv[2] ?? '/';
assert.match(baseHref, /^\/(?:[A-Za-z0-9_-]+\/)*$/);
const required = [
  'ngsw-worker.js',
  'ngsw.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

for (const path of required) {
  assert.ok(existsSync(join(output, path)), `Missing production PWA asset: ${path}`);
}

const ngsw = JSON.parse(readFileSync(join(output, 'ngsw.json'), 'utf8'));
const index = readFileSync(join(output, 'index.html'), 'utf8');
assert.ok(index.includes(`<base href="${baseHref}">`), 'Angular base href must match the runtime PathBase.');
const manifest = JSON.parse(readFileSync(join(output, 'manifest.webmanifest'), 'utf8'));
for (const field of ['start_url', 'scope']) {
  assert.equal(new URL(manifest[field], `https://example.test${baseHref}manifest.webmanifest`).pathname, baseHref);
}
const startUrl = new URL(manifest.start_url, `https://example.test${baseHref}manifest.webmanifest`);
const identity = manifest.id ? new URL(manifest.id, startUrl.origin) : startUrl;
assert.equal(identity.pathname, baseHref, 'PWA identity must remain within the application base.');
assert.equal(ngsw.index, `${baseHref}index.html`);
assert.ok(Object.keys(ngsw.hashTable).every((url) => url.startsWith(baseHref)));
assert.equal((ngsw.dataGroups ?? []).length, 0, 'API data groups must stay empty.');
for (const group of ngsw.assetGroups ?? []) {
  const urls = [...(group.urls ?? []), ...(group.patterns ?? [])];
  assert.equal(
    urls.some((url) => url.includes('/api/') || url.includes('api\\/')),
    false,
    `API responses must not appear in the ${group.name} asset group.`,
  );
}
const navigationRules = ngsw.navigationUrls ?? [];
assert.ok(navigationRules.some((entry) => !entry.positive && entry.regex.includes('api')));
const apiRule = navigationRules.find((entry) => !entry.positive && entry.regex.includes('api'));
assert.ok(apiRule, 'The generated worker must contain a negative API navigation rule.');
assert.ok(navigationRules.some((rule) => !rule.positive && new RegExp(rule.regex).test(`${baseHref}api/auth/session`)));
assert.ok(navigationRules.some((rule) => !rule.positive && new RegExp(rule.regex).test(`${baseHref}api/auth/antiforgery`)));
assert.ok(navigationRules.some((entry) => !entry.positive && entry.regex.includes('health')));
const handles = (url) => navigationRules.some((rule) => rule.positive && new RegExp(rule.regex).test(url)) &&
  !navigationRules.some((rule) => !rule.positive && new RegExp(rule.regex).test(url));
assert.equal(handles(`${baseHref}settings`), true);
for (const path of ['api', 'api/sources', 'health', 'health/']) {
  assert.equal(handles(`${baseHref}${path}`), false);
}
if (baseHref !== '/') {
  for (const path of ['/', '/settings', '/jf/web', '/rc-other/settings']) {
    assert.equal(handles(path), false);
  }
}
console.log(`ReachCommander PWA build verified at ${baseHref}.`);
