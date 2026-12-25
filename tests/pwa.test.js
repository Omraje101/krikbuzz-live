// The service worker runs here with a pretend browser around it: a small cache and a network we can switch off.
// It was also tested in real Chrome with the network off; see the README.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import vm from 'node:vm';
import { createServer } from '../server/app.js';
import { memoryStore } from '../server/store/memory.js';
import { savedCard, saveCard } from '../client/src/device.js';
import { timeText } from '../client/src/match.js';

const ORIGIN = 'https://app.example';
const code = await readFile(new URL('../client/public/sw.js', import.meta.url), 'utf8');
const html = (version) => `<link rel="icon" href="/icon.svg"><script src="/assets/app-${version}.js"></script>`;

async function browser() {
  const site = { files: {}, down: false, slowMs: 0 }; // path -> text
  const deploy = (version) => { site.files = { '/': html(version), '/icon.svg': 'icon', [`/assets/app-${version}.js`]: `code ${version}` }; };
  deploy(1);
  const asked = [];
  const fetch = async (what) => {
    const { pathname } = new URL(what.url ?? what, ORIGIN);
    asked.push(pathname);
    if (site.slowMs) await sleep(site.slowMs);
    if (site.down) throw new TypeError('Failed to fetch');
    return pathname in site.files ? new Response(site.files[pathname]) : new Response('no', { status: 404 });
  };
  const stored = new Map(), full = (url) => new URL(url, ORIGIN).href;
  const cache = {
    match: async (url) => stored.get(full(url))?.clone(),
    put: async (url, res) => { stored.set(full(url), res); },
    add: async (url) => { const res = await fetch(url); if (!res.ok) throw new TypeError('bad answer'); stored.set(full(url), res); },
    delete: async (url) => stored.delete(full(url)),
    keys: async () => [...stored.keys()].map((url) => ({ url })),
  };
  const listeners = {};
  const caches = { open: async () => cache, match: cache.match, keys: async () => ['app-v1', 'old'], delete: async (n) => { caches.deleted = n; } };
  const self = { addEventListener: (name, fn) => { listeners[name] = fn; }, location: new URL(ORIGIN), skipWaiting() {}, clients: { claim() {} } };
  vm.runInNewContext(code.replace('SLOW_MS = 4000', 'SLOW_MS = 60'), { self, caches, fetch, URL, Promise, setTimeout, Error });

  /** Sends an event like the browser does. Returns the answer's text, or null if the worker left the request alone. */
  async function send(name, request) {
    let answer = null;
    const waits = [];
    listeners[name]({ request, waitUntil: (p) => waits.push(p), respondWith: (p) => { answer = p; } });
    const text = answer && await (await answer).text();
    return { text, done: Promise.all(waits) };
  }
  const get = (path, mode = 'cors', method = 'GET') => send('fetch', { url: full(path), method, mode });
  const open = async () => { const { text, done } = await get('/', 'navigate'); await done; return text; };
  return { site, deploy, asked, send, get, open, caches, saved: () => [...stored.keys()].map((url) => new URL(url).pathname).sort() };
}

test('after one visit the page and its files open without internet', async () => {
  const b = await browser();
  await (await b.send('install')).done;
  await (await b.send('activate')).done;
  assert.equal(b.caches.deleted, 'old');
  assert.deepEqual(b.saved(), ['/', '/assets/app-1.js', '/icon.svg']);
  b.site.down = true;
  assert.equal(await b.open(), html(1));
  assert.equal((await b.get('/assets/app-1.js')).text, 'code 1');
});

test('a new deploy is shown on the very next visit, and is then what opens offline', async () => {
  const b = await browser();
  await (await b.send('install')).done;
  b.deploy(2);
  assert.equal(await b.open(), html(2));
  assert.deepEqual(b.saved(), ['/', '/assets/app-2.js', '/icon.svg']); // nothing of version 1 is left
  b.site.down = true;
  assert.equal(await b.open(), html(2));
  assert.equal((await b.get('/assets/app-2.js')).text, 'code 2');
});

