// Shared helpers for the tests. This file has no tests of its own.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const u32be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** The first bytes of a PNG of this size (enough for imageInfo), padded to `size` bytes. */
export function png(width, height, size = 33) {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32be(13), 0x49, 0x48, 0x44, 0x52];
  const out = new Uint8Array(Math.max(size, 33));
  out.set([...head, ...u32be(width), ...u32be(height), 8, 6, 0, 0, 0]);
  return out;
}

/** A fake fetch: `routes` maps URLs to a string (HTML), bytes, a status number, a Response, or a function. */
export function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    let r = routes[String(url)];
    if (typeof r === 'function') r = await r(url, init);
    if (r instanceof Error) throw r;
    if (r instanceof Response) return r;
    if (r === undefined) return new Response('not found', { status: 404, statusText: 'Not Found' });
    if (typeof r === 'number') return new Response('', { status: r });
    if (typeof r === 'string') return new Response(r, { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response(r, { status: 200, headers: { 'content-type': 'image/png' } });
  };
  fn.calls = calls;
  return fn;
}

export function tempDir(name = 'socialcard-') {
  return mkdtempSync(join(tmpdir(), name));
}
