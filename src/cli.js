import { parseArgs } from 'node:util';
import { readFile, writeFile, appendFile, access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runChecks } from './run.js';
import { formatText, formatJson, formatGithub, formatMarkdown, formatHtml, BRAND_LINE } from './report.js';

const require = createRequire(import.meta.url);
const { version } = require('../package.json');

const HELP = `ship-check ${version}
Checks a website before you release it: status codes, canonical, hreflang,
robots, sitemap, and optionally accessibility (axe) and screenshots.

Usage
  ship-check <url> [options]

Options
  --routes <file>             Check the paths in this file (one per line) instead of the sitemap
  --production-origin <url>   Origin the pages should declare in canonical and hreflang,
                              when <url> is a preview or localhost
  --a11y                      Run axe accessibility checks (needs playwright, @axe-core/playwright)
  --a11y-limit <n>            Max pages for axe (default 50)
  --screenshots <dir>         Save full-page screenshots to <dir>
  --widths <list>             Screenshot widths (default 360,1440,1905)
  --screenshot-limit <n>      Max pages to screenshot (default 10)
  --report <file>             Write an HTML report
  --format <text|json|github> Output format (default text)
  --json                      Same as --format json
  --strict                    Fail on warnings too
  --max <n>                   Max URLs to check (default 500)
  --concurrency <n>           Parallel requests (default 8)
  --timeout <ms>              Per-request timeout (default 15000)
  --config <file>             Config file (default ship-check.config.json if present)
  -v, --version               Print the version
  -h, --help                  Print this help

${BRAND_LINE}`;

const OPTIONS = {
  routes: { type: 'string' },
  'production-origin': { type: 'string' },
  a11y: { type: 'boolean' },
  'a11y-limit': { type: 'string' },
  screenshots: { type: 'string' },
  widths: { type: 'string' },
  'screenshot-limit': { type: 'string' },
  report: { type: 'string' },
  format: { type: 'string' },
  json: { type: 'boolean' },
  strict: { type: 'boolean' },
  max: { type: 'string' },
  concurrency: { type: 'string' },
  timeout: { type: 'string' },
  config: { type: 'string' },
  version: { type: 'boolean', short: 'v' },
  help: { type: 'boolean', short: 'h' },
};

async function exists(f) {
  try {
    await access(f);
    return true;
  } catch {
    return false;
  }
}

const toInt = (v, name) => {
  if (v === undefined) return undefined;
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} must be a positive number`);
  return n;
};

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (err) {
    console.error(err.message);
    console.error('Run ship-check --help for usage');
    return 2;
  }
  const { values: flags, positionals } = parsed;
  if (flags.help) {
    console.log(HELP);
    return 0;
  }
  if (flags.version) {
    console.log(version);
    return 0;
  }

  const configPath = flags.config ?? ((await exists('ship-check.config.json')) ? 'ship-check.config.json' : null);
  const config = configPath ? JSON.parse(await readFile(configPath, 'utf8')) : {};
  const pick = (flag, key) => flags[flag] ?? config[key];

  const baseUrl = positionals[0] ?? config.url;
  if (!baseUrl) {
    console.error('Missing URL. Example: ship-check https://example.com');
    return 2;
  }
  try {
    new URL(baseUrl);
  } catch {
    console.error(`Not a valid URL: ${baseUrl}`);
    return 2;
  }

  let routes = config.routes ?? null;
  if (flags.routes) {
    routes = (await readFile(flags.routes, 'utf8')).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  }

  const format = flags.json ? 'json' : pick('format', 'format') ?? 'text';
  const strict = flags.strict ?? config.strict ?? false;
  const widthsRaw = pick('widths', 'widths') ?? '360,1440,1905';
  const widths = (Array.isArray(widthsRaw) ? widthsRaw : String(widthsRaw).split(',')).map((w) => Number.parseInt(w, 10)).filter(Boolean);
  const showProgress = format === 'text' && process.stderr.isTTY;

  let result;
  try {
    result = await runChecks({
      baseUrl,
      routes,
      productionOrigin: pick('production-origin', 'productionOrigin') ?? null,
      concurrency: toInt(pick('concurrency', 'concurrency'), 'concurrency') ?? 8,
      timeoutMs: toInt(pick('timeout', 'timeout'), 'timeout') ?? 15000,
      max: toInt(pick('max', 'max'), 'max') ?? 500,
      onProgress: showProgress ? (n, total) => process.stderr.write(`\rChecking URLs ${n}/${total}`) : undefined,
    });
  } catch (err) {
    console.error(`ship-check failed: ${err.message}`);
    return 2;
  }
  if (showProgress) process.stderr.write('\r\x1b[K');

  let shots = [];
  const a11y = flags.a11y ?? config.a11y ?? false;
  const screenshotsDir = pick('screenshots', 'screenshots');
  if (a11y || screenshotsDir) {
    try {
      const { runBrowserChecks } = await import('./browser.js');
      const browser = await runBrowserChecks({
        urls: result.urls.filter((u) => u.status === 200).map((u) => u.url),
        toFetch: result.map.toFetch,
        a11y,
        screenshotsDir,
        widths,
        a11yLimit: toInt(pick('a11y-limit', 'a11yLimit'), 'a11y-limit') ?? 50,
        screenshotLimit: toInt(pick('screenshot-limit', 'screenshotLimit'), 'screenshot-limit') ?? 10,
        onProgress: showProgress ? (stage, n, total) => process.stderr.write(`\rRunning ${stage} ${n}/${total}`) : undefined,
      });
      if (showProgress) process.stderr.write('\r\x1b[K');
      result.issues.push(...browser.issues);
      result.durationMs = Date.now() - Date.parse(result.checkedAt);
      shots = browser.shots;
    } catch (err) {
      console.error(err.message);
      return 2;
    }
  }

  if (format === 'json') console.log(formatJson(result, { version }));
  else if (format === 'github') {
    const annotations = formatGithub(result);
    if (annotations) console.log(annotations);
    console.log(formatText(result, { version }));
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `${formatMarkdown(result, { version })}\n`);
    }
  } else console.log(formatText(result, { version }));

  const reportPath = pick('report', 'report');
  if (reportPath) {
    await writeFile(reportPath, formatHtml(result, { version, reportPath, shots }));
    if (format === 'text') console.log(`Report saved to ${reportPath}`);
  }

  const errors = result.issues.filter((i) => i.severity === 'error').length;
  const warnings = result.issues.length - errors;
  return errors > 0 || (strict && warnings > 0) ? 1 : 0;
}
