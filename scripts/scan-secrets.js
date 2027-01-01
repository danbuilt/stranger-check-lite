#!/usr/bin/env node
'use strict';
// scan-secrets.js: look for secret keys in the browser code, and optionally local source and env files.
// Values are masked immediately; full values are never written to disk or printed.
// Usage: node scan-secrets.js [--discovery <file>] [--url <app-url>] [--project <dir>] [--out <file>]

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const safety = require('./run-safety');

const MAX_BUNDLES = 40;
const SKIP_DIRS = new Set(['node_modules', '.git', 'coverage', 'stranger-check-report', '.cache', 'vendor', 'dist', 'build']);
const SCAN_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.html', '.json', '.map', '.txt', '.yaml', '.yml', '.toml']);

const PATTERNS = [
  { type: 'Stripe live secret key', re: /\bsk_live_[0-9a-zA-Z]{16,}/g, severity: 'Critical' },
  { type: 'Stripe live restricted key', re: /\brk_live_[0-9a-zA-Z]{16,}/g, severity: 'Critical' },
  { type: 'Stripe test secret key', re: /\b(?:sk|rk)_test_[0-9a-zA-Z]{16,}/g, severity: 'High' },
  { type: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, severity: 'Critical' },
  { type: 'OpenAI API key', re: /\bsk-(?:proj-|svcacct-|None-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}|\bsk-proj-[A-Za-z0-9_-]{40,}/g, severity: 'Critical' },
  { type: 'OpenAI-style secret key', re: /\bsk-[A-Za-z0-9]{32,}\b/g, severity: 'High' },
  { type: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, severity: 'Critical' },
  { type: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, severity: 'Low', context: 'google' },
  { type: 'GitHub token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}/g, severity: 'Critical' },
  { type: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, severity: 'High' },
  { type: 'SendGrid API key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, severity: 'Critical' },
  { type: 'Resend API key', re: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}/g, severity: 'High' },
  { type: 'npm token', re: /\bnpm_[A-Za-z0-9]{36}\b/g, severity: 'High' },
  { type: 'Supabase secret key', re: /\bsb_secret_[A-Za-z0-9_-]{10,}/g, severity: 'Critical' },
  { type: 'Private key', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY-----/g, severity: 'Critical' },
  { type: 'Database connection string with password', re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|amqps):\/\/[^\s:@/"'`]+:[^\s@/"'`]+@[^\s"'`]+/g, severity: 'Critical' },
  { type: 'Supabase JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, context: 'jwt' },
  { type: 'Stripe publishable key', re: /\bpk_(?:live|test)_[0-9a-zA-Z]{16,}/g, severity: 'Info', publicByDesign: true },
  { type: 'Supabase publishable key', re: /\bsb_publishable_[A-Za-z0-9_-]{10,}/g, severity: 'Info', publicByDesign: true },
];

const PLACEHOLDER_RE = /(your[_-]?|xxx+|example|placeholder|changeme|dummy|<[^>]+>|\$\{|process\.env|import\.meta\.env)/i;

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function scanText(text, file, findings, seen) {
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m;
    while ((m = p.re.exec(text))) {
      const value = m[0];
      let type = p.type;
      let severity = p.severity;
      let publicByDesign = !!p.publicByDesign;
      let note = null;
      if (p.context === 'jwt') {
        const d = lib.decodeJwt(value);
        if (!d) continue;
        const role = d.payload.role;
        const isSupabase = d.payload.iss === 'supabase' || d.payload.ref || role;
        if (!isSupabase) continue;
        if (role === 'service_role') { type = 'Supabase service_role key'; severity = 'Critical'; }
        else if (role === 'anon') { type = 'Supabase anon key'; severity = 'Info'; publicByDesign = true; }
        else continue;
      }
      if (p.context === 'google') {
        // Firebase web API keys are public by design; other Google keys may be restricted or not.
        const around = text.slice(Math.max(0, m.index - 400), m.index + 400);
        if (/firebase|authDomain|firebaseapp/i.test(around)) { type = 'Firebase web API key'; severity = 'Info'; publicByDesign = true; }
        else { note = 'Google API keys are only safe in the browser if restricted to specific APIs and referrers.'; severity = 'Low'; }
      }
      if (type === 'OpenAI-style secret key' && /sk-(ant|live|test|proj)/.test(value)) continue;
      const key = type + '|' + value + '|' + file;
      if (seen.has(key)) continue;
      seen.add(key);
      const placeholder = PLACEHOLDER_RE.test(value);
      findings.push({
        type, severity: placeholder && !publicByDesign ? 'Info' : severity,
        publicByDesign, placeholder,
        masked: type === 'Private key' ? '(private key block)' : lib.mask(value),
        file, line: lineOf(text, m.index),
        note: placeholder ? 'Looks like a placeholder.' : note,
      });
    }
  }
}

function walk(dir, out = [], depth = 0) {
  if (depth > 12 || out.length > 5000) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !safety.excluded(full, true)) walk(full, out, depth + 1); }
    else if (e.isFile() && !safety.excluded(full, false)) {
      const ext = path.extname(e.name).toLowerCase();
      if (SCAN_EXT.has(ext) || e.name.startsWith('.env')) {
        try { if (fs.statSync(full).size <= 5_000_000) out.push(full); } catch {}
      }
    }
  }
  return out;
}

function sameOriginScripts(html, baseUrl) {
  const base = new URL(baseUrl);
  const out = [];
  const re = /(?:src|href)\s*=\s*["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    try { const abs = new URL(m[1], base); if (abs.origin === base.origin) out.push(abs.href); } catch {}
  }
  return Array.from(new Set(out));
}

async function main() {
  const args = lib.parseArgs(process.argv.slice(2));
  const outFile = args.out || 'stranger-check-report/secrets.json';
  const delayMs = args.delay ? Number(args.delay) : undefined;
  let discovery = null;
  if (args.discovery && fs.existsSync(String(args.discovery))) discovery = lib.readJson(String(args.discovery));
  const appUrl = args.url ? lib.normalizeUrl(args.url) : discovery && discovery.appUrl;
  safety.setupFromArgs(args, String(outFile), discovery);
  const findings = [];
  const seen = new Set();
  const scanned = [];
  const notes = [];
  const browserScan = { pageScanned: false, status: null, reason: 'no app URL was provided', networkError: false, pageNetworkError: false, incomplete: false, failedScripts: [] };

  const bundleUrls = new Set(discovery && discovery.bundleUrls || []);
  if (appUrl) {
    const page = await lib.http(appUrl + '/', { delayMs, redirect: 'follow' });
    browserScan.status = page.status;
    if (page.status >= 200 && page.status < 300 && !page.error) {
      scanText(page.text, appUrl + '/', findings, seen);
      scanned.push({ file: appUrl + '/', where: 'browser' });
      browserScan.pageScanned = true;
      browserScan.reason = null;
      for (const u of sameOriginScripts(page.text, page.url || appUrl)) bundleUrls.add(u);
    } else {
      browserScan.reason = page.status === 0 ? (page.error || 'request failed') : page.error ? page.error : 'HTTP ' + page.status;
      browserScan.incomplete = true;
      if (safety.inconclusive(page)) {
        browserScan.networkError = true;
        browserScan.pageNetworkError = true;
      }
      notes.push('Deployed browser code was NOT scanned: could not fetch app page for the secret scan (' + browserScan.reason + ').');
    }
  }
  if (bundleUrls.size > MAX_BUNDLES) {
    browserScan.incomplete = true;
    notes.push('Stopped after ' + MAX_BUNDLES + ' browser scripts; some code was not scanned for secrets.');
  }
  let n = 0;
  for (const u of bundleUrls) {
    if (n++ >= MAX_BUNDLES) break;
    const res = await lib.http(u, { delayMs });
    if (res.status !== 200) {
      browserScan.incomplete = true;
      const why = res.status === 0 ? (res.error || 'request failed') : 'HTTP ' + res.status;
      notes.push('Could not scan a browser script for secrets: ' + u + ' (' + why + ').');
      if (safety.inconclusive(res)) {
        browserScan.networkError = true;
        browserScan.failedScripts.push(why);
      }
      continue;
    }
    scanText(res.text, u, findings, seen);
    scanned.push({ file: u, where: 'browser' });
  }

  const project = args.project || (discovery && discovery.projectDir);
  let localScan = null;
  if (project) {
    const dir = path.resolve(String(project));
    localScan = { files: 0, errors: [] };
    for (const f of walk(dir)) {
      let text = '';
      try { text = fs.readFileSync(f, 'utf8'); }
      catch {
        const msg = 'Could not read local project file ' + path.relative(dir, f) + '.';
        localScan.errors.push(msg); notes.push(msg); continue;
      }
      const rel = path.relative(dir, f);
      scanText(text, rel, findings, seen);
      scanned.push({ file: rel, where: path.basename(f).startsWith('.env') ? 'env file' : 'source' });
      localScan.files++;
    }
  }

  const secrets = findings.filter((f) => !f.publicByDesign && !f.placeholder);
  const info = findings.filter((f) => f.publicByDesign || f.placeholder);
  const result = {
    tool: 'stranger-check-lite', step: 'secrets', generatedAt: new Date().toISOString(),
    scannedCount: scanned.length, scanned, secrets, informational: info, notes,
    browserScan, localScan,
    outcome: secrets.length ? 'Exposed' : (!browserScan.pageScanned || browserScan.incomplete) ? 'Not checked' : 'Protected',
  };
  lib.writeJson(outFile, result);
  console.log(JSON.stringify({ out: outFile, scanned: scanned.length, secrets: secrets.map((s) => s.severity + ' ' + s.type + ' ' + s.masked + ' @ ' + s.file + ':' + s.line), informational: info.length, outcome: result.outcome }, null, 2));
}

main().catch((e) => { console.error('scan-secrets failed: ' + (e && e.stack || e)); process.exit(1); });
