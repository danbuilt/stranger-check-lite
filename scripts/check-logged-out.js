#!/usr/bin/env node
'use strict';
// check-logged-out.js: read-only checks as a visitor with no login.
// Records counts and column names only, never row values.
// Usage: node check-logged-out.js [--discovery <file>] [--out <file>] [--delay <ms>]

const fs = require('fs');
const lib = require('./lib');
const safety = require('./run-safety');

function markFailure(out, ...responses) {
  const bad = responses.filter((r) => safety.inconclusive(r));
  if (!bad.length) return;
  const why = Array.from(new Set(bad.map(safety.reason))).join(' ');
  out.requestFailed = true;
  out.requestError = why;
  // Preserve confirmed exposure, but never call an errored check protected.
  if (out.outcome !== 'Exposed') {
    out.outcome = 'Not checked';
    out.reason = why;
  } else {
    out.note = (out.note ? out.note + ' ' : '') + 'An additional request failed. ' + why;
  }
}

const RISKY_FN_RE = /(send|e?mail|charge|pay|checkout|webhook|hook|delete|remove|invite|sms|notify|refund|cancel|subscribe|billing|stripe|reset|signup|sign-up|register|cron|seed|migrate|import|upload|create|update|write|insert)/i;

function sbHeaders(key, extra) {
  return Object.assign({ apikey: key, authorization: 'Bearer ' + key }, extra || {});
}

function parseCount(res) {
  const cr = res.headers.get('content-range');
  if (!cr) return null;
  const total = cr.split('/')[1];
  if (!total || total === '*') return null;
  const n = Number(total);
  return Number.isFinite(n) ? n : null;
}

function columnsOf(rows) {
  if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== 'object' || !rows[0]) return [];
  return Object.keys(rows[0]).sort();
}

const SENSITIVE_COL_RE = /(e?mail|phone|mobile|address|ssn|dob|birth|password|token|secret|card|iban|salary|medical|notes?)/i;

async function checkTable(sb, table, delayMs) {
  const base = sb.url + '/rest/v1/' + encodeURIComponent(table);
  const res = await lib.http(base + '?select=*&limit=1', { delayMs, headers: sbHeaders(sb.anonKey) });
  const out = { target: table, kind: 'table', status: res.status, rowsReturned: false, count: null, columns: [], outcome: 'Not checked', reason: null };
  if (safety.inconclusive(res)) { markFailure(out, res); return out; }
  const body = lib.jsonOf(res);
  if (res.status === 200 || res.status === 206) {
    if (Array.isArray(body)) {
      out.rowsReturned = body.length > 0;
      out.columns = columnsOf(body);
      out.outcome = out.rowsReturned ? 'Exposed' : 'Protected';
      if (!out.rowsReturned) out.reason = 'Logged-out read returned no rows (table may be empty, or row level security hides rows).';
    } else {
      out.outcome = 'Needs review';
      out.reason = 'Unexpected response shape.';
    }
  } else if (res.status === 401 || res.status === 403) {
    out.outcome = 'Protected';
    out.reason = 'Logged-out read was refused (HTTP ' + res.status + ').';
  } else if (res.status === 404) {
    out.reason = 'Table not found through the REST API (HTTP 404).';
  } else {
    out.reason = 'Unexpected HTTP ' + res.status + '.';
  }
  if (out.outcome === 'Exposed' || out.outcome === 'Protected') {
    const head = await lib.http(base + '?select=*', { method: 'HEAD', delayMs, headers: sbHeaders(sb.anonKey, { prefer: 'count=exact', range: '0-0' }) });
    if (head.status === 200 || head.status === 206) out.count = parseCount(head);
    if (safety.inconclusive(head)) markFailure(out, head);
  }
  if (out.outcome === 'Exposed') {
    out.sensitiveColumns = out.columns.filter((c) => SENSITIVE_COL_RE.test(c));
  }
  return out;
}

