import path from 'node:path';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const red = c(31);
const yellow = c(33);
const green = c(32);
const dim = c(2);
const bold = c(1);

export const BRAND_LINE = 'by Aures Software · https://www.auressoftware.com';

function counts(issues) {
  return {
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warn').length,
  };
}

function groupByUrl(issues) {
  const map = new Map();
  for (const i of issues) {
    if (!map.has(i.url)) map.set(i.url, []);
    map.get(i.url).push(i);
  }
  return map;
}

export function formatText(result, { version }) {
  const { issues, urls } = result;
  const { errors, warnings } = counts(issues);
  const lines = [];
  lines.push(`${bold('ship-check')} ${version} ${dim(BRAND_LINE)}`);
  lines.push(`${dim('Site:')} ${result.baseUrl}${result.productionOrigin ? dim(` (expecting ${result.productionOrigin})`) : ''}`);
  lines.push('');

  const ruleWidth = Math.max(8, ...issues.map((i) => i.rule.length));
  for (const [url, list] of groupByUrl(issues)) {
    lines.push(bold(url));
    for (const i of [...list].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1))) {
      const sev = i.severity === 'error' ? red('error') : yellow('warn ');
      lines.push(`  ${sev}  ${dim(i.rule.padEnd(ruleWidth))}  ${i.message}`);
    }
    lines.push('');
  }

  const secs = (result.durationMs / 1000).toFixed(1);
  const summary = `${urls.length} URLs · ${errors} error${errors === 1 ? '' : 's'} · ${warnings} warning${warnings === 1 ? '' : 's'} · ${secs} s`;
  if (errors === 0 && warnings === 0) lines.push(green(`All clear. ${summary}`));
  else lines.push(errors ? red(summary) : yellow(summary));
  if (result.truncated) lines.push(yellow('Only the first URLs were checked. Raise the limit with --max'));
  return lines.join('\n');
}

export function formatJson(result, { version }) {
  const { map, ...rest } = result;
  return JSON.stringify({ tool: 'ship-check', version, ...rest, summary: counts(result.issues) }, null, 2);
}

const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export function formatGithub(result) {
  return result.issues
    .map((i) => `::${i.severity === 'error' ? 'error' : 'warning'} title=ship-check ${i.rule}::${escapeData(`${i.url}: ${i.message}`)}`)
    .join('\n');
}

