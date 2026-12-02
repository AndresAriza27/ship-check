import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPageInfo, parseAttributes } from '../src/html.js';
import { parseRobots } from '../src/sitemap.js';
import { checkHreflang } from '../src/checks.js';

test('parses attributes with any quoting', () => {
  assert.deepEqual(parseAttributes(`<link rel=canonical href='https://a.co/x?a=1&amp;b=2'>`), {
    rel: 'canonical',
    href: 'https://a.co/x?a=1&b=2',
  });
});

test('ignores tags inside HTML comments', () => {
  const info = extractPageInfo('<html lang="es"><!-- <link rel="canonical" href="https://old"> --><link rel="canonical" href="https://new"></html>');
  assert.deepEqual(info.canonicals, ['https://new']);
  assert.equal(info.lang, 'es');
});

test('reads hreflang alternates', () => {
  const info = extractPageInfo('<link rel="alternate" hreflang="es-CO" href="https://a.co/"><link rel="alternate" type="application/rss+xml" href="/feed">');
  assert.deepEqual(info.alternates, [{ hreflang: 'es-co', href: 'https://a.co/' }]);
});

test('robots.txt: detects a site-wide block and sitemaps', () => {
  const r = parseRobots('User-agent: *\nDisallow: /\nSitemap: https://a.co/sitemap.xml');
  assert.equal(r.blocksEverything, true);
  assert.deepEqual(r.sitemaps, ['https://a.co/sitemap.xml']);
});

test('robots.txt: a block for one bot is not a site-wide block', () => {
  assert.equal(parseRobots('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /').blocksEverything, false);
});

test('hreflang: rejects invalid codes', () => {
  const page = { url: 'https://a.co/', info: { alternates: [{ hreflang: 'english', href: 'https://a.co/' }, { hreflang: 'x-default', href: 'https://a.co/' }] } };
  const issues = checkHreflang(page, new Map());
  assert.ok(issues.some((i) => /Invalid hreflang code "english"/.test(i.message)));
});
