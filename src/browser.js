import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const INSTALL_HINT =
  'Browser checks need Playwright and axe:\n  npm i -D playwright @axe-core/playwright && npx playwright install chromium';

async function loadDeps({ needAxe }) {
  let playwright;
  let AxeBuilder = null;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error(INSTALL_HINT);
  }
  if (needAxe) {
    try {
      ({ default: AxeBuilder } = await import('@axe-core/playwright'));
    } catch {
      throw new Error(INSTALL_HINT);
    }
  }
  return { chromium: playwright.chromium, AxeBuilder };
}

async function launch(chromium) {
  try {
    return await chromium.launch();
  } catch (first) {
    // Fall back to an installed Chrome when Playwright's own build is missing.
    try {
      return await chromium.launch({ channel: 'chrome' });
    } catch {
      throw first;
    }
  }
}

function slug(u) {
  const { pathname } = new URL(u);
  const s = pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return s || 'home';
}

const IMPACT_TO_SEVERITY = { critical: 'error', serious: 'error', moderate: 'warn', minor: 'warn' };

export async function runBrowserChecks({ urls, toFetch, a11y, screenshotsDir, widths, a11yLimit, screenshotLimit, onProgress = () => {} }) {
  const { chromium, AxeBuilder } = await loadDeps({ needAxe: a11y });
  const browser = await launch(chromium);
  const issues = [];
  const shots = [];
  try {
    if (a11y) {
      const list = urls.slice(0, a11yLimit);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      let n = 0;
      for (const u of list) {
        const page = await context.newPage();
        try {
          await page.goto(toFetch(u), { waitUntil: 'load', timeout: 30000 });
          const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
          for (const v of result.violations) {
            issues.push({
              url: u,
              rule: `a11y/${v.id}`,
              severity: IMPACT_TO_SEVERITY[v.impact] ?? 'warn',
              message: `${v.help} (${v.nodes.length} element${v.nodes.length === 1 ? '' : 's'}, ${v.impact})`,
            });
          }
        } catch (err) {
          issues.push({ url: u, rule: 'a11y', severity: 'error', message: `Could not run axe: ${err.message.split('\n')[0]}` });
        } finally {
          await page.close();
        }
        onProgress('a11y', ++n, list.length);
      }
      await context.close();
    }

    if (screenshotsDir) {
      await mkdir(screenshotsDir, { recursive: true });
      const list = urls.slice(0, screenshotLimit);
      let n = 0;
      for (const width of widths) {
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        for (const u of list) {
          const page = await context.newPage();
          const file = path.join(screenshotsDir, `${slug(u)}@${width}.png`);
          try {
            await page.goto(toFetch(u), { waitUntil: 'load', timeout: 30000 });
            await page.screenshot({ path: file, fullPage: true });
            shots.push({ url: u, width, file });
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (overflow > 1) {
              issues.push({ url: u, rule: 'overflow', severity: 'warn', message: `Page scrolls sideways at ${width}px (${overflow}px wider than the viewport)` });
            }
          } catch (err) {
            issues.push({ url: u, rule: 'screenshot', severity: 'warn', message: `Screenshot at ${width}px failed: ${err.message.split('\n')[0]}` });
          } finally {
            await page.close();
          }
          onProgress('screenshots', ++n, list.length * widths.length);
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  return { issues, shots };
}