test('half a deploy or an error page never replaces a version that works', async () => {
  const b = await browser();
  await (await b.send('install')).done;
  b.deploy(2);
  delete b.site.files['/assets/app-2.js']; // the new page is there, its script is not
  await b.open();
  b.site.files = {}; // every answer is an error
  assert.equal(await b.open(), html(1));
  assert.deepEqual(b.saved(), ['/', '/assets/app-1.js', '/icon.svg']);
});

test('with very slow internet the saved page opens, and the new version is still fetched for next time', async () => {
  const b = await browser();
  await (await b.send('install')).done;
  b.deploy(2);
  b.site.slowMs = 150;
  assert.equal(await b.open(), html(1));
  b.site.down = true;
  assert.equal(await b.open(), html(2));
});

test('the API, logins, chat, Ask, other sites and /ws are never touched', async () => {
  const b = await browser();
  for (const [path, mode, method] of [['/api/matches'], ['/api/auth/login', 'cors', 'POST'], ['/api/matches/demo/chat'], ['/api/matches/demo/ask', 'cors', 'POST'],
    ['/api/matches/demo/predictions/me'], ['/api/health', 'navigate'], ['/ws'], ['https://other.example/assets/x.js']]) {
    assert.equal((await b.get(path, mode, method)).text, null, path);
  }
  assert.deepEqual(b.asked, []);
});

test('the server never sends the page in place of a missing script, and lets browsers keep only files with a hash', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'dist-'));
  await mkdir(join(dist, 'assets'));
  for (const [name, text] of [['index.html', html(1)], ['sw.js', code], ['assets/app-1.js', 'code 1']]) await writeFile(join(dist, name), text);
  const app = await createServer({ store: memoryStore(), intervalMs: 1e8, dist });
  await new Promise((r) => app.server.listen(0, r));
  const get = async (path) => { const res = await fetch(`http://localhost:${app.server.address().port}${path}`); return [res.status, res.headers.get('cache-control')]; };
  try {
    assert.deepEqual(await get('/assets/app-1.js'), [200, 'public, max-age=31536000, immutable']);
    assert.equal((await get('/assets/app-0.js'))[0], 404);
    for (const path of ['/', '/index.html', '/sw.js', '/some/page']) assert.deepEqual(await get(path), [200, 'no-cache'], path);
  } finally { await app.close(); await rm(dist, { recursive: true }); }
});

test('the manifest has what browsers need to install the app, and its icons exist in the right size', async () => {
  const root = new URL('../client/public/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'));
  assert.ok(manifest.name && manifest.short_name && manifest.start_url === '/' && manifest.display === 'standalone');
  for (const icon of manifest.icons) {
    const png = await readFile(new URL(icon.src.slice(1), root));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable') && manifest.icons.some((i) => i.sizes === '192x192'));
});

test('the scorecard on the device: saved, read back, and no crash when storage is full, blocked or broken', () => {
  const data = {};
  globalThis.localStorage = { setItem: (k, v) => { data[k] = v; }, getItem: (k) => data[k] ?? null };
  assert.equal(savedCard('demo'), null);
  saveCard('demo', { card: { seq: 5 }, savedAt: 1 });
  assert.deepEqual(savedCard('demo'), { card: { seq: 5 }, savedAt: 1 });
  assert.equal(savedCard('friendly'), null);
  data['scorecard-v1:demo'] = '{broken';
  assert.equal(savedCard('demo'), null);
  globalThis.localStorage = { setItem() { throw new Error('full'); }, getItem() { throw new Error('blocked'); } };
  saveCard('demo', {});
  assert.equal(savedCard('demo'), null);
  delete globalThis.localStorage;
});

test('the time of the last update', () => {
  const now = new Date(2026, 11, 25, 16, 0);
  assert.equal(timeText(new Date(2026, 11, 25, 15, 45), now).replace(/\s/g, ' '), '3:45 PM');
  assert.equal(timeText(new Date(2026, 11, 24, 15, 45), now).replace(/\s/g, ' '), '24 Dec, 3:45 PM');
});
