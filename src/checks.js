// Pure checks. Each one takes data that was already fetched and returns issues,
// so they are easy to test without a network.

const HREFLANG_RE = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/i;

export function normalizeUrl(u) {
  try {
    const url = new URL(u);
    url.hash = '';
    return url.toString();
  } catch {
    return u;
  }
}

const issue = (url, rule, severity, message) => ({ url, rule, severity, message });

export function checkStatus(page) {
  const { url, status, location } = page;
  if (status >= 300 && status < 400) {
    return [issue(url, 'status', 'error', `Redirects (${status}) to ${location ?? 'unknown'}. List the final URL instead`)];
  }
  if (status !== 200) return [issue(url, 'status', 'error', `Returned ${status}`)];
  return [];
}

export function checkHead(page, { inSitemap = true } = {}) {
  const { url, info } = page;
  const out = [];

  if (!info.title) out.push(issue(url, 'title', 'error', 'Missing <title>'));
  else if (info.title.length > 65) out.push(issue(url, 'title', 'warn', `Title is ${info.title.length} characters; search results cut it near 60`));

  if (!info.description) out.push(issue(url, 'description', 'warn', 'Missing meta description'));

  if (!info.lang) out.push(issue(url, 'lang', 'warn', 'Missing lang attribute on <html>'));

  if (info.h1Count === 0) out.push(issue(url, 'h1', 'warn', 'No <h1> on the page'));
  else if (info.h1Count > 1) out.push(issue(url, 'h1', 'warn', `${info.h1Count} <h1> elements on the page`));

  if (/\bnoindex\b/.test(info.robots) && inSitemap) {
    out.push(issue(url, 'robots-meta', 'error', 'Page is in the sitemap but has a noindex meta tag'));
  }

  if (info.canonicals.length === 0) {
    out.push(issue(url, 'canonical', 'warn', 'Missing canonical link'));
  } else if (info.canonicals.length > 1) {
    out.push(issue(url, 'canonical', 'error', `${info.canonicals.length} canonical links; keep one`));
  } else {
    const c = info.canonicals[0];
    if (!/^https?:\/\//i.test(c)) {
      out.push(issue(url, 'canonical', 'error', `Canonical is relative (${c}); use an absolute URL`));
    } else if (inSitemap && normalizeUrl(c) !== normalizeUrl(url)) {
      out.push(issue(url, 'canonical', 'error', `Canonical points to ${c}. Sitemap URLs should be canonical to themselves`));
    }
  }
  return out;
}

// pages: Map of normalized URL -> { status, info }
export function checkHreflang(page, pages) {
  const { url, info } = page;
  const alts = info.alternates;
  if (alts.length === 0) return [];
  const out = [];
  const seen = new Map();

  for (const alt of alts) {
    if (!HREFLANG_RE.test(alt.hreflang)) {
      out.push(issue(url, 'hreflang', 'error', `Invalid hreflang code "${alt.hreflang}"`));
    }
    if (!/^https?:\/\//i.test(alt.href)) {
      out.push(issue(url, 'hreflang', 'error', `hreflang="${alt.hreflang}" uses a relative URL (${alt.href})`));
    }
    if (seen.has(alt.hreflang) && seen.get(alt.hreflang) !== alt.href) {
      out.push(issue(url, 'hreflang', 'error', `hreflang="${alt.hreflang}" points to two different URLs`));
    }
    seen.set(alt.hreflang, alt.href);
  }

  const self = normalizeUrl(url);
  if (!alts.some((a) => normalizeUrl(a.href) === self)) {
    out.push(issue(url, 'hreflang', 'warn', 'hreflang set does not include the page itself'));
  }
  if (!seen.has('x-default')) {
    out.push(issue(url, 'hreflang', 'warn', 'No hreflang="x-default"'));
  }

  for (const alt of alts) {
    const target = normalizeUrl(alt.href);
    if (target === self) continue;
    const other = pages.get(target);
    if (!other) continue;
    if (other.status !== 200) {
      out.push(issue(url, 'hreflang', 'error', `hreflang="${alt.hreflang}" target returns ${other.status} (${alt.href})`));
      continue;
    }
    const backlinks = other.info?.alternates ?? [];
    if (!backlinks.some((b) => normalizeUrl(b.href) === self)) {
      out.push(issue(url, 'hreflang', 'error', `${alt.href} does not link back with hreflang (return tag missing)`));
    }
  }
  return out;
}

export function checkRobotsTxt({ baseUrl, status, parsed }) {
  const url = new URL('/robots.txt', baseUrl).toString();
  if (status !== 200) return [issue(url, 'robots-txt', 'warn', `robots.txt returned ${status}`)];
  const out = [];
  if (parsed.blocksEverything) out.push(issue(url, 'robots-txt', 'error', 'robots.txt blocks every crawler (Disallow: /)'));
  if (parsed.sitemaps.length === 0) out.push(issue(url, 'robots-txt', 'warn', 'robots.txt does not list a Sitemap'));
  return out;
}

export function checkSitemapHosts(baseUrl, urls) {
  const host = new URL(baseUrl).host;
  const foreign = urls.filter((u) => {
    try {
      return new URL(u).host !== host;
    } catch {
      return true;
    }
  });
  if (foreign.length === 0) return [];
  return [
    issue(new URL('/sitemap.xml', baseUrl).toString(), 'sitemap', 'warn',
      `${foreign.length} URL(s) in the sitemap use a different host than ${host} (first: ${foreign[0]})`),
  ];
}
