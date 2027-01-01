'use strict';
// Shared proxy, output-exclusion, network and completeness helpers. No dependencies.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const arr = (x) => (Array.isArray(x) ? x : []);

function proxyConfigured(env = process.env) {
  return ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].some((k) => String(env[k] || '').trim() !== '');
}
function proxySupported(version = process.versions.node) {
  const [major, minor] = String(version).replace(/^v/, '').split('.').map(Number);
  return major >= 24 || (major === 22 && minor >= 21);
}
function proxyWarning() {
  if (proxyConfigured() && !proxySupported()) {
    return 'Proxy environment variables are set, but Node ' + process.versions.node + ' cannot use them automatically. Requests are being sent directly and may fail. Upgrade to Node 22.21.0 or later in the 22.x line, or Node 24 or later, then rerun.';
  }
  return null;
}
function childEnv() {
  const env = Object.assign({}, process.env);
  if (proxyConfigured(env) && proxySupported()) env.NODE_USE_ENV_PROXY = '1';
  return env;
}
function proxyHint() {
  if (proxyWarning()) return proxyWarning();
  if (proxyConfigured()) return 'A proxy is configured through HTTP_PROXY/HTTPS_PROXY. Check that the proxy is reachable and that it allows the app host and the Supabase host. In Claude Code cloud sessions, allow both hosts in the environment\'s network access settings.';
  return 'Check network access, DNS, and HTTP_PROXY/HTTPS_PROXY/NO_PROXY settings. In Claude Code cloud sessions, allow both the app host and the Supabase host in the environment\'s network access settings.';
}

// Standalone steps must also honor the proxy. Node reads this setting only at startup.
function prepareProxy() {
  const main = require.main && path.basename(require.main.filename || '');
  if (!['run.js', 'discover.js', 'scan-secrets.js', 'check-logged-out.js'].includes(main)) return;
  if (process.argv.includes('--help') || process.argv.includes('--offline') || process.env.STRANGER_CHECK_OFFLINE === '1') return;
  const warning = proxyWarning();
  if (warning) {
    if (!process.env.STRANGER_CHECK_PROXY_WARNED) {
      console.error('Warning: ' + warning);
      process.env.STRANGER_CHECK_PROXY_WARNED = '1';
    }
    return;
  }
  if (!proxyConfigured() || main === 'run.js') return;
  if (process.env.NODE_USE_ENV_PROXY === '1' || process.execArgv.includes('--use-env-proxy') || /(?:^|\s)--use-env-proxy(?:\s|$)/.test(process.env.NODE_OPTIONS || '')) return;
  if (process.env.STRANGER_CHECK_PROXY_RESTARTED === '1') return;
  const env = childEnv();
  env.STRANGER_CHECK_PROXY_RESTARTED = '1';
  const r = cp.spawnSync(process.execPath, [...process.execArgv, require.main.filename, ...process.argv.slice(2)], { stdio: 'inherit', env });
  if (r.error) { console.error('Could not restart with proxy support: ' + r.error.message); process.exit(2); }
  process.exit(r.status == null ? 2 : r.status);
}

function describeError(err, timeoutMs) {
  if (!err) return 'Unknown network error';
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return 'Request timed out' + (timeoutMs ? ' after ' + timeoutMs + ' ms' : '');
  const parts = [String(err.message || err)];
  const seen = new Set();
  function add(e) {
    if (!e || seen.has(e)) return;
    seen.add(e);
    const m = typeof e === 'string' ? e : String(e.message || '');
    if (m && !parts.some((p) => p.includes(m))) parts.push(m);
    if (e.code && typeof e.code === 'string' && !parts.some((p) => p.includes(e.code))) parts.push(e.code);
    if (e.cause) add(e.cause);
    if (Array.isArray(e.errors)) for (const x of e.errors.slice(0, 3)) add(x);
  }
  add(err.cause);
  let text = parts.join(': ');
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) {
    const v = process.env[k];
    if (v) text = text.split(v).join('[proxy]');
  }
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[hidden]@');
}

