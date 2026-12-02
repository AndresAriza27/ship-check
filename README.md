# ship-check

[![CI](https://github.com/AndresAriza27/ship-check/actions/workflows/ci.yml/badge.svg)](https://github.com/AndresAriza27/ship-check/actions/workflows/ci.yml)

One command that tells you if a website is ready to release: status codes, canonical tags, hreflang, robots, sitemap, accessibility and screenshots.

```bash
npx github:AndresAriza27/ship-check https://your-site.com
```

![ship-check output in a terminal](docs/terminal.png)

*En español: revisa un sitio web antes de publicarlo (estados HTTP, canonical, hreflang, robots, sitemap, accesibilidad y capturas) con un solo comando.*

## Why it exists

At [Aures Software](https://www.auressoftware.com) we build bilingual websites for small businesses, and a lot of what we write is drafted with AI assistants. The code usually compiles. What breaks is quieter: a page that redirects but is still in the sitemap, an English page that forgot its `hreflang` return tag, a `noindex` left over from staging, an image without `alt`. None of that shows up in a build, and Search Console only tells you after Google has crawled it.

So before every release of auressoftware.com we ran a route checker over the sitemap. ship-check is that script, cleaned up so it works on any site.

## What it checks

| Check | Fails when |
| --- | --- |
| Status | A URL in the sitemap returns anything other than 200, including redirects |
| Canonical | It's missing, relative, duplicated, or points to another URL |
| hreflang | Invalid language code, relative URL, missing return tag, target returns an error. Missing `x-default` is a warning |
| Robots | A page in the sitemap has `noindex`, or `robots.txt` blocks every crawler |
| Sitemap | It can't be read, it's empty, or it lists URLs from another host. Sitemap indexes are followed |
| Head | Missing `<title>` or `lang`. Long titles, missing description and zero or several `<h1>` are warnings |
| Accessibility | axe finds a WCAG 2.1 A or AA violation (`--a11y`). Critical and serious ones are errors |
| Layout | The page scrolls sideways at a screenshot width (`--screenshots`) |

Errors make the command exit with code 1, so a CI job fails. Warnings don't, unless you pass `--strict`.

## Usage

Check a live site from its sitemap:

```bash
npx github:AndresAriza27/ship-check https://your-site.com
```

Check a preview or localhost before it goes live. The pages still declare your production domain in their canonical and hreflang tags, so tell ship-check which origin to expect:

```bash
npx github:AndresAriza27/ship-check http://localhost:3000 --production-origin https://www.your-site.com
```

Check only some routes (one per line, `#` for comments):

```bash
npx github:AndresAriza27/ship-check https://your-site.com --routes routes.txt
```

Add accessibility checks, screenshots at 360, 1440 and 1905 px, and an HTML report. These need Playwright and axe next to ship-check:

```bash
npx -p playwright -p @axe-core/playwright -p github:AndresAriza27/ship-check \
  ship-check https://your-site.com --a11y --screenshots shots --report report.html
```

If Playwright's Chromium isn't installed, run `npx playwright install chromium` once, or ship-check falls back to the Chrome on your machine.

![HTML report](docs/report.png)

### In a project

```bash
npm i -D github:AndresAriza27/ship-check playwright @axe-core/playwright
```

```json
{
  "scripts": {
    "ship-check": "ship-check http://localhost:3000 --production-origin https://www.your-site.com --a11y"
  }
}
```

You can also put the options in `ship-check.config.json` at the project root. See [ship-check.config.example.json](ship-check.config.example.json).

### All options

```
--routes <file>             Check the paths in this file instead of the sitemap
--production-origin <url>   Origin expected in canonical and hreflang when <url> is a preview
--a11y                      Run axe accessibility checks
--a11y-limit <n>            Max pages for axe (default 50)
--screenshots <dir>         Save full-page screenshots to <dir>
--widths <list>             Screenshot widths (default 360,1440,1905)
--screenshot-limit <n>      Max pages to screenshot (default 10)
--report <file>             Write an HTML report
--format <text|json|github> Output format (default text)
--strict                    Fail on warnings too
--max <n>                   Max URLs to check (default 500)
--concurrency <n>           Parallel requests (default 8)
--timeout <ms>              Per-request timeout (default 15000)
```

## GitHub Action

Run it against every Vercel or Netlify preview. Problems show up as annotations on the pull request and as a table in the job summary.

```yaml
name: ship-check
on:
  deployment_status:

jobs:
  check:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: AndresAriza27/ship-check@v0.1.0
        with:
          url: ${{ github.event.deployment_status.target_url }}
          production-origin: https://www.your-site.com
          a11y: true
          report: ship-check-report.html
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: ship-check-report
          path: ship-check-report.html
```

## Decisions

The core checks have no dependencies. ship-check uses Node's built-in `fetch` and reads only the tags it needs, so `npx` has nothing to install. Playwright and axe load only when you ask for `--a11y` or `--screenshots`.

A redirect in the sitemap counts as an error. Google asks for the final, canonical URLs in a sitemap, so a redirect there means the sitemap is out of date.

Return tags are checked for real. ship-check downloads every hreflang target, even when it isn't in the sitemap, and confirms it links back. Without return tags, Google may ignore the hreflang set.

There are no scores. You get a list of things to fix and an exit code. Lighthouse already does scores well.

## Limits

- It reads the HTML the server sends. Tags that only appear after JavaScript runs aren't seen by the HTTP checks (axe does run in a real browser).
- It doesn't check internal links inside the page body yet. That's the next thing on the list.
- Behind a corporate proxy, Node's `fetch` needs `NODE_USE_ENV_PROXY=1` (recent Node 22 and 24 releases).

## Development

```bash
git clone https://github.com/AndresAriza27/ship-check
cd ship-check
npm test
```

Tests run against a small local site with deliberate mistakes in [test/fixture-server.js](test/fixture-server.js). Issues and pull requests are welcome.

## About

Made by [Andrés Ariza](https://github.com/AndresAriza27) at [Aures Software](https://www.auressoftware.com), a web studio in Zipaquirá, Colombia, that builds fast custom websites for small businesses. If you want a site that passes this check on day one, [write to us](mailto:hola@auressoftware.com).

Also from Aures: [human-writing-lint](https://github.com/AndresAriza27/human-writing-lint), a linter for text that sounds machine-written.

MIT License
