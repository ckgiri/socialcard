import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { imageInfo, mimeType } from '../dist/image-info.js';

const bytes = (...parts) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const u32be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16be = (n) => [(n >> 8) & 255, n & 255];
const u16le = (n) => [n & 255, (n >> 8) & 255];
const u32le = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

const png = (width, height) =>
  bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], u32be(13), 'IHDR', u32be(width), u32be(height), [8, 6, 0, 0, 0]);

describe('imageInfo', () => {
  it('reads PNG sizes', () => {
    assert.deepEqual(imageInfo(png(1200, 630)), { format: 'png', width: 1200, height: 630 });
    assert.deepEqual(imageInfo(png(1, 1).subarray(0, 10)), { format: 'png' });
  });

  it('reads GIF sizes', () => {
    assert.deepEqual(imageInfo(bytes('GIF89a', u16le(640), u16le(320))), { format: 'gif', width: 640, height: 320 });
    assert.deepEqual(imageInfo(bytes('GIF87a')), { format: 'gif' });
  });

  it('reads JPEG sizes after APP and other segments, skipping padding and restart markers', () => {
    const app0 = [
      0xff,
      0xe0,
      ...u16be(16),
      ...'JFIF\0'.split('').map((c) => c.charCodeAt(0)),
      1,
      1,
      0,
      0,
      1,
      0,
      1,
      0,
      0,
    ];
    const dht = [0xff, 0xc4, ...u16be(4), 0, 0];
    const sof2 = [0xff, 0xc2, ...u16be(17), 8, ...u16be(630), ...u16be(1200), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
    const jpg = bytes([0xff, 0xd8], app0, [0xff, 0xff], [0xff, 0xd0], [0x00], dht, sof2);
    assert.deepEqual(imageInfo(jpg), { format: 'jpeg', width: 1200, height: 630 });
    assert.deepEqual(imageInfo(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 16])), { format: 'jpeg' });
  });

  it('reads the three kinds of WebP', () => {
    const riff = (chunk, body) => bytes('RIFF', u32le(100), 'WEBP', chunk, u32le(body.length), body);
    const lossy = riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(1200), ...u16le(630)]);
    assert.deepEqual(imageInfo(lossy), { format: 'webp', width: 1200, height: 630 });
    const bits = (1200 - 1) | ((630 - 1) << 14);
    const lossless = riff('VP8L', [0x2f, ...u32le(bits)]);
    assert.deepEqual(imageInfo(lossless), { format: 'webp', width: 1200, height: 630 });
    const ext = riff('VP8X', [0, 0, 0, 0, 1199 & 255, 1199 >> 8, 0, 629 & 255, 629 >> 8, 0]);
    assert.deepEqual(imageInfo(ext), { format: 'webp', width: 1200, height: 630 });
    assert.deepEqual(imageInfo(bytes('RIFF', u32le(4), 'WEBP')), { format: 'webp' });
  });

  it('recognises SVG, AVIF, BMP and ICO', () => {
    const svg = (s) => imageInfo(new TextEncoder().encode(s));
    assert.deepEqual(svg('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), { format: 'svg' });
    assert.deepEqual(svg('<?xml version="1.0"?>\n<!-- hi -->\n<!DOCTYPE svg PUBLIC "x">\n<svg>'), { format: 'svg' });
    assert.deepEqual(imageInfo(bytes(u32be(28), 'ftypavif', u32be(0))), { format: 'avif' });
    assert.deepEqual(imageInfo(bytes('BM', u32le(0))), { format: 'bmp' });
    assert.deepEqual(imageInfo(bytes([0, 0, 1, 0, 1, 0])), { format: 'ico' });
  });

  it('returns undefined for anything else', () => {
    assert.equal(imageInfo(new TextEncoder().encode('<!doctype html><html>')), undefined);
    assert.equal(imageInfo(new Uint8Array(0)), undefined);
  });

  it('gives MIME types', () => {
    assert.equal(mimeType('png'), 'image/png');
    assert.equal(mimeType('svg'), 'image/svg+xml');
  });
});
