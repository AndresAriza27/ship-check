import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../src/run.js';
import { startFixture } from './fixture-server.js';

let site;
let result;

before(async () => {
  site = await startFixture();
  result = await runChecks({ baseUrl: site.origin });
});
after(() => site.close());

const find = (path, rule) => result.issues.filter((i) => i.url === `${site.origin}${path}` && i.rule === rule);

test('reads every URL in the sitemap', () => {
  assert.equal(result.urls.length, 6);
});

test('clean bilingual pages have no issues', () => {
  assert.deepEqual(result.issues.filter((i) => i.url === `${site.origin}/` || i.url === `${site.origin}/en`), []);
});

test('flags redirects listed in the sitemap', () => {
  const [i] = find('/old', 'status');
  assert.equal(i.severity, 'error');
  assert.match(i.message, /Redirects \(301\)/);
});

test('flags 404s', () => {
  assert.match(find('/missing', 'status')[0].message, /404/);
});

test('flags noindex pages in the sitemap', () => {
  assert.equal(find('/hidden', 'robots-meta').length, 1);
});

test('flags relative canonicals and extra h1s', () => {
  assert.match(find('/servicios', 'canonical')[0].message, /relative/);
  assert.match(find('/servicios', 'h1')[0].message, /2 <h1>/);
});

test('flags missing hreflang return tags and missing x-default', () => {
  const msgs = find('/servicios', 'hreflang').map((i) => i.message).join('\n');
  assert.match(msgs, /does not link back/);
  assert.match(msgs, /x-default/);
});

test('routes option skips the sitemap', async () => {
  const r = await runChecks({ baseUrl: site.origin, routes: ['/', '/en'] });
  assert.equal(r.urls.length, 2);
  assert.equal(r.issues.filter((i) => i.severity === 'error').length, 0);
});

test('production origin maps canonicals from a preview', async () => {
  const r = await runChecks({ baseUrl: site.origin, routes: ['/'], productionOrigin: 'https://www.example.com' });
  const canon = r.issues.find((i) => i.rule === 'canonical');
  assert.ok(canon, 'canonical mismatch expected because the fixture declares its local origin');
  assert.match(canon.message, /127\.0\.0\.1/);
  assert.equal(r.urls[0].url, 'https://www.example.com/');
});