const network = { requests: 0, responses: 0, failures: 0, errors: [] };
function track(url, res, received) {
  network.requests++;
  const proxyAuth = !!res && res.status === 407;
  if (received && !proxyAuth) network.responses++;
  if (res && (res.status === 0 || !received || proxyAuth)) {
    network.failures++;
    let host = '';
    try { host = new URL(url).host; } catch {}
    const msg = (host ? host + ': ' : '') + String(proxyAuth ? 'Proxy authentication required (HTTP 407)' : (res && res.error) || 'Request failed');
    if (!network.errors.includes(msg) && network.errors.length < 10) network.errors.push(msg);
  }
}
function networkInfo() {
  const info = Object.assign({}, network, { errors: network.errors.slice(), proxyConfigured: proxyConfigured() });
  const w = proxyWarning();
  if (w) info.proxyWarning = w;
  return info;
}

function failed(res) { return !res || res.status === 0; }
function serverError(res) { return !!res && (res.status >= 500 || [407, 408, 429].includes(res.status)); }
function inconclusive(res) { return failed(res) || serverError(res); }
function reason(res) {
  if (!res) return 'No response was recorded.';
  if (res.status === 0) return 'Request failed: ' + (res.error || 'no HTTP response') + '.';
  if (res.status === 407) return 'Proxy authentication required (HTTP 407).';
  return 'Request could not be completed (HTTP ' + res.status + ').';
}

// ---- Project scan exclusions ----
function canonical(p) {
  const abs = path.resolve(String(p));
  try { return fs.realpathSync(abs); } catch {}
  const parent = path.dirname(abs);
  if (parent === abs) return abs;
  return path.join(canonical(parent), path.basename(abs));
}
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}
const JSON_OUTPUTS = ['discovery.json', 'secrets.json', 'logged-out.json', 'results.json'];

function generatedResult(file) {
  const name = path.basename(file);
  try {
    if (JSON_OUTPUTS.includes(name)) {
      if (fs.statSync(file).size > 20_000_000) return true;
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      return !!j && (j.tool === 'stranger-check' || j.tool === 'stranger-check-lite');
    }
    if (name === 'report.md') {
      const fd = fs.openSync(file, 'r');
      try {
        const b = Buffer.alloc(100);
        const n = fs.readSync(fd, b, 0, b.length, 0);
        return /^# Stranger Check(?: Lite)? report\r?\n/.test(b.subarray(0, n).toString('utf8'));
      } finally { fs.closeSync(fd); }
    }
  } catch {}
  return false;
}
function isReportDir(dir) {
  const name = path.basename(dir).toLowerCase();
  if (/^stranger-check(?:-lite)?[-_]reports?(?:[-_].*)?$/.test(name)) return true;
  for (const n of [...JSON_OUTPUTS, 'report.md']) {
    const f = path.join(dir, n);
    try { if (fs.lstatSync(f).isFile() && generatedResult(f)) return true; } catch {}
  }
  return false;
}

let scanState = null;
function configureScan(project, dirs, explicitFiles = []) {
  const root = project ? canonical(project) : null;
  const excludedDirs = [];
  const excludedFiles = new Set();
  for (const d of dirs) {
    if (!d || typeof d !== 'string') continue;
    const c = canonical(d);
    // If output was put directly in the project root (or above it), exclude only generated files.
    if (root && inside(root, c)) {
      for (const n of [...JSON_OUTPUTS, 'report.md', 'fix-prompts.md']) excludedFiles.add(path.join(c, n));
    } else excludedDirs.push(c);
  }
  for (const f of explicitFiles) if (f && typeof f === 'string') excludedFiles.add(canonical(f));
  scanState = { root, excludedDirs, excludedFiles };
  return scanState;
}
const BUILTINS = new Set(['node_modules', '.git', 'dist', 'build']);

