import { decodeEntities } from './html.js';

function locs(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
}

// Reads a sitemap or sitemap index and returns every page URL in it.
export async function readSitemap(url, fetcher, { maxDepth = 3, seen = new Set() } = {}) {
  if (seen.has(url) || maxDepth < 0) return [];
  seen.add(url);
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`Sitemap ${url} returned ${res.status}`);
  const xml = await res.text();
  if (/<sitemapindex\b/i.test(xml)) {
    const nested = await Promise.all(
      locs(xml).map((u) => readSitemap(u, fetcher, { maxDepth: maxDepth - 1, seen })),
    );
    return nested.flat();
  }
  return locs(xml);
}

export function parseRobots(text) {
  const sitemaps = [];
  const disallowAll = [];
  let agents = [];
  let inGroupBody = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'sitemap') {
      sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (inGroupBody) agents = [];
      agents.push(value);
      inGroupBody = false;
      continue;
    }
    inGroupBody = true;
    if (key === 'disallow' && value === '/' && agents.includes('*')) disallowAll.push(true);
  }
  return { sitemaps, blocksEverything: disallowAll.length > 0 };
}
