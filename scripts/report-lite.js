#!/usr/bin/env node
'use strict';
// report-lite.js: short report for Stranger Check Lite.
// Usage: node report-lite.js [--dir <dir>] [--environment local|staging|production]

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const safety = require('./run-safety');
const { decodeJwt } = lib;
const { UPGRADE_URL } = require('./config');

const ORDER = ['Critical', 'High', 'Medium', 'Low'];
const arr = (x) => (Array.isArray(x) ? x : []);

function main() {
  const args = lib.parseArgs(process.argv.slice(2));
  const dir = path.resolve(String(args.dir || 'stranger-check-report'));
  const load = (name) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      console.error('Missing ' + file + '. Run the check first.');
      process.exit(2);
    }
    return lib.readJson(file);
  };
  const D = load('discovery.json');
  const S = load('secrets.json');
  const L = load('logged-out.json');
  if (D.tool !== 'stranger-check-lite' || S.tool !== 'stranger-check-lite' || L.tool !== 'stranger-check-lite') {
    console.error('These results were not created by Stranger Check Lite.');
    process.exit(2);
  }

  const anon = D.supabase && D.supabase.anonKey;
  function clean(value) {
    let v = String(value == null ? '' : value);
    if (anon) v = v.split(anon).join(lib.mask(anon));
    v = v
      .replace(/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, '(private key hidden)')
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, (m) => (decodeJwt(m) ? lib.mask(m) : '[hidden]'))
      .replace(/\b(?:sk_live_|rk_live_|sk_test_|rk_test_|pk_live_|pk_test_|sk-ant-|sk-proj-|sb_secret_|sb_publishable_|ghp_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]{8,}/g, (m) => lib.mask(m))
      .replace(/\bAKIA[A-Z0-9]{16}\b/g, (m) => lib.mask(m))
      .replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, (m) => lib.mask(m))
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email hidden]')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[<>]/g, (ch) => (ch === '<' ? '&lt;' : '&gt;'))
      .replace(/\|/g, '\\|');
    return v;
  }
  const code = (v) => '\u0060' + clean(v).replace(/\u0060/g, "'") + '\u0060';
  const list = (xs) => arr(xs).map(code).join(', ');
  const article = (s) => (/^[aeiou]/i.test(String(s)) || /^(AWS|OpenAI|Anthropic|npm)\b/i.test(String(s)) ? 'An ' : 'A ');
  const http = (c) => (c.status ? 'HTTP ' + c.status + '.' : '');
  const evidence = (...parts) => parts.filter(Boolean).join(' ');

  const findings = [];
  const review = [];
  const skipped = [];
  const checks = [];
  const add = (severity, title, ev, why, direction) => findings.push({ severity, title, evidence: ev, why, direction });

  function tableDirection(c) {
    const cols = arr(c.columns).filter((x) => ['user_id', 'owner_id', 'profile_id', 'created_by'].includes(x));
    const hint = cols.length
      ? 'confirm in the database schema which column records the owner (possible: ' + cols.join(', ') + ')'
      : 'confirm in the database schema which column records the owner rather than assuming it is the row key';
    return 'Unless this data is meant to be public, turn on row level security for this table so logged-out visitors can\'t read it and each signed-in user reads only their own rows, after you ' + hint + '.';
  }

  const where = new Map(arr(S.scanned).map((x) => [x.file, x.where]));
  for (const row of safety.secretSummary(S)) checks.push(row);
  const assessment = safety.assess(D, S, L);
  if (!S.scannedCount) skipped.push('Secret key scan: no files could be scanned.');
  for (const note of arr(S.notes)) skipped.push('Secret key scan: ' + note);
  for (const note of arr(D.notes)) {
    if (/^Could not|^App URL returned|^Stopped after|^Project folder not found|^The app redirected/.test(note)) skipped.push('App mapping: ' + note);
  }

  for (const secret of arr(S.secrets)) {
    const w = where.get(secret.file);
    const browser = w === 'browser';
    const type = secret.type || 'Secret key';
    const severity = ORDER.includes(secret.severity) ? secret.severity : 'Critical';
    const loc = String(secret.file || 'unknown file') + (typeof secret.line === 'number' ? ':' + secret.line : '');
    add(
      severity,
      browser ? article(type) + clean(type) + ' is exposed in your browser code' : article(type) + clean(type) + ' was found in your local project files',
      evidence(clean(type) + ': ' + code(secret.masked || '[hidden]') + '.', 'Found at ' + code(loc) + (w ? ' (' + w + ')' : '') + '.', clean(secret.note || '')),
      browser ? 'Anyone who opens your app can copy this key and use it as if they were you, which can expose data or run up charges.' : 'If this file is shared, committed or shipped to the browser, others can use this key as if they were you.',
      browser
        ? 'Revoke this key with its provider, create a new one and keep the new one only on the server.'
      : w !== 'env file'
        ? 'Revoke this key if it has ever been shared or published, and keep the replacement in a server-only environment variable.'
        : 'Make sure this environment file is never shared or committed, and revoke the key if it may have leaked.'
    );
  }

  const groups = [
    { key: 'tables', label: 'Table' },
    { key: 'buckets', label: 'Storage bucket' },
    { key: 'routes', label: 'Admin page' },
    { key: 'functions', label: 'Server function' },
  ];

  for (const g of groups) {
    const items = arr(L[g.key]).slice();
    const discovered = g.key === 'tables' ? arr(D.tables)
      : g.key === 'buckets' ? arr(D.buckets)
      : g.key === 'routes' ? arr(D.adminRoutes)
      : arr(D.functions).map((f) => f.name);
    const present = new Set(items.map((x) => x.target));
    for (const target of discovered) {
      if (!present.has(target)) {
        items.push({ target, outcome: 'Not checked', reason: 'Discovered in the app, but no result was recorded.' });
        present.add(target);
      }
    }
    for (const c of items) {
      const t = code(c.target);
      const label = g.key === 'functions' && c.ai ? 'AI endpoint' : g.label;
      checks.push({ label, target: t, outcome: c.outcome, isCode: true });
      if (c.outcome === 'Not checked') {
        skipped.push(label + ' ' + t + ': ' + clean(c.reason || 'No result was recorded.'));
        continue;
      }
      if (g.key === 'tables' && c.outcome === 'Exposed') {
        const sensitive = arr(c.sensitiveColumns);
        add(
          'Critical',
          'Anyone can read the ' + t + ' table without logging in',
          evidence(http(c),
            typeof c.count === 'number' ? 'Rows visible while logged out: ' + c.count + '.' : 'At least one row was returned.',
            arr(c.columns).length ? 'Columns: ' + list(c.columns) + '.' : ''),
          sensitive.length
            ? 'Anyone can collect private information from this table without an account, including ' + list(sensitive) + '.'
            : 'Anyone can collect the records in this table without an account.',
          tableDirection(c)
        );
      } else if (g.key === 'buckets' && c.outcome === 'Exposed') {
        add(
          'Medium',
          'Anyone can list the files in the ' + t + ' storage bucket without logging in',
          evidence(http(c), 'Items listed: ' + c.fileCount + (c.fileCount >= 100 ? ' or more' : '') + '.', c.publicBucket === true ? 'The bucket is marked public.' : ''),
          'Strangers can see which files exist, and file names themselves can reveal private information.',
          'Restrict listing of this storage bucket to the users who are allowed to see its files.'
        );
      } else if (g.key === 'routes' && c.outcome === 'Exposed') {
        const signs = arr(c.visibleData).map(clean).join(', ');
        add(
          'High',
          'Anyone can open the ' + t + ' page and see what looks like user data',
          evidence(http(c), signs ? 'The page contains ' + signs + '.' : 'The page returned content while logged out.'),
          'Strangers may see private information or a page meant only for administrators.',
          'Make the server require an administrator to be logged in before returning this page or its data.'
        );
      } else if (g.key === 'functions' && c.ai && (c.aiReachable || c.outcome === 'Exposed')) {
        add(
          'Medium',
          'The ' + t + ' AI endpoint may be usable without logging in',
          evidence(http(c), 'The endpoint answered a logged-out request.'),
          'If strangers can use this endpoint, they can run up charges on your AI account.',
          'Check this endpoint and require visitors to log in, with usage limits, before it calls the AI service.'
        );
      } else if (g.key === 'functions' && (c.outcome === 'Exposed' || arr(c.responseKeys).length)) {
        add(
          'High',
          'The ' + t + ' server function returns data without logging in',
          evidence(http(c), arr(c.responseKeys).length ? 'Response fields: ' + list(c.responseKeys) + '.' : ''),
          'Strangers may read private data, although no change is needed if this data is intentionally public.',
          'Require visitors to log in on the server before this function returns anything that is not meant to be public.'
        );
      } else if (c.outcome === 'Needs review') {
        review.push(label + ' ' + t + ': ' + clean(c.reason || 'The result was unclear.'));
      }
    }
  }

  for (const rpc of arr(D.rpcs)) {
    checks.push({ label: 'Database function', target: code(rpc), outcome: 'Not checked', isCode: true });
    skipped.push('Database function ' + code(rpc) + ': database functions are not called by this version.');
  }
  if (!arr(L.tables).length && !arr(D.tables).length) {
    checks.push({ label: 'Tables', target: 'Database tables', outcome: 'Not checked' });
    skipped.push(D.backend === 'supabase'
      ? 'Database tables: no table names were found.'
      : 'Database tables: this version checks tables only on Supabase, and no usable Supabase configuration was found.');
  }
  if (!arr(L.buckets).length && !arr(D.buckets).length) {
    skipped.push(D.backend === 'supabase'
      ? 'Storage buckets: no storage buckets were found, so none were checked.'
      : 'Storage buckets: this version checks storage only on Supabase, and no usable Supabase configuration was found.');
  }
  if (!arr(L.routes).length && !arr(D.adminRoutes).length) skipped.push('Admin pages: no admin pages were found in the app code, so none were checked.');
  if (!arr(L.functions).length && !arr(D.functions).length) skipped.push('Server functions and AI endpoints: none were found, so none were checked.');

  findings.sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  const ran = checks.filter((c) => c.outcome !== 'Not checked').length;
  const notChecked = checks.length - ran;
  const counts = ORDER.map((sev) => {
    const n = findings.filter((f) => f.severity === sev).length;
    return n ? n + ' ' + sev : null;
  }).filter(Boolean);

  const noTables = !arr(L.tables).length && !arr(D.tables).length;
  let verdict;
  if (assessment.fatal || noTables) verdict = 'Incomplete';
  else if (findings.length) verdict = 'Problems found';
  else if (assessment.incomplete) verdict = 'Incomplete';
  else if (ran === 0) verdict = 'No checks could be completed';
  else verdict = 'No problems found in what was checked';
  for (const w of assessment.warnings) skipped.push('Proxy: ' + clean(w));
  if (assessment.incomplete) {
    for (const x of assessment.issues) skipped.push('Incomplete coverage: ' + clean(x));
  }

  const when = new Date(D.generatedAt || Date.now());
  const time = when.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) + ' (' + when.toISOString() + ')';

  const lines = [];
  const push = (...xs) => lines.push(...xs);
  push('# Stranger Check Lite report', '', '## Verdict', '', '**' + verdict + '**', '');
  if (assessment.top) push('**' + clean(assessment.top) + '**', '');
  else if (assessment.incomplete && verdict === 'Incomplete') push('**Some checks could not run. This report is incomplete; see the skipped checks below.**', '');
  for (const w of assessment.warnings) push('**' + clean(w) + '**', '');
  if (noTables) push('**No tables could be found, so table checks didn\'t run; rerun with --project &lt;path to your app\'s source folder&gt;, or publish the app and use the published URL.**', '');
  if (findings.length) push('Findings: ' + counts.join(', ') + '.', '');
  push(ran + (ran === 1 ? ' check ran; ' : ' checks ran; ') + notChecked + ' not run.' + (review.length ? ' ' + review.length + (review.length === 1 ? ' item needs' : ' items need') + ' a manual look.' : ''), '');
  if (verdict === 'No problems found in what was checked') push('This only covers the checks listed below. See "What this free version did not check".', '');

  push('## What was tested', '', '| | |', '|---|---|',
    '| App URL | ' + clean(D.appUrl || 'Local project only') + ' |',
    '| Time | ' + time + ' |',
    '| Backend | ' + clean(D.backend || 'unknown') + ' |');
  if (args.environment) push('| Environment | ' + clean(args.environment) + ' |');
  push('| Visitor | Logged out, read-only |', '');
  push('| Area | Target | Result |', '|---|---|---|');
  for (const c of checks) push('| ' + c.label + ' | ' + (c.isCode ? c.target : clean(c.target)) + ' | ' + clean(c.outcome) + ' |');
  push('', 'A Protected result means the logged-out request was refused or returned no data. An empty table or bucket can look the same.', '');

  push('## Findings', '');
  if (!findings.length) push(verdict === 'Incomplete' ? 'The check is incomplete. No findings were recorded in the parts that ran; this is not a pass.' : 'No problems were found in the checks that ran.', '');
  findings.forEach((f, i) => {
    push('### F' + (i + 1) + '. ' + f.severity + ': ' + f.title, '',
      '- **Evidence:** ' + f.evidence,
      '- **Why it matters:** ' + f.why,
      '- **Direction:** ' + f.direction, '');
  });

  if (review.length) push('## Needs a manual look', '', ...review.map((x) => '- ' + x), '');

  const info = [];
  const seen = new Set();
  for (const x of [...arr(S.informational), ...arr(D.publicConfig)]) {
    const key = String(x.masked || x.type);
    if (seen.has(key)) continue;
    seen.add(key);
    info.push('- ' + clean(x.type) + ': ' + code(x.masked || '[hidden]') + (x.placeholder && !x.publicByDesign ? ' (looks like a placeholder)' : ' (public by design; access rules still need to protect your data)'));
  }
  for (const c of arr(L.buckets)) {
    if (c.publicBucket === true && c.outcome !== 'Exposed') info.push('- Storage bucket ' + code(c.target) + ' is public: anyone who has a file link can download that file.');
  }
  if (info.length) push('## For information', '', ...info, '');

  push('## What this free version did not check', '',
    '- **Cross-user access was not tested:** this run did not check whether one user can read, change, create or delete another user\'s data.',
    '- **Builder-specific fix prompts are not included:** this report gives only a general direction for each finding.',
    '- **Other limitations:** only a limited sample was read, and server functions that do not answer a simple read request were not tested further.');
  if (skipped.length) {
    push('', '### Skipped or incomplete in this run', '', ...Array.from(new Set(skipped)).map((x) => '- ' + x));
  } else {
    push('', 'No additional checks were skipped in this run.');
  }
  push('');

  const link = /^https?:\/\//i.test(UPGRADE_URL)
    ? '[Get the full Stranger Check](' + UPGRADE_URL + ')'
    : 'Full version link: ' + UPGRADE_URL;
  push('## Upgrade', '',
    'The full Stranger Check ($19) adds cross-user read, edit, create and delete tests, paste-ready fix prompts for Lovable, Bolt and Cursor, and a full report. The $49 option adds Dan\'s personal review.',
    '', link, '');

  const output = lines.join('\n');
  const file = path.join(dir, 'report.md');
  fs.writeFileSync(file, output, { mode: 0o600 });
    console.log(JSON.stringify({ out: file, verdict, findings: findings.length, ran, notChecked }, null, 2));
  if (assessment.fatal) {
    console.error('Incomplete: ' + assessment.top);
    process.exitCode = 2;
  }
}

main();