async function checkBucket(sb, bucket, delayMs) {
  const out = { target: bucket, kind: 'bucket', status: null, listable: false, fileCount: null, publicBucket: null, outcome: 'Not checked', reason: null };
  const meta = await lib.http(sb.url + '/storage/v1/bucket/' + encodeURIComponent(bucket), { delayMs, headers: sbHeaders(sb.anonKey) });
  const metaJson = lib.jsonOf(meta);
  if (meta.status === 200 && metaJson && typeof metaJson.public === 'boolean') out.publicBucket = metaJson.public;
  const res = await lib.http(sb.url + '/storage/v1/object/list/' + encodeURIComponent(bucket), {
    method: 'POST', delayMs,
    headers: sbHeaders(sb.anonKey, { 'content-type': 'application/json' }),
    body: JSON.stringify({ prefix: '', limit: 100, offset: 0 }),
  });
  out.status = res.status;
  const list = lib.jsonOf(res);
  if (res.status === 200 && Array.isArray(list)) {
    out.fileCount = list.length;
    out.listable = list.length > 0;
    if (list.length > 0) { out.outcome = 'Exposed'; out.reason = 'A logged-out visitor can list ' + list.length + (list.length >= 100 ? '+' : '') + ' item(s) in this bucket.'; }
    else { out.outcome = 'Protected'; out.reason = 'Logged-out listing returned no files (bucket may be empty, or listing is blocked).'; }
  } else if ([400, 401, 403, 404].includes(res.status)) {
    const msg = res.text || '';
    const denied = /row-level security|Unauthorized|Access denied|forbidden/i.test(msg);
    if (res.status === 401 || res.status === 403 || denied) {
      out.outcome = 'Protected';
      out.reason = 'Logged-out listing was refused (HTTP ' + res.status + ').';
    } else if (res.status === 404 || /not found/i.test(msg)) {
      out.outcome = 'Not checked';
      out.reason = 'Storage bucket or listing endpoint was not found (HTTP ' + res.status + ').';
    } else out.reason = 'Unexpected HTTP ' + res.status + ' from storage.';
  } else if (res.status === 0) out.reason = 'Request failed: ' + res.error;
  else out.reason = 'Unexpected HTTP ' + res.status + '.';
  markFailure(out, meta, res);
  if (meta.status !== 200 && meta.status !== 0 && ![400, 401, 403, 404].includes(meta.status) && !safety.inconclusive(meta) && out.outcome === 'Protected') {
    out.outcome = 'Not checked';
    out.reason = 'Storage bucket details could not be checked (HTTP ' + meta.status + ').';
  }
  if (out.publicBucket && out.outcome !== 'Exposed') {
    out.note = 'Bucket is marked public: anyone with a file URL can download that file. Listing is what was tested here.';
  }
  return out;
}

// Detects signs of user data in server-rendered HTML without recording the values.
function visibleUserData(html) {
  const text = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const found = [];
  const emails = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).filter((e) => !/\.(png|jpe?g|svg|gif|webp|js|css)$/i.test(e));
  if (emails.length) found.push(emails.length + ' email-like string(s)');
  const phones = text.replace(/<[^>]+>/g, ' ').match(/(?:\+?\d{1,2}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g) || [];
  if (phones.length) found.push(phones.length + ' phone-like string(s)');
  const rows = (text.match(/<tr\b/gi) || []).length;
  if (rows >= 2 && /<table\b/i.test(text)) found.push('a table with ' + (rows - 1) + ' data row(s)');
  return found;
}

function textFingerprint(html) {
  return html.replace(/\s+/g, ' ').trim();
}