function excluded(file, isDirectory) {
  const c = canonical(file);
  if (scanState) {
    if (scanState.excludedFiles.has(c)) return true;
    if (scanState.excludedDirs.some((d) => inside(c, d))) return true;
  }
  if (isDirectory) return BUILTINS.has(path.basename(file)) || isReportDir(file);
  if (JSON_OUTPUTS.includes(path.basename(file)) || path.basename(file) === 'report.md') return generatedResult(file);
  return false;
}

// Child scripts write individual files; their parent folder is the runner's output folder.
function outputDirOf(file) { return file && typeof file === 'string' ? path.dirname(path.resolve(file)) : null; }
function setupFromArgs(args, defaultOut, discovery) {
  const project = args.project || (discovery && discovery.projectDir);
  const out = args.out || defaultOut;
  const dirs = [process.env.STRANGER_CHECK_OUTPUT_DIR, discovery && discovery.outputDir, outputDirOf(out), outputDirOf(args.discovery)];
  configureScan(project ? String(project) : null, dirs, typeof out === 'string' ? [out] : []);
  return outputDirOf(out);
}

// ---- Completeness ----
function secretSummary(S) {
  S = S || {};
  const scanned = arr(S.scanned);
  const browser = scanned.filter((x) => x.where === 'browser');
  const local = scanned.filter((x) => x.where !== 'browser');
  const secrets = arr(S.secrets);
  const where = new Map(scanned.map((x) => [x.file, x.where]));
  const browserSecrets = secrets.filter((s) => where.get(s.file) === 'browser').length;
  const localSecrets = secrets.length - browserSecrets;
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const meta = S.browserScan;
  const rows = [];

  if (meta) {
    const pages = meta.pageScanned ? 1 : 0;
    const bundles = Math.max(0, browser.length - pages);
    let target;
    let outcome;
    if (!meta.pageScanned && browser.length === 0) {
      target = 'Deployed browser code was NOT scanned' + (meta.reason ? ' (' + meta.reason + ')' : '') + '; 0 browser files scanned.';
      outcome = 'Not checked';
    } else {
      target = 'Browser code: ' + count(pages, 'app page', 'app pages') + ' and ' + count(bundles, 'browser script', 'browser scripts') + ' scanned (' + count(browser.length, 'browser file', 'browser files') + ' total).';
      if (!meta.pageScanned) target += ' The app page could not be fetched' + (meta.reason ? ' (' + meta.reason + ')' : '') + ', so the remaining deployed browser code was NOT scanned.';
      else if (meta.incomplete) target += ' Some browser code was NOT scanned.';
      outcome = browserSecrets ? 'Exposed' : (!meta.pageScanned || meta.incomplete) ? 'Not checked' : 'Protected';
    }
    rows.push({ label: 'Secret keys: browser code', target, outcome });
  }
  if (S.localScan || local.length) {
    rows.push({
      label: 'Secret keys: local files',
      target: 'Local project files: ' + count(local.length, 'file', 'files') + ' scanned.',
      outcome: localSecrets ? 'Exposed' : local.length ? 'Protected' : 'Not checked',
    });
  }
  if (!meta && browser.length) {
    rows.unshift({ label: 'Secret keys: browser code', target: 'Browser code: ' + count(browser.length, 'file', 'files') + ' scanned.', outcome: browserSecrets ? 'Exposed' : 'Protected' });
  }
  if (!rows.length) rows.push({ label: 'Secret keys', target: 'No files scanned.', outcome: S.outcome === 'Exposed' ? 'Exposed' : 'Not checked' });
  return rows;
}

