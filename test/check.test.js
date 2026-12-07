import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { checkHtml, checkPage, LIMITS } from '../dist/index.js';
import { fakeFetch, png, tempDir } from './helpers.js';

const GOOD = `<!doctype html><html><head>
  <title>Hello world | Site</title>
  <meta property="og:title" content="Hello world">
  <meta property="og:description" content="A short description.">
  <meta property="og:image" content="https://example.com/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Hello world">
  <meta property="og:url" content="https://example.com/hello">
  <meta property="og:site_name" content="Site">
  <meta name="twitter:card" content="summary_large_image">
</head><body></body></html>`;

function page(tags, title = '<title>T</title>') {
  return `<html><head>${title}${tags}</head></html>`;
}

const messages = (r) => r.problems.map((p) => `${p.severity}: ${p.message}`);
const has = (r, severity, pattern) =>
  assert.ok(
    r.problems.some((p) => p.severity === severity && pattern.test(p.message)),
    `expected ${severity} ${pattern}, got:\n${messages(r).join('\n')}`,
  );

describe('checkPage', () => {
  it('finds nothing wrong with a complete page', async () => {
    const fetch = fakeFetch({
      'https://example.com/hello': GOOD,
      'https://example.com/og.png': png(1200, 630, 50_000),
    });
    const r = await checkPage('https://example.com/hello', { fetch });
    assert.deepEqual(r.problems, []);
    assert.equal(r.errors, 0);
    assert.equal(r.url, 'https://example.com/hello');
    assert.deepEqual(r.images, [
      {
        url: 'https://example.com/og.png',
        loaded: true,
        status: 200,
        contentType: 'image/png',
        bytes: 50_000,
        format: 'png',
        width: 1200,
        height: 630,
      },
    ]);
    const x = r.previews.find((p) => p.platform === 'X');
    assert.deepEqual(x, {
      platform: 'X',
      title: 'Hello world',
      description: 'A short description.',
      image: 'https://example.com/og.png',
      imageStyle: 'large',
    });
    assert.equal(r.previews.find((p) => p.platform === 'Facebook').siteName, 'EXAMPLE.COM');
    assert.equal(r.previews.find((p) => p.platform === 'Slack').siteName, 'Site');
    assert.equal(r.previews.find((p) => p.platform === 'Discord').imageStyle, 'large');
    assert.equal(r.tags['og:title'], 'Hello world');
    assert.equal(r.tags.title, 'Hello world | Site');
    assert.equal(fetch.calls[0].init.headers['user-agent'], 'socialcard (+https://github.com/ckgiri/socialcard)');
  });

  it('reports a page with no tags at all', async () => {
    const r = await checkHtml('<html><body>hi</body></html>', 'https://example.com/');
    has(r, 'error', /no title/);
    has(r, 'error', /og:image is missing/);
    has(r, 'warning', /no description/);
    has(r, 'warning', /twitter:card is missing/);
    has(r, 'info', /og:url is missing/);
    has(r, 'info', /og:site_name is missing/);
    assert.equal(r.errors, 2);
    assert.deepEqual(
      r.problems.map((p) => p.severity),
      [...r.problems.map((p) => p.severity)].sort(
        (a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b),
      ),
    );
    for (const p of r.previews) assert.equal(p.imageStyle, 'none');
  });

  it('falls back to <title> and the meta description', async () => {
    const r = await checkHtml(
      page('<meta name="description" content="Meta desc">', '<title>Only title</title>'),
      'https://example.com/',
    );
    has(r, 'warning', /og:title is missing/);
    has(r, 'warning', /og:description is missing. Some platforms use the meta description/);
    assert.equal(r.previews.find((p) => p.platform === 'Facebook').title, 'Only title');
    assert.equal(r.previews.find((p) => p.platform === 'Facebook').description, 'Meta desc');
  });

  it('flags relative, protocol-relative, http and invalid image URLs', async () => {
    const fetch = fakeFetch({
      'https://example.com/img/og.png': png(1200, 630),
      'https://cdn.example.com/og.png': png(1200, 630),
      'http://example.com/og.png': png(1200, 630),
    });
    const rel = await checkHtml(page('<meta property="og:image" content="/img/og.png">'), 'https://example.com/a/', {
      fetch,
    });
    has(rel, 'error', /not an absolute URL \("\/img\/og.png"\)/);
    assert.equal(rel.images[0].url, 'https://example.com/img/og.png', 'it is still checked');
    const proto = await checkHtml(
      page('<meta property="og:image" content="//cdn.example.com/og.png">'),
      'https://example.com/',
      { fetch },
    );
    has(proto, 'warning', /starts with "\/\/"/);
    const http = await checkHtml(
      page('<meta property="og:image" content="http://example.com/og.png">'),
      'https://example.com/',
      { fetch },
    );
    has(http, 'warning', /uses http:\/\//);
    const invalid = await checkHtml(
      page('<meta property="og:image" content="https://exa mple.com:99999/x.png">'),
      'https://example.com/',
      { fetch },
    );
    has(invalid, 'error', /not a valid URL/);
  });

  it('reports images that do not load or are not images', async () => {
    const fetch = fakeFetch({
      'https://example.com/404.png': 404,
      'https://example.com/down.png': Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }),
      'https://example.com/slow.png': Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
      'https://example.com/page.png': '<html>not an image</html>',
      'https://example.com/odd.png': new Response(new Uint8Array([1, 2, 3, 4]), {
        headers: { 'content-type': 'image/png' },
      }),
    });
    const check = (name) =>
      checkHtml(page(`<meta property="og:image" content="https://example.com/${name}">`), 'https://example.com/', {
        fetch,
      });
    has(await check('404.png'), 'error', /does not load \(404\)/);
    has(await check('down.png'), 'error', /does not load \(ECONNREFUSED\)/);
    has(await check('slow.png'), 'error', /does not load \(timed out\)/);
    has(await check('page.png'), 'error', /served as text\/html/);
    has(await check('odd.png'), 'warning', /not a PNG, JPEG, GIF or WebP/);
  });

  it('checks formats, sizes, aspect ratios and file sizes against the documented limits', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const avif = new Uint8Array([0, 0, 0, 28, ...new TextEncoder().encode('ftypavif'), 0, 0, 0, 0]);
    const fetch = fakeFetch({
      'https://e.com/svg': svg,
      'https://e.com/avif': avif,
      'https://e.com/tiny': png(100, 100),
      'https://e.com/small-x': png(280, 280),
      'https://e.com/small': png(500, 262),
      'https://e.com/medium': png(800, 420),
      'https://e.com/huge': png(5000, 2620),
      'https://e.com/square': png(1200, 1200),
      'https://e.com/heavy': png(1200, 630, 6 * 1024 * 1024),
      'https://e.com/very-heavy': png(1200, 630, 10 * 1024 * 1024),
    });
    const check = (path) =>
      checkHtml(page(`<meta property="og:image" content="https://e.com/${path}">`), 'https://e.com/', { fetch });
    has(await check('svg'), 'error', /is an SVG/);
    has(await check('avif'), 'warning', /is AVIF. X supports only/);
    has(await check('tiny'), 'error', /Facebook needs at least 200×200/);
    has(await check('small-x'), 'error', /X's large image card needs at least 300×157/);
    const small = await check('small');
    has(small, 'warning', /LinkedIn asks for at least 1200×627.*Facebook shows images under 600×315 small/);
    assert.equal(small.previews.find((p) => p.platform === 'Facebook').imageStyle, 'small');
    const medium = await check('medium');
    has(medium, 'warning', /LinkedIn asks for at least 1200×627/);
    assert.ok(!messages(medium).some((m) => /under 600×315/.test(m)));
    has(await check('huge'), 'error', /X allows at most 4096×4096/);
    has(await check('square'), 'warning', /aspect ratio of 1.00:1/);
    has(await check('heavy'), 'error', /6.0 MB; X and LinkedIn allow 5 MB/);
    const veryHeavy = await check('very-heavy');
    has(veryHeavy, 'error', /Facebook allows 8 MB/);
    assert.ok(veryHeavy.images[0].bytes > LIMITS.facebook.maxBytes);
  });

  it('compares declared and real sizes, and checks twitter:image separately', async () => {
    const fetch = fakeFetch({ 'https://e.com/og.png': png(1200, 600), 'https://e.com/tw.png': png(1200, 600) });
    const r = await checkHtml(
      page(
        '<meta property="og:image" content="https://e.com/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:image" content="https://e.com/tw.png"><meta name="twitter:card" content="summary">',
      ),
      'https://e.com/',
      { fetch },
    );
    has(r, 'warning', /say 1200×630, but the image is 1200×600/);
    has(r, 'info', /"summary", so X shows a small square thumbnail/);
    assert.equal(r.images.length, 2);
    assert.equal(r.previews.find((p) => p.platform === 'X').image, 'https://e.com/tw.png');
    assert.equal(r.previews.find((p) => p.platform === 'X').imageStyle, 'small');
    assert.equal(r.previews.find((p) => p.platform === 'Discord').imageStyle, 'small');
  });

  it('warns when only twitter:image is set, and about unknown card types', async () => {
    const fetch = fakeFetch({ 'https://e.com/tw.png': png(1200, 630) });
    const r = await checkHtml(
      page('<meta name="twitter:image" content="https://e.com/tw.png"><meta name="twitter:card" content="gallery">'),
      'https://e.com/',
      { fetch },
    );
    has(r, 'warning', /og:image is missing; only X uses twitter:image/);
    has(r, 'warning', /twitter:card is "gallery"/);
    assert.equal(r.previews.find((p) => p.platform === 'Facebook').image, 'https://e.com/tw.png');
  });

  it('flags long titles and descriptions', async () => {
    const long = (n) => 'x'.repeat(n);
    const x = await checkHtml(
      page(`<meta property="og:title" content="${long(71)}"><meta property="og:description" content="${long(201)}">`),
      'https://e.com/',
    );
    has(x, 'warning', /title is 71 characters; X allows 70/);
    has(x, 'warning', /description is 201 characters; X allows 200/);
    const approx = await checkHtml(
      page(`<meta property="og:title" content="${long(65)}"><meta name="description" content="${long(170)}">`),
      'https://e.com/',
    );
    has(approx, 'info', /title is 65 characters; titles over about 60 are often cut \(approximate\)/);
    has(approx, 'info', /description is 170 characters.*\(approximate\)/);
  });

  it('follows redirects and reports pages that fail', async () => {
    const redirected = new Response(GOOD, { status: 200 });
    Object.defineProperty(redirected, 'url', { value: 'https://example.com/final' });
    const fetch = fakeFetch({
      'https://example.com/start': redirected,
      'https://example.com/og.png': png(1200, 630),
      'https://example.com/gone': 410,
      'https://example.com/down': new Error('getaddrinfo ENOTFOUND'),
    });
    assert.equal((await checkPage('https://example.com/start', { fetch })).url, 'https://example.com/final');
    await assert.rejects(checkPage('https://example.com/gone', { fetch }), /answered 410/);
    await assert.rejects(checkPage('https://example.com/down', { fetch }), /Cannot fetch .*ENOTFOUND/);
    await assert.rejects(checkPage('ftp://example.com/', { fetch }), /Only http and https/);
  });

  it('treats a bare host name as https', async () => {
    const fetch = fakeFetch({ 'https://example.com/hello': GOOD, 'https://example.com/og.png': png(1200, 630) });
    assert.equal((await checkPage('example.com/hello', { fetch })).errors, 0);
  });

  it('checks local files, finding images in the site folder before they are deployed', async () => {
    const dir = tempDir('socialcard-check-');
    mkdirSync(join(dir, 'blog', 'post'), { recursive: true });
    mkdirSync(join(dir, 'og'), { recursive: true });
    writeFileSync(join(dir, 'og', 'post.png'), png(1200, 630, 1000));
    const html = page(
      '<meta property="og:image" content="https://example.com/og/post.png"><meta property="og:image:alt" content="x"><meta name="twitter:card" content="summary_large_image">',
    );
    writeFileSync(join(dir, 'blog', 'post', 'index.html'), html);
    writeFileSync(join(dir, 'rel.html'), page('<meta property="og:image" content="og/post.png">'));
    writeFileSync(join(dir, 'missing.html'), page('<meta property="og:image" content="og/nope.png">'));

    const fetch = fakeFetch({});
    const r = await checkPage(join(dir, 'blog', 'post', 'index.html'), { fetch });
    assert.equal(r.url, pathToFileURL(join(dir, 'blog', 'post', 'index.html')).href);
    assert.equal(r.images[0].loaded, true);
    assert.equal(r.images[0].width, 1200);
    assert.equal(r.images[0].localFile, pathToFileURL(join(dir, 'og', 'post.png')).href);
    assert.equal(fetch.calls.length, 0, 'nothing is downloaded');
    assert.equal(r.errors, 0);

    const rel = await checkPage(join(dir, 'rel.html'), { fetch });
    has(rel, 'error', /not an absolute URL/);
    assert.equal(rel.images[0].width, 1200);
    has(await checkPage(join(dir, 'missing.html'), { fetch }), 'error', /does not load \(ENOENT\)/);

    const based = await checkPage(join(dir, 'rel.html'), { fetch, baseUrl: 'https://example.com/' });
    assert.equal(based.images[0].url, 'https://example.com/og/post.png');
    assert.equal(based.images[0].loaded, true);

    await assert.rejects(checkPage(join(dir, 'nope.html'), { fetch }), /Cannot read/);
  });
});