async function checkRoute(appUrl, route, home, delayMs) {
  const url = appUrl + (route.startsWith('/') ? route : '/' + route);
  const res = await lib.http(url, { delayMs });
  const out = { target: route, kind: 'route', status: res.status, outcome: 'Needs review', reason: null };
  if (safety.inconclusive(res)) { markFailure(out, res); return out; }
  if ([301, 302, 303, 307, 308].includes(res.status)) {
    const loc = res.headers.get('location') || '';
    if (/login|sign-?in|auth|log-in/i.test(loc)) { out.outcome = 'Protected'; out.reason = 'Redirects logged-out visitors to a login page.'; }
    else { out.reason = 'Redirects elsewhere; check where that leads in a private window.'; }
    return out;
  }
  if (res.status === 401 || res.status === 403) { out.outcome = 'Protected'; out.reason = 'Server refused the logged-out request (HTTP ' + res.status + ').'; return out; }
  if (res.status === 404) { out.outcome = 'Not checked'; out.reason = 'Route returned 404 on the server (it may still exist as a client-side route).'; return out; }
  if (res.status !== 200) { out.reason = 'Unexpected HTTP ' + res.status + '.'; return out; }
  const body = textFingerprint(res.text);
  const sameAsHome = home && body === home;
  const hasPasswordField = /<input[^>]+type=["']password["']/i.test(res.text);
  if (sameAsHome) {
    out.reason = 'Returned the same page shell as the homepage. Single-page apps render admin screens in the browser, so the HTML alone cannot show whether data is exposed. Check the tables and functions this page uses, and open it in a private window.';
    out.spaShell = true;
  } else if (hasPasswordField) {
    out.outcome = 'Protected';
    out.reason = 'Logged-out visitors get a login form.';
  } else {
    const visible = visibleUserData(res.text);
    if (visible.length) {
      out.outcome = 'Exposed';
      out.visibleData = visible;
      out.reason = 'Page loads logged out (HTTP 200) and its HTML visibly contains what looks like user data (' + visible.join(', ') + '). Values are not recorded.';
    } else {
      out.reason = 'Page loads logged out (HTTP 200) with content different from the homepage. Open it in a private window to see whether it shows protected data.';
    }
  }
  return out;
}

async function checkFunction(appUrl, sb, fn, delayMs) {
  const out = { target: fn.name, kind: fn.kind, ai: !!fn.ai, status: null, outcome: 'Not checked', reason: null };
  if (RISKY_FN_RE.test(fn.name)) {
    out.reason = /admin/i.test(fn.name) ? 'Name suggests an admin function; not called, to avoid triggering admin actions. Review its auth in code.' : 'Name suggests it may change data, send messages or charge money; not called. Review its auth in code.';
    return out;
  }
  if (/\[|\]/.test(fn.name)) { out.reason = 'Dynamic route; not called.'; return out; }
  let url;
  let headers = {};
  if (fn.kind === 'supabase-function') {
    if (!sb) { out.reason = 'Supabase function found but no Supabase URL/key.'; return out; }
    url = sb.url + '/functions/v1/' + fn.name;
    headers = sbHeaders(sb.anonKey);
  } else {
    url = appUrl + fn.name;
  }
  const res = await lib.http(url, { delayMs, headers });
  out.status = res.status;
  if (safety.inconclusive(res)) { markFailure(out, res); return out; }
  if (res.status === 401 || res.status === 403) { out.outcome = 'Protected'; out.reason = 'Logged-out request refused (HTTP ' + res.status + ').'; return out; }
  if (res.status === 404) { out.reason = 'Not found with a GET request (HTTP 404); it may only answer POST.'; return out; }
  if (res.status === 405) { out.reason = 'Exists but does not answer GET (HTTP 405); not probed further to avoid side effects.'; return out; }
  if (res.status >= 200 && res.status < 300) {
    const ct = res.headers.get('content-type') || '';
    const body = lib.jsonOf(res);
    if (/text\/html/.test(ct) && fn.kind === 'api-route') { out.reason = 'Returned an HTML page rather than API data; likely the app shell.'; return out; }
    if (fn.ai) {
      out.outcome = 'Needs review';
      out.reason = 'AI endpoint answered a logged-out GET (HTTP ' + res.status + '). If it runs without login it can spend your AI budget. Confirm in code that it requires visitors to log in.';
      out.aiReachable = true;
      return out;
    }
    if (body !== null && (Array.isArray(body) ? body.length > 0 : typeof body === 'object' && Object.keys(body).length > 0)) {
      out.outcome = 'Needs review';
      out.responseKeys = Array.isArray(body) ? columnsOf(body) : Object.keys(body).slice(0, 30);
      out.reason = 'Returned data to a logged-out GET (HTTP ' + res.status + '). Check whether that data should be public.';
    } else {
      out.reason = 'Answered logged out (HTTP ' + res.status + ') without obvious data.';
    }
    return out;
  }
  out.reason = 'HTTP ' + res.status + '.';
  return out;
}

async function main() {
  const args = lib.parseArgs(process.argv.slice(2));
  const discoveryFile = String(args.discovery || 'stranger-check-report/discovery.json');
  const outFile = String(args.out || 'stranger-check-report/logged-out.json');
  const delayMs = args.delay ? Number(args.delay) : undefined;
  if (!fs.existsSync(discoveryFile)) { console.error('Discovery file not found: ' + discoveryFile + '. Run discover.js first.'); process.exit(2); }
  const d = lib.readJson(discoveryFile);
  const appUrl = d.appUrl;
  const sb = d.backend === 'supabase' && d.supabase ? d.supabase : null;
  const result = {
    tool: 'stranger-check-lite', step: 'logged-out', generatedAt: new Date().toISOString(),
    appUrl, backend: d.backend, tables: [], buckets: [], routes: [], functions: [], notes: [],
  };

  if (sb) {
    for (const t of d.tables) result.tables.push(await checkTable(sb, t, delayMs));
    for (const b of d.buckets) result.buckets.push(await checkBucket(sb, b, delayMs));
    if (!d.tables.length) result.notes.push('No table names were found, so no table reads were tried.');
    if (!d.buckets.length) result.notes.push('No storage buckets were found.');
  } else {
    for (const t of d.tables) result.tables.push({ target: t, kind: 'table', outcome: 'Not checked', reason: 'Backend is ' + d.backend + '; logged-out table checks support Supabase only.' });
    for (const b of d.buckets) result.buckets.push({ target: b, kind: 'bucket', outcome: 'Not checked', reason: 'Backend is ' + d.backend + '; storage checks support Supabase only.' });
    if (!d.tables.length && !d.buckets.length) result.notes.push('Backend is ' + d.backend + '; table and storage checks are Not checked.');
  }

  if (appUrl) {
    const homeRes = await lib.http(appUrl + '/', { delayMs, redirect: 'follow' });
    const home = homeRes.status === 200 ? textFingerprint(homeRes.text) : null;
    const routes = d.adminRoutes && d.adminRoutes.length ? d.adminRoutes : [];
    for (const r of routes) {
      const checked = await checkRoute(appUrl, r, home, delayMs);
      if (safety.inconclusive(homeRes)) markFailure(checked, homeRes);
      result.routes.push(checked);
    }
    if (safety.inconclusive(homeRes)) result.homeError = safety.reason(homeRes);
    if (!routes.length) result.notes.push('No admin or dashboard routes were found in the app code.');
  }

  for (const fn of d.functions || []) result.functions.push(await checkFunction(appUrl, sb, fn, delayMs));

  result.requests = lib.getRequestCount();
  lib.writeJson(outFile, result);
  const tally = (arr) => arr.reduce((a, x) => { a[x.outcome] = (a[x.outcome] || 0) + 1; return a; }, {});
  console.log(JSON.stringify({ out: outFile, tables: tally(result.tables), buckets: tally(result.buckets), routes: tally(result.routes), functions: tally(result.functions) }, null, 2));
}

main().catch((e) => { console.error('check-logged-out failed: ' + (e && e.stack || e)); process.exit(1); });
