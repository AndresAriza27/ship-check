import { extractPageInfo } from './html.js';
import { readSitemap, parseRobots } from './sitemap.js';
import {
  normalizeUrl, checkStatus, checkHead, checkHreflang, checkRobotsTxt, checkSitemapHosts,
} from './checks.js';

export const USER_AGENT = 'ship-check (+https://github.com/AndresAriza27/ship-check)';

function makeFetcher({ timeoutMs }) {
  return async (url, { redirect = 'follow' } = {}) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, {
        redirect,
        signal: ctrl.signal,
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xml;q=0.9,*/*;q=0.8' },
      });
    } finally {
      clearTimeout(timer);
    }
  };
}

export function describeError(err, timeoutMs) {
  if (err.name === 'AbortError') return `Timed out after ${timeoutMs} ms`;
  const cause = err.cause;
  if (cause?.code === 'ENOTFOUND') return `Host not found (${cause.hostname ?? 'DNS lookup failed'})`;
  if (cause?.code) return `${err.message}: ${cause.code}`;
  return err.message;
}

async function pool(items, size, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

// Maps URLs between the site you fetch (a preview or localhost) and the
// production origin the pages are expected to declare in canonical/hreflang.
function originMapper(baseUrl, productionOrigin) {
  const base = new URL(baseUrl).origin;
  const prod = productionOrigin ? new URL(productionOrigin).origin : null;
  return {
    toFetch(u) {
      if (!prod) return u;
      return u.startsWith(prod) ? base + u.slice(prod.length) : u;
    },
    toExpected(u) {
      if (!prod) return u;
      return u.startsWith(base) ? prod + u.slice(base.length) : u;
    },
  };
}

export async function runChecks(options) {
  const {
    baseUrl,
    routes = null,
    productionOrigin = null,
    concurrency = 8,
    timeoutMs = 15000,
    max = 500,
    onProgress = () => {},
  } = options;

  const fetcher = makeFetcher({ timeoutMs });
  const map = originMapper(baseUrl, productionOrigin);
  const issues = [];
  const started = Date.now();

  // robots.txt
  let robotsSitemaps = [];
  try {
    const res = await fetcher(new URL('/robots.txt', baseUrl).toString());
    const text = res.ok ? await res.text() : '';
    const parsed = parseRobots(text);
    robotsSitemaps = parsed.sitemaps;
    issues.push(...checkRobotsTxt({ baseUrl, status: res.status, parsed }));
  } catch (err) {
    issues.push({ url: new URL('/robots.txt', baseUrl).toString(), rule: 'robots-txt', severity: 'warn', message: `Could not fetch robots.txt (${describeError(err, timeoutMs)})` });
  }

  // URL list
  let expectedUrls;
  if (routes) {
    expectedUrls = routes.map((r) => map.toExpected(new URL(r, baseUrl).toString()));
  } else {
    const sitemapUrl = robotsSitemaps[0] ? map.toFetch(robotsSitemaps[0]) : new URL('/sitemap.xml', baseUrl).toString();
    try {
      expectedUrls = await readSitemap(sitemapUrl, (u) => fetcher(map.toFetch(u)));
    } catch (err) {
      issues.push({ url: sitemapUrl, rule: 'sitemap', severity: 'error', message: describeError(err, timeoutMs) });
      expectedUrls = [map.toExpected(new URL('/', baseUrl).toString())];
    }
    if (expectedUrls.length === 0) {
      issues.push({ url: sitemapUrl, rule: 'sitemap', severity: 'error', message: 'Sitemap has no URLs' });
    }
    issues.push(...checkSitemapHosts(productionOrigin ?? baseUrl, expectedUrls));
  }

  expectedUrls = [...new Set(expectedUrls.map(normalizeUrl))];
  const truncated = expectedUrls.length > max;
  if (truncated) expectedUrls = expectedUrls.slice(0, max);

  const pages = new Map();
  let done = 0;
  const total = () => expectedUrls.length;

  async function load(expected) {
    const key = normalizeUrl(expected);
    if (pages.has(key)) return pages.get(key);
    const page = { url: expected, status: 0, info: null, location: null, ms: 0 };
    pages.set(key, page);
    const t0 = Date.now();
    try {
      const res = await fetcher(map.toFetch(expected), { redirect: 'manual' });
      page.status = res.status;
      page.location = res.headers.get('location');
      const type = res.headers.get('content-type') ?? '';
      if (res.status === 200 && type.includes('html')) page.info = extractPageInfo(await res.text());
      else await res.arrayBuffer().catch(() => {});
    } catch (err) {
      page.status = 0;
      page.error = describeError(err, timeoutMs);
    }
    page.ms = Date.now() - t0;
    return page;
  }

  await pool(expectedUrls, concurrency, async (u) => {
    await load(u);
    onProgress(++done, total());
  });

  // Load hreflang targets that were not in the list so return tags can be checked.
  const extra = new Set();
  for (const p of pages.values()) {
    for (const a of p.info?.alternates ?? []) {
      if (/^https?:\/\//i.test(a.href) && !pages.has(normalizeUrl(a.href))) extra.add(a.href);
    }
  }
  await pool([...extra], concurrency, load);

  const sitemapSet = new Set(expectedUrls);
  for (const u of expectedUrls) {
    const page = pages.get(u);
    if (page.error) {
      issues.push({ url: u, rule: 'status', severity: 'error', message: page.error });
      continue;
    }
    issues.push(...checkStatus(page));
    if (page.info) {
      issues.push(...checkHead(page, { inSitemap: sitemapSet.has(u) }));
      issues.push(...checkHreflang(page, pages));
    }
  }

  return {
    baseUrl,
    productionOrigin,
    checkedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    urls: expectedUrls.map((u) => {
      const p = pages.get(u);
      return { url: u, status: p.status, ms: p.ms };
    }),
    truncated,
    issues,
    map,
  };
}
