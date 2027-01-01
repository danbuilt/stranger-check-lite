#!/usr/bin/env node
'use strict';
// run.js: runs the read-only Stranger Check Lite checks and writes the report.
// Usage: node run.js <app-url> --confirm-ownership [--project <dir>] [--staging | --confirm-production]
//        [--supabase-url <url>] [--out <dir>] [--delay <ms>]

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('./lib');
const safety = require('./run-safety');

const USAGE = 'Usage: node run.js <app-url> --confirm-ownership [--project <dir>] [--staging | --confirm-production] [--supabase-url <url>] [--out <dir>] [--delay <ms>]';

function fail(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

function isLocal(u) {
  const h = u.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
}

function run(script, args) {
  console.error('\n== ' + script + ' ==');
  const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: 'inherit', env: Object.assign(safety.childEnv(), { STRANGER_CHECK_OUTPUT_DIR: activeOutDir }) });
  return r.status === 0;
}

let activeOutDir = '';

function main() {
  const args = lib.parseArgs(process.argv.slice(2));
  const url = args._[0];
  if (args.help) { console.log(USAGE); return; }
  if (!url) fail(USAGE);
  const allowed = new Set(['_', 'confirm-ownership', 'project', 'staging', 'confirm-production', 'supabase-url', 'out', 'delay', 'help']);
  for (const k of Object.keys(args)) if (!allowed.has(k)) fail('Unknown option: --' + k + '\n' + USAGE);
  if (args['confirm-ownership'] !== true) fail('Stopped: confirm that the app is yours or that you have written permission to test it, then rerun with --confirm-ownership.');

  let parsed;
  try { parsed = new URL(lib.normalizeUrl(url)); } catch { fail('Invalid app URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) fail('Only HTTP and HTTPS URLs are supported.');
  if (parsed.username || parsed.password) fail('Do not include a username or password in the app URL.');
  if (args.staging && args['confirm-production']) fail('Choose either --staging or --confirm-production, not both.');

  const local = isLocal(parsed);
  if (!local && args.staging !== true && args['confirm-production'] !== true) {
    fail('Stopped: use a staging or preview deployment if you can. Rerun with --staging for staging, or ask the user and rerun with --confirm-production for production.');
  }
  let delay = [];
  if (args.delay !== undefined) {
    const n = Number(args.delay);
    if (!Number.isFinite(n) || n < lib.DEFAULT_DELAY_MS) fail('--delay must be a number of at least ' + lib.DEFAULT_DELAY_MS + ' milliseconds.');
    delay = ['--delay', String(n)];
  }
  for (const k of ['project', 'out', 'supabase-url']) {
    if (args[k] !== undefined && typeof args[k] !== 'string') fail('--' + k + ' needs a value.');
  }

  process.umask(0o077);
  const outDir = path.resolve(String(args.out || 'stranger-check-report'));
  activeOutDir = outDir;
  fs.mkdirSync(outDir, { recursive: true });
  const f = (n) => path.join(outDir, n);

  // Avoid mixing this run with an earlier report or overwriting another edition's report.
  const reportFile = f('report.md');
  if (fs.existsSync(reportFile)) {
    const existing = fs.readFileSync(reportFile, 'utf8');
    if (!existing.startsWith('# Stranger Check Lite report\n')) {
      fail('Stopped: ' + reportFile + ' contains a different report. Choose another folder with --out.');
    }
  }
  for (const n of ['discovery.json', 'secrets.json', 'logged-out.json']) {
    if (!fs.existsSync(f(n))) continue;
    let previous = null;
    try { previous = lib.readJson(f(n)); } catch {}
    if (!previous || previous.tool !== 'stranger-check-lite') {
      fail('Stopped: ' + f(n) + ' was not created by Stranger Check Lite. Choose another folder with --out.');
    }
  }
  for (const n of ['report.md', 'discovery.json', 'secrets.json', 'logged-out.json']) {
    if (fs.existsSync(f(n))) fs.unlinkSync(f(n));
  }

  const disc = [lib.normalizeUrl(url), '--out', f('discovery.json'), ...delay];
  if (args.project) disc.push('--project', path.resolve(args.project));
  if (args['supabase-url']) disc.push('--supabase-url', args['supabase-url']);
  if (!run('discover.js', disc)) fail('discover.js failed', 1);

  const sec = ['--discovery', f('discovery.json'), '--out', f('secrets.json'), ...delay];
  if (args.project) sec.push('--project', path.resolve(args.project));
  if (!run('scan-secrets.js', sec)) fail('scan-secrets.js failed', 1);

  if (!run('check-logged-out.js', ['--discovery', f('discovery.json'), '--out', f('logged-out.json'), ...delay])) fail('check-logged-out.js failed', 1);

  const environment = local ? 'local' : args.staging ? 'staging' : 'production';
  const reportResult = spawnSync(process.execPath, [path.join(__dirname, 'report-lite.js'), '--dir', outDir, '--environment', environment], { stdio: 'inherit', env: process.env });
  if (reportResult.status === 2 && fs.existsSync(reportFile)) {
    process.exitCode = 2;
  } else if (reportResult.status !== 0) fail('report-lite.js failed', 1);
  console.error('\nReport: ' + reportFile);
}

main();
