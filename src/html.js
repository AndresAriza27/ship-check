// Small, dependency-free HTML helpers. They only read the tags ship-check
// needs (<html>, <title>, <link>, <meta>, <h1>), so a full parser is overkill.

const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

export function parseAttributes(tag) {
  const body = tag.replace(/^<\s*[a-zA-Z0-9-]+/, '').replace(/\/?>$/, '');
  const attrs = {};
  for (const m of body.matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

export function findTags(html, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  return [...stripComments(html).matchAll(re)].map((m) => parseAttributes(m[0]));
}

export function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

export function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function extractPageInfo(html) {
  const clean = stripComments(html);
  const htmlTag = findTags(clean, 'html')[0] ?? {};
  const links = findTags(clean, 'link');
  const metas = findTags(clean, 'meta');

  const rels = (l) => (l.rel ?? '').toLowerCase().split(/\s+/);
  const canonicals = links.filter((l) => rels(l).includes('canonical')).map((l) => l.href);
  const alternates = links
    .filter((l) => rels(l).includes('alternate') && l.hreflang)
    .map((l) => ({ hreflang: l.hreflang.toLowerCase(), href: l.href }));

  const metaByName = (name) =>
    metas.filter((m) => (m.name ?? '').toLowerCase() === name).map((m) => m.content ?? '');

  const titleMatch = clean.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const h1Count = (clean.match(/<h1\b/gi) ?? []).length;

  return {
    lang: htmlTag.lang ?? null,
    title: titleMatch ? decodeEntities(titleMatch[1]).trim() : null,
    description: metaByName('description')[0] ?? null,
    robots: [...metaByName('robots'), ...metaByName('googlebot')].join(',').toLowerCase(),
    canonicals,
    alternates,
    h1Count,
  };
}