export function formatMarkdown(result, { version }) {
  const { errors, warnings } = counts(result.issues);
  const out = [];
  out.push(`### ship-check: ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`);
  out.push('');
  out.push(`Checked ${result.urls.length} URLs on ${result.baseUrl} in ${(result.durationMs / 1000).toFixed(1)} s.`);
  if (result.issues.length) {
    out.push('');
    out.push('| Severity | Rule | URL | Message |');
    out.push('| --- | --- | --- | --- |');
    for (const i of result.issues) {
      out.push(`| ${i.severity} | \`${i.rule}\` | ${i.url} | ${i.message.replace(/\|/g, '\\|')} |`);
    }
  }
  out.push('');
  out.push(`<sub>ship-check ${version}, an open-source tool by [Aures Software](https://www.auressoftware.com)</sub>`);
  return out.join('\n');
}

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export function formatHtml(result, { version, reportPath, shots = [] }) {
  const { errors, warnings } = counts(result.issues);
  const groups = groupByUrl(result.issues);
  const rel = (f) => path.relative(path.dirname(path.resolve(reportPath)), path.resolve(f)).split(path.sep).join('/');
  const shotsByUrl = new Map();
  for (const s of shots) {
    if (!shotsByUrl.has(s.url)) shotsByUrl.set(s.url, []);
    shotsByUrl.get(s.url).push(s);
  }
  const state = errors ? 'fail' : warnings ? 'warn' : 'pass';
  const label = errors ? 'Not ready to ship' : warnings ? 'Ready, with warnings' : 'Ready to ship';

  const rows = result.urls.map((u) => {
    const list = [...(groups.get(u.url) ?? [])].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
    const e = list.filter((i) => i.severity === 'error').length;
    const w = list.length - e;
    const pics = (shotsByUrl.get(u.url) ?? [])
      .map((s) => `<a href="${esc(rel(s.file))}" class="shot">${s.width}px</a>`).join('');
    const details = list.length
      ? `<ul>${list.map((i) => `<li class="${i.severity}"><code>${esc(i.rule)}</code> ${esc(i.message)}</li>`).join('')}</ul>`
      : '';
    return `<tr class="${e ? 'fail' : w ? 'warn' : 'pass'}"><td><a href="${esc(u.url)}">${esc(u.url)}</a>${details}</td><td>${u.status}</td><td>${e}</td><td>${w}</td><td>${pics}</td></tr>`;
  }).join('\n');

  const siteIssues = [...groups.entries()].filter(([url]) => !result.urls.some((u) => u.url === url));
  const siteBlock = siteIssues.length
    ? `<section><h2>Site-wide</h2><ul>${siteIssues.flatMap(([url, list]) => list.map((i) => `<li class="${i.severity}"><code>${esc(i.rule)}</code> ${esc(i.message)} <span class="muted">${esc(url)}</span></li>`)).join('')}</ul></section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ship-check report for ${esc(result.baseUrl)}</title>
<style>
  :root { --ink:#16181d; --muted:#6b7280; --line:#e5e7eb; --bg:#fafaf9; --err:#b42318; --warn:#a15c07; --ok:#067647; }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color:var(--ink); background:var(--bg); }
  main { max-width: 1100px; margin: 0 auto; padding: 40px 24px 64px; }
  header { display:flex; flex-wrap:wrap; gap:16px; align-items:flex-end; justify-content:space-between; border-bottom:1px solid var(--line); padding-bottom:20px; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  h2 { font-size: 18px; margin: 32px 0 8px; }
  .muted { color: var(--muted); }
  .badge { font-weight:600; padding:6px 12px; border-radius:999px; }
  .badge.pass { background:#ecfdf3; color:var(--ok); } .badge.warn { background:#fffaeb; color:var(--warn); } .badge.fail { background:#fef3f2; color:var(--err); }
  .stats { display:flex; gap:24px; margin-top:20px; }
  .stats b { display:block; font-size:24px; }
  table { width:100%; border-collapse:collapse; margin-top:12px; background:#fff; border:1px solid var(--line); }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { font-size:13px; color:var(--muted); font-weight:600; }
  td:first-child { overflow-wrap: anywhere; }
  tr.fail td:first-child { border-left:3px solid var(--err); } tr.warn td:first-child { border-left:3px solid var(--warn); } tr.pass td:first-child { border-left:3px solid var(--ok); }
  ul { margin:6px 0 0; padding-left:18px; } li.error { color:var(--err); } li.warn { color:var(--warn); }
  code { font-size: 12px; background:#f3f4f6; color:var(--ink); padding:1px 5px; border-radius:4px; }
  a { color: inherit; }
  .shot { display:inline-block; margin:0 6px 4px 0; font-size:12px; }
  footer { margin-top:48px; padding-top:16px; border-top:1px solid var(--line); font-size:13px; color:var(--muted); }
</style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>ship-check report</h1>
      <div class="muted">${esc(result.baseUrl)} · ${esc(new Date(result.checkedAt).toUTCString())}</div>
    </div>
    <span class="badge ${state}">${label}</span>
  </header>
  <div class="stats">
    <div><b>${result.urls.length}</b><span class="muted">URLs</span></div>
    <div><b>${errors}</b><span class="muted">errors</span></div>
    <div><b>${warnings}</b><span class="muted">warnings</span></div>
    <div><b>${(result.durationMs / 1000).toFixed(1)} s</b><span class="muted">duration</span></div>
  </div>
  ${siteBlock}
  <h2>Pages</h2>
  <table>
    <thead><tr><th>URL</th><th>Status</th><th>Errors</th><th>Warnings</th><th>Screenshots</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
  <footer>
    Made with <a href="https://github.com/AndresAriza27/ship-check">ship-check</a> ${esc(version)}, an open-source release checker by
    <a href="https://www.auressoftware.com">Aures Software</a>, a web studio in Zipaquirá, Colombia.
  </footer>
</main>
</body>
</html>
`;
}
