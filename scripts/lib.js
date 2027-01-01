#!/usr/bin/env node
'use strict';
// Shared helpers for Stranger Check Lite. Plain Node 18+, no dependencies.

const fs = require('fs');
const path = require('path');
const safety = require('./run-safety');
safety.prepareProxy();

const USER_AGENT = 'StrangerCheckLite/1.0 (owner-run pre-launch check)';
const DEFAULT_DELAY_MS = 250;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 2) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; }
      else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Sequential, polite HTTP. One request at a time with a small delay between requests.
let lastRequestAt = 0;
let requestCount = 0;
async function request(url, opts = {}) {
  const method = String(opts.method || 'GET').toUpperCase();
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only HTTP and HTTPS URLs are supported.');
  // Supabase uses POST to list files in a bucket. This is the only POST allowed, and it only reads.
  const storageList = method === 'POST' && /^\/storage\/v1\/object\/list\/[^/]+$/.test(u.pathname) && !u.search;
  if (method !== 'GET' && method !== 'HEAD' && !storageList) throw new Error('Blocked a request that is not read-only.');
  for (const k of Object.keys(opts.headers || {})) {
    if (/^(cookie|x-http-method|x-http-method-override|x-method-override)$/i.test(k)) throw new Error('Blocked a disallowed request header.');
  }
  const requested = opts.delayMs === undefined ? DEFAULT_DELAY_MS : Number(opts.delayMs);
  const delay = Number.isFinite(requested) ? Math.max(DEFAULT_DELAY_MS, requested) : DEFAULT_DELAY_MS;
  const wait = lastRequestAt + delay - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
  requestCount++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);
  try {
    const res = await fetch(url, {
      method,
      headers: Object.assign({ 'user-agent': USER_AGENT }, opts.headers || {}),
      body: storageList ? JSON.stringify({ prefix: '', limit: 100, offset: 0 }) : undefined,
      redirect: 'manual',
      signal: controller.signal,
    });
    let text = '';
    try {
      if (method !== 'HEAD') text = await res.text();
    } catch (err) {
      const failed = { ok: false, status: 0, headers: res.headers, text: '', url, error: 'Could not read the response body: ' + safety.describeError(err, opts.timeoutMs ?? 15000) };
      safety.track(url, failed, true);
      return failed;
    }
    if (text.length > 5_000_000) text = text.slice(0, 5_000_000);
    const result = { ok: res.ok, status: res.status, headers: res.headers, text, url, error: undefined };
    safety.track(url, result, true);
    return result;
  } catch (err) {
    const result = { ok: false, status: 0, headers: new Headers(), text: '', url, error: safety.describeError(err, opts.timeoutMs ?? 15000) };
    safety.track(url, result, false);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

// Follow redirects only within the same website, so the check stays on the app the user confirmed.
async function http(url, opts = {}) {
  let current = await request(url, opts);
  if (opts.redirect !== 'follow') return current;
  for (let i = 0; i < 5 && [301, 302, 303, 307, 308].includes(current.status); i++) {
    const loc = current.headers.get('location');
    if (!loc) break;
    let next;
    try { next = new URL(loc, current.url); } catch { break; }
    if (next.origin !== new URL(url).origin) {
      current.error = 'The app redirected to another address, which was not followed (' + next.origin + '). If you own that address, run the check on it instead.';
      break;
    }
    current = await request(next.href, Object.assign({}, opts, { redirect: 'manual' }));
  }
  return current;
}

function jsonOf(res) {
  try { return JSON.parse(res.text); } catch { return null; }
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  if (data && ['discover', 'secrets', 'logged-out'].includes(data.step)) data.network = safety.networkInfo();
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function mask(value) {
  const v = String(value || '');
  if (v.length <= 12) return v.slice(0, 2) + '...' + v.slice(-2);
  return v.slice(0, 4) + '...' + v.slice(-4);
}

function b64urlDecode(s) {
  try {
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
  } catch { return ''; }
}

function decodeJwt(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(b64urlDecode(parts[0]));
    const payload = JSON.parse(b64urlDecode(parts[1]));
    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') return null;
    return { header, payload };
  } catch { return null; }
}

const AI_RE = /(^|[\-_\/])(ai|openai|anthropic|claude|gpt|llm|chat|completion|completions|generate|gemini|assistant|summar\w*|embedding\w*)([\-_\/]|$)/i;
function looksLikeAi(name) { return AI_RE.test(String(name || '')); }

const ADMIN_RE = /(^|\/)(admin|administrator|dashboard|manage|management|backoffice|back-office|internal|staff|console|settings|users|reports?)(\/|$|\?)/i;
function looksLikeAdmin(route) { return ADMIN_RE.test(String(route || '')); }

function normalizeUrl(u) {
  let s = String(u || '').trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s.replace(/\/+$/, '') || s;
}

module.exports = {
  DEFAULT_DELAY_MS, parseArgs, http, jsonOf, readJson, writeJson, mask,
  decodeJwt, looksLikeAi, looksLikeAdmin, normalizeUrl, getRequestCount: () => requestCount,
};
