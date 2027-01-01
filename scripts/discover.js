#!/usr/bin/env node
'use strict';
// discover.js: map the app. Read-only GETs of the app's own public files, plus an optional local source scan.
// Usage: node discover.js <app-url> [--project <dir>] [--supabase-url <url>] [--out <file>] [--delay <ms>]

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const safety = require('./run-safety');

const MAX_BUNDLES = 40;
const MAX_SOURCE_FILES = 3000;
const SOURCE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.html', '.json', '.env']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.next/cache', 'coverage', 'stranger-check-report', '.cache', 'vendor', 'dist', 'build']);

function uniq(arr) { return Array.from(new Set(arr)); }

function walk(dir, out = [], depth = 0) {
  if (out.length >= MAX_SOURCE_FILES || depth > 12) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (out.length >= MAX_SOURCE_FILES) break;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || safety.excluded(full, true)) continue;
      walk(full, out, depth + 1);
    } else if (e.isFile()) {
      if (safety.excluded(full, false)) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (SOURCE_EXT.has(ext) || e.name.startsWith('.env')) {
        if (/\.(min|map)\.js$/.test(e.name) && dir.includes('node_modules')) continue;
        try { if (fs.statSync(full).size <= 3_000_000) out.push(full); } catch {}
      }
    }
  }
  return out;
}

function extractScriptUrls(html, baseUrl) {
  const urls = [];
  const re = /<(?:script|link)\b[^>]*?(?:src|href)\s*=\s*["']([^"']+\.m?js(?:\?[^"']*)?)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) urls.push(m[1]);
  const re2 = /["'](\/?(?:assets|_next\/static|static\/js|build\/assets)\/[^"'\s]+?\.m?js)["']/g;
  while ((m = re2.exec(html))) urls.push(m[1]);
  return resolveSameOrigin(urls, baseUrl);
}

function resolveSameOrigin(urls, baseUrl) {
  const base = new URL(baseUrl);
  const out = [];
  for (const u of urls) {
    try {
      const abs = new URL(u, base);
      if (abs.origin === base.origin && /\.m?js$/i.test(abs.pathname)) out.push(abs.href);
    } catch {}
  }
  return uniq(out);
}

