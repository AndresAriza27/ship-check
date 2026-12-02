import http from 'node:http';

// A tiny bilingual site with a few deliberate mistakes, used by the tests.
export function page({ lang, title, canonical, alternates = [], h1 = 1, robots = '', description = 'A page', body = '' }) {
  const alt = alternates.map(([hl, href]) => `<link rel="alternate" hreflang="${hl}" href="${href}">`).join('\n');
  return `<!doctype html><html lang="${lang}"><head>
<title>${title}</title>
<meta name="description" content="${description}">
${robots ? `<meta name="robots" content="${robots}">` : ''}
${canonical ? `<link rel="canonical" href="${canonical}">` : ''}
${alt}
</head><body><main>${'<h1>Heading</h1>'.repeat(h1)}${body}</main></body></html>`;
}

export function startFixture() {
  return new Promise((resolve) => {
    let origin = '';
    const routes = {
      '/robots.txt': () => ({ type: 'text/plain', body: `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n` }),
      '/sitemap.xml': () => ({
        type: 'application/xml',
        body: `<?xml version="1.0"?><urlset>${['/', '/en', '/servicios', '/old', '/missing', '/hidden']
          .map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`,
      }),
      '/': () => ({
        body: page({
          lang: 'es', title: 'Inicio', canonical: `${origin}/`,
          alternates: [['es', `${origin}/`], ['en', `${origin}/en`], ['x-default', `${origin}/`]],
        }),
      }),
      '/en': () => ({
        body: page({
          lang: 'en', title: 'Home', canonical: `${origin}/en`,
          alternates: [['es', `${origin}/`], ['en', `${origin}/en`], ['x-default', `${origin}/`]],
        }),
      }),
      // hreflang to /en/services, which does not link back
      '/servicios': () => ({
        body: page({
          lang: 'es', title: 'Servicios', canonical: '/servicios', h1: 2,
          body: '<img src="/team.jpg" width="400" height="200"><div style="width:900px">Tabla ancha</div>',
          alternates: [['es', `${origin}/servicios`], ['en', `${origin}/en/services`]],
        }),
      }),
      '/en/services': () => ({ body: page({ lang: 'en', title: 'Services', canonical: `${origin}/en/services` }) }),
      '/old': () => ({ status: 301, headers: { location: `${origin}/` } }),
      '/hidden': () => ({ body: page({ lang: 'es', title: 'Oculta', canonical: `${origin}/hidden`, robots: 'noindex' }) }),
    };

    const server = http.createServer((req, res) => {
      const handler = routes[req.url];
      if (!handler) {
        res.writeHead(404, { 'content-type': 'text/html' });
        res.end('<h1>Not found</h1>');
        return;
      }
      const r = handler();
      res.writeHead(r.status ?? 200, { 'content-type': r.type ?? 'text/html; charset=utf-8', ...(r.headers ?? {}) });
      res.end(r.body ?? '');
    });
    server.listen(0, '127.0.0.1', () => {
      origin = `http://127.0.0.1:${server.address().port}`;
      resolve({ origin, close: () => new Promise((r) => server.close(r)) });
    });
  });
}