function assess(D, S, L) {
  D = D || {}; S = S || {};
  const steps = [D, S, L].filter(Boolean);
  const tracked = steps.map((x) => x.network).filter(Boolean);
  // Older saved results have no network summary; preserve their existing report behavior.
  if (!tracked.length) return { fatal: false, incomplete: false, top: null, issues: [], warnings: [] };

  const sum = (k) => tracked.reduce((n, x) => n + (Number(x[k]) || 0), 0);
  const responses = sum('responses');
  const errors = Array.from(new Set(tracked.flatMap((x) => arr(x.errors))));
  const warnings = Array.from(new Set(tracked.map((x) => x.proxyWarning).filter(Boolean)));
  const issues = [];
  let core = false;
  function issue(text, isCore = true) { if (!issues.includes(text)) issues.push(text); if (isCore) core = true; }

  if (responses === 0) {
    const offline = sum('requests') === 0;
    const top = offline
      ? 'Could not reach the app or its database: no network requests were made. Nothing on the network was checked. Check network access or proxy settings and rerun.'
      : 'Could not reach the app or its database. Nothing on the network was checked. Check network access or proxy settings and rerun.';
    return {
      fatal: true, incomplete: true,
      top: top + (errors.length ? ' Error: ' + errors.slice(0, 3).join('; ').replace(/[.]+$/, '') + '. ' : ' ') + proxyHint(),
      issues: ['No network check received an HTTP response.'],
      warnings,
    };
  }

  const page = D.appPage;
  if (!D.appUrl || !page) issue('The app page was not checked.');
  else if (page.error && page.networkError) issue('The app page could not be reached (' + page.error + ').');
  else if (!page.status) issue('The app page could not be reached' + (page.error ? ' (' + page.error + ')' : '') + '.');
  else if (page.status >= 500 || [407, 408, 429].includes(page.status)) issue('The app page could not be checked (HTTP ' + page.status + ').');
  else if (page.status < 200 || page.status >= 300 || page.error) issue('The app page returned HTTP ' + page.status + '; deployed browser code may not have been checked.', false);

  if (!L) issue('The logged-out checks did not run.');
  const LO = L || {};
  const tables = arr(LO.tables);
  const completed = (c) => c && c.outcome && c.outcome !== 'Not checked';
  if (!tables.length) issue('No database table checks ran.');
  else if (!tables.some(completed)) issue('None of the logged-out table checks could be completed.');

  const names = { tables: 'table', buckets: 'storage bucket', routes: 'admin page', functions: 'server function' };
  for (const k of Object.keys(names)) {
    for (const c of arr(LO[k])) {
      if (c && c.requestFailed) issue('Logged-out check of ' + names[k] + ' ' + c.target + ' was incomplete: ' + (c.requestError || c.reason || 'request failed'), true);
    }
  }
  if (LO.homeError) issue('The app page could not be reached during the logged-out checks (' + LO.homeError + ').');

  for (const n of arr(D.networkIssues)) issue('App mapping: ' + n, false);

  if (S.browserScan && S.browserScan.networkError) issue('Browser code secret scan was incomplete: ' + (S.browserScan.reason || 'request failed') + '.', !!S.browserScan.pageNetworkError);
  if (S.browserScan && arr(S.browserScan.failedScripts).length) issue('One or more browser scripts could not be scanned for secrets.', false);
  for (const n of arr(S.localScan && S.localScan.errors)) issue(n, false);

  // Partial discovery failures: keep the existing verdict when other core checks succeeded,
  // but never issue a clean verdict.
  const fatal = core;
  let top = null;
  if (core) {
    top = 'Core checks could not all run. ' + issues.slice(0, 4).join(' ');
    if (sum('failures')) top += ' ' + proxyHint();
  }
  if (S.browserScan && S.browserScan.incomplete && !S.browserScan.networkError) issue('The secret-key scan did not cover all deployed browser code.', false);
  return { fatal, incomplete: issues.length > 0 || sum('failures') > 0, top: top ? top.replace(/\.\./g, '.') : null, issues, warnings };
}

module.exports = {
  proxyConfigured, proxySupported, proxyWarning, childEnv, proxyHint, prepareProxy,
  describeError, track, networkInfo, failed, serverError, inconclusive, reason,
  configureScan, excluded, setupFromArgs, outputDirOf, secretSummary, assess,
};