function extractChunkRefs(js, bundleUrl) {
  const refs = [];
  const re = /["'`]((?:\.\/|\.\.\/|\/)?[\w\-./]*?[\w\-]+-[\w]{6,}\.m?js)["'`]/g;
  let m;
  while ((m = re.exec(js))) refs.push(m[1]);
  const re2 = /import\(\s*["'`]([^"'`]+\.m?js)["'`]\s*\)/g;
  while ((m = re2.exec(js))) refs.push(m[1]);
  return resolveSameOrigin(refs, bundleUrl);
}

function analyze(text, found, origin) {
  // Supabase
  let m;
  const sbUrl = /https:\/\/([a-z0-9-]{6,})\.supabase\.(co|in)\b/gi;
  while ((m = sbUrl.exec(text))) found.supabaseUrls.push(m[0]);
  // Local Supabase or a mock: only trust a localhost URL that is passed to createClient or named SUPABASE_URL.
  const sbLocal = /(?:createClient\s*\(\s*|SUPABASE_URL\s*[:=]\s*)["'`](https?:\/\/[^"'`\s]+?)\/?["'`]/g;
  while ((m = sbLocal.exec(text))) {
    const u = m[1];
    if (!/\.supabase\.(co|in)$/i.test(u)) found.localSupabaseUrls.push(u);
  }
  const sbLoopback = /["'`](https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)\/?["'`]/g;
  while ((m = sbLoopback.exec(text))) found.localSupabaseUrls.push(m[1]);
  // JWTs
  const jwt = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
  while ((m = jwt.exec(text))) {
    const d = lib.decodeJwt(m[0]);
    if (d && d.payload && (d.payload.iss === 'supabase' || d.payload.ref || d.payload.role)) {
      if (d.payload.role === 'anon') found.supabaseAnonKeys.push(m[0]);
    }
  }
  const sbNew = /sb_publishable_[A-Za-z0-9_-]{10,}/g;
  while ((m = sbNew.exec(text))) found.supabaseAnonKeys.push(m[0]);

  // Firebase
  if (/firebaseapp\.com|firebaseio\.com|firestore\.googleapis\.com|initializeApp\s*\(|firebase\/app/.test(text)) found.firebase = true;
  const fbKey = /apiKey\s*[:=]\s*["'](AIza[0-9A-Za-z_-]{30,})["']/g;
  while ((m = fbKey.exec(text))) found.firebaseKeys.push(m[1]);
  const fbProj = /projectId\s*[:=]\s*["']([a-z0-9-]+)["']/g;
  while ((m = fbProj.exec(text))) found.firebaseProjects.push(m[1]);

  // Tables: .from('x') but not storage.from / Array.from / Buffer.from
  const from = /(\bstorage\s*\.\s*)?\bfrom\s*\(\s*["'`]([A-Za-z_][\w]*)["'`]\s*\)/g;
  while ((m = from.exec(text))) {
    if (m[1]) found.buckets.push(m[2]);
    else {
      const before = text.slice(Math.max(0, m.index - 12), m.index);
      if (/(Array|Buffer|Uint\w*Array|Int\w*Array|Float\w*Array|Object)\s*\.\s*$/.test(before)) continue;
      found.tables.push(m[2]);
    }
  }
  // Tables referenced through REST URLs
  const rest = /\/rest\/v1\/([A-Za-z_][\w]*)/g;
  while ((m = rest.exec(text))) if (m[1] !== 'rpc') found.tables.push(m[1]);
  // Buckets via getPublicUrl paths
  const bpath = /\/storage\/v1\/object\/(?:public\/|sign\/)?([A-Za-z0-9_-]+)\//g;
  while ((m = bpath.exec(text))) found.buckets.push(m[1]);

  // RPC calls
  const rpc = /\.rpc\s*\(\s*["'`]([A-Za-z_][\w]*)["'`]/g;
  while ((m = rpc.exec(text))) found.rpcs.push(m[1]);

  // Edge functions
  const inv = /functions\s*\.\s*invoke\s*\(\s*["'`]([A-Za-z0-9_/-]+)["'`]/g;
  while ((m = inv.exec(text))) found.functions.push({ name: m[1].split('/')[0], kind: 'supabase-function' });
  const furl = /\/functions\/v1\/([A-Za-z0-9_-]+)/g;
  while ((m = furl.exec(text))) found.functions.push({ name: m[1], kind: 'supabase-function' });

  // API routes in client code
  const api = /["'`](\/api\/[A-Za-z0-9_\-./\[\]]*)["'`]/g;
  while ((m = api.exec(text))) found.apiRoutes.push(m[1].replace(/\/$/, '') || '/api');

  // Routes
  const routeAttr = /\bpath\s*[:=]\s*\{?\s*["'`](\/[^"'`\s]*)["'`]/g;
  while ((m = routeAttr.exec(text))) found.routes.push(m[1]);
  const nav = /\b(?:to|href)\s*=\s*\{?\s*["'`](\/[^"'`\s]*)["'`]/g;
  while ((m = nav.exec(text))) found.routes.push(m[1]);
  const push = /(?:navigate|push|replace)\s*\(\s*["'`](\/[^"'`\s]*)["'`]/g;
  while ((m = push.exec(text))) found.routes.push(m[1]);
}

function apiRoutesFromFiles(projectDir) {
  const out = [];
  for (const base of ['app/api', 'src/app/api', 'pages/api', 'src/pages/api', 'api', 'server/api', 'src/routes/api', 'netlify/functions', 'supabase/functions']) {
    const dir = path.join(projectDir, base);
    if (!fs.existsSync(dir)) continue;
    const files = walk(dir, []);
    for (const f of files) {
      const rel = path.relative(dir, f).replace(/\\/g, '/');
      if (base === 'supabase/functions') {
        const name = rel.split('/')[0];
        if (name && !name.startsWith('_')) out.push({ kind: 'supabase-function', name });
        continue;
      }
      if (base === 'netlify/functions') {
        out.push({ kind: 'api-route', name: '/.netlify/functions/' + rel.replace(/\.[jt]s$/, '') });
        continue;
      }
      let route = rel.replace(/\/(route|index)\.[jt]sx?$/, '').replace(/\.[jt]sx?$/, '');
      if (/^(route|index)\.[jt]sx?$/.test(rel)) route = '';
      out.push({ kind: 'api-route', name: ('/api/' + route).replace(/\/$/, '') });
    }
  }
  return out;
}

async function main() {
  const args = lib.parseArgs(process.argv.slice(2));
  const appUrl = args._[0] ? lib.normalizeUrl(args._[0]) : null;
  if (!appUrl && !args.project) {
    console.error('Usage: node discover.js <app-url> [--project <dir>] [--out <file>]');
    process.exit(2);
  }
  const delayMs = args.delay ? Number(args.delay) : undefined;
  const outFile = args.out || 'stranger-check-report/discovery.json';
  const outputDir = safety.setupFromArgs(args, outFile, null);
  const found = {
    supabaseUrls: [], localSupabaseUrls: [], supabaseAnonKeys: [], firebase: false, firebaseKeys: [], firebaseProjects: [],
    tables: [], buckets: [], rpcs: [], functions: [], apiRoutes: [], routes: [],
  };
  const notes = [];
  const sources = [];
  const bundles = [];
  const networkIssues = [];
  let appPage = null;

  if (appUrl) {
    const page = await lib.http(appUrl + '/', { delayMs, redirect: 'follow' });
    if (page.status === 0) notes.push('Could not fetch the app URL: ' + page.error);
    else if (page.error) notes.push(page.error);
    else if (page.status >= 400) notes.push('App URL returned HTTP ' + page.status);
    appPage = { status: page.status, error: page.error || null, networkError: page.status === 0 };
    sources.push({ kind: 'page', ref: appUrl + '/', status: page.status });
    analyze(page.text, found, appUrl);
    const queue = extractScriptUrls(page.text, page.url || appUrl);
    const seen = new Set();
    while (queue.length && bundles.length < MAX_BUNDLES) {
      const u = queue.shift();
      if (seen.has(u)) continue;
      seen.add(u);
      const res = await lib.http(u, { delayMs });
      if (res.status !== 200) {
          sources.push({ kind: 'bundle', ref: u, status: res.status });
          if (safety.inconclusive(res)) {
            const why = 'Could not fetch a browser script. ' + safety.reason(res);
            notes.push(why); networkIssues.push(why);
          }
          continue;
        }
      bundles.push({ url: u, text: res.text });
      sources.push({ kind: 'bundle', ref: u, status: 200, bytes: res.text.length });
      analyze(res.text, found, appUrl);
      for (const c of extractChunkRefs(res.text, u)) if (!seen.has(c)) queue.push(c);
    }
    if (queue.length) notes.push('Stopped after ' + MAX_BUNDLES + ' bundles; some code may not have been scanned.');
  }

  const projectFiles = [];
  if (args.project) {
    const dir = path.resolve(String(args.project));
    if (!fs.existsSync(dir)) notes.push('Project folder not found: ' + dir);
    else {
      for (const f of walk(dir)) {
        let text = '';
        try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
        projectFiles.push(f);
        analyze(text, found, appUrl || 'http://localhost');
      }
      for (const r of apiRoutesFromFiles(dir)) {
        if (r.kind === 'supabase-function') found.functions.push(r);
        else found.apiRoutes.push(r.name);
      }
      sources.push({ kind: 'project', ref: dir, files: projectFiles.length });
    }
  }

  const supabaseUrl = (args['supabase-url'] ? String(args['supabase-url']).replace(/\/+$/, '') : null) || uniq(found.supabaseUrls)[0] || (found.supabaseAnonKeys.length ? uniq(found.localSupabaseUrls)[0] : null) || null;
  const anonKey = uniq(found.supabaseAnonKeys)[0] || null;
  // An explicit backend address must still be contacted, even when a failed app request prevented key discovery.
  if (!anonKey && args['supabase-url']) {
    const probe = await lib.http(supabaseUrl + '/rest/v1/', { delayMs, headers: { accept: 'application/openapi+json' } });
    if (safety.inconclusive(probe)) {
      const why = 'Could not reach the supplied database address. ' + safety.reason(probe);
      notes.push(why); networkIssues.push(why);
    }
  }
  let backend = 'unknown';
  if (supabaseUrl && anonKey) backend = 'supabase';
  else if (found.firebase) backend = 'firebase';
  else if (found.apiRoutes.length) backend = 'custom-api';

  const tables = new Set(found.tables);
  const buckets = new Set(found.buckets);
  let openApi = { attempted: false, status: null, tables: 0, error: null };

  if (backend === 'supabase') {
    openApi.attempted = true;
    const res = await lib.http(supabaseUrl + '/rest/v1/', {
      delayMs, headers: { apikey: anonKey, authorization: 'Bearer ' + anonKey, accept: 'application/openapi+json' },
    });
    openApi.status = res.status;
    const spec = lib.jsonOf(res);
    if (spec && spec.paths) {
      for (const p of Object.keys(spec.paths)) {
        const name = p.replace(/^\//, '');
        if (name && !name.startsWith('rpc/') && !name.includes('/')) { tables.add(name); openApi.tables++; }
      }
    } else {
      if (safety.inconclusive(res)) {
        const why = 'Could not read the Supabase table list. ' + safety.reason(res) + ' Table names come from code only.';
        notes.push(why); networkIssues.push(why);
        openApi.error = safety.reason(res);
      } else notes.push('Supabase REST root did not return a table list (HTTP ' + res.status + '); table names come from code only.');
    }
    const b = await lib.http(supabaseUrl + '/storage/v1/bucket', {
      delayMs, headers: { apikey: anonKey, authorization: 'Bearer ' + anonKey },
    });
    if (safety.inconclusive(b)) {
      const why = 'Could not list storage buckets. ' + safety.reason(b);
      notes.push(why); networkIssues.push(why);
    }
    const list = lib.jsonOf(b);
    if (Array.isArray(list)) for (const x of list) if (x && (x.name || x.id)) buckets.add(x.name || x.id);
  }

  const routes = uniq(found.routes)
    .filter((r) => !/\.(js|css|png|jpg|svg|ico|json|xml|txt|webp)$/i.test(r) && !r.startsWith('//'))
    .map((r) => r.split('?')[0].split('#')[0]);
  const adminRoutes = routes.filter(lib.looksLikeAdmin);

  const functions = [];
  const fseen = new Set();
  for (const f of found.functions) {
    const key = 'fn:' + f.name;
    if (!fseen.has(key)) { fseen.add(key); functions.push({ kind: 'supabase-function', name: f.name, ai: lib.looksLikeAi(f.name) }); }
  }
  for (const r of uniq(found.apiRoutes)) {
    const key = 'api:' + r;
    if (!fseen.has(key)) { fseen.add(key); functions.push({ kind: 'api-route', name: r, ai: lib.looksLikeAi(r) }); }
  }

  const publicConfig = [];
  if (anonKey) publicConfig.push({ type: 'Supabase anon/publishable key', masked: lib.mask(anonKey), note: 'Public by design; safe to ship if row level security is on.' });
  for (const k of uniq(found.firebaseKeys)) publicConfig.push({ type: 'Firebase web API key', masked: lib.mask(k), note: 'Public by design; security depends on Firebase rules.' });

  if (backend === 'firebase') notes.push('Firebase detected. Stranger Check Lite supports Firebase only in a limited way: secret scan and page checks run, but table and storage checks are Not checked.');
  if (backend === 'unknown') notes.push('No Supabase or Firebase backend detected. Table and storage checks are Not checked; secret scan, page and API route checks still run.');
  if (backend === 'custom-api') notes.push('Custom API routes detected without Supabase. API routes are probed logged out with GET only; table and storage checks are Not checked.');

  const result = {
    tool: 'stranger-check-lite', step: 'discover', generatedAt: new Date().toISOString(),
    appUrl, projectDir: args.project ? path.resolve(String(args.project)) : null,
    backend,
    supabase: backend === 'supabase' ? { url: supabaseUrl, anonKey, anonKeyMasked: lib.mask(anonKey) } : null,
    firebase: found.firebase ? { detected: true, projects: uniq(found.firebaseProjects) } : null,
    tables: Array.from(tables).sort(),
    buckets: Array.from(buckets).sort(),
    rpcs: uniq(found.rpcs).sort(),
    routes: uniq(routes).sort(),
    adminRoutes: uniq(adminRoutes).sort(),
    functions,
    publicConfig,
    openApi,
    sources,
    bundleUrls: bundles.map((b) => b.url),
    notes,
    outputDir,
    appPage,
    networkIssues,
    requests: lib.getRequestCount(),
  };
  lib.writeJson(outFile, result);
  console.log(JSON.stringify({ out: outFile, backend, tables: result.tables.length, buckets: result.buckets.length, adminRoutes: result.adminRoutes.length, functions: functions.length, bundles: bundles.length, notes }, null, 2));
}

main().catch((e) => { console.error('discover failed: ' + (e && e.stack || e)); process.exit(1); });
