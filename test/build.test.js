import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { globToRegExp, imageNameFor, pagePath, stripSiteName } from '../dist/build.js';
import { buildSite, CardError, imageInfo, parseHead } from '../dist/index.js';
import { tempDir } from './helpers.js';

function site(files) {
  const dir = tempDir('socialcard-site-');
  for (const [name, html] of Object.entries(files)) {
    const path = join(dir, ...name.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, html);
  }
  return dir;
}

const read = (dir, name) => readFileSync(join(dir, ...name.split('/')), 'utf8');
const meta = (html, key) => parseHead(html).meta.get(key)?.content;

describe('build helpers', () => {
  it('names images after pages', () => {
    assert.equal(imageNameFor('index.html'), 'index');
    assert.equal(imageNameFor('blog/index.html'), 'blog');
    assert.equal(imageNameFor('blog/post/index.htm'), 'blog/post');
    assert.equal(imageNameFor('about.html'), 'about');
    assert.equal(pagePath('index.html'), '/');
    assert.equal(pagePath('blog/index.html'), '/blog/');
    assert.equal(pagePath('about.html'), '/about.html');
  });

  it('strips the site name from titles', () => {
    assert.equal(stripSiteName('Post | Site', 'Site'), 'Post');
    assert.equal(stripSiteName('Post — Site', 'site'), 'Post');
    assert.equal(stripSiteName('Site :: Post', 'Site'), 'Post');
    assert.equal(stripSiteName('Site', 'Site'), 'Site');
    assert.equal(stripSiteName('Post | A.B', 'A.B'), 'Post');
    assert.equal(stripSiteName('Post', undefined), 'Post');
  });

  it('matches globs', () => {
    assert.ok(globToRegExp('drafts/**').test('drafts/a/b.html'));
    assert.ok(globToRegExp('**/404.html').test('404.html'));
    assert.ok(globToRegExp('**/404.html').test('en/404.html'));
    assert.ok(globToRegExp('./tag/*.html').test('tag/a.html'));
    assert.ok(!globToRegExp('tag/*.html').test('tag/a/b.html'));
    assert.ok(globToRegExp('page?.html').test('page1.html'));
    assert.ok(!globToRegExp('a.html').test('aXhtml'));
  });
});

describe('buildSite', () => {
  it('renders an image per page and adds the tags', async () => {
    const dir = site({
      'index.html':
        '<!doctype html>\n<html>\n  <head>\n    <title>Home | Acme</title>\n    <meta name="description" content="We &amp; you">\n  </head>\n  <body></body>\n</html>\n',
      'blog/hello world/index.html':
        '<html><head><meta property="og:title" content="Hello"><meta property="og:site_name" content="Acme Blog"><meta name="twitter:card" content="summary"><meta property="og:image:width" content="10"></head></html>',
      'about.html':
        '<head><title>About</title><meta property="og:image" content="https://cdn.example.com/a.png"></head>',
      'old.html': '<head><meta http-equiv="refresh" content="0;url=/"></head>',
      'empty.html': '<p>No title here</p>',
      'node_modules/x/index.html': '<title>dep</title>',
      '.hidden/index.html': '<title>hidden</title>',
      'style.css': 'body{}',
    });
    const seen = [];
    const result = await buildSite({
      dir,
      baseUrl: 'https://example.com/docs',
      siteName: 'Acme',
      onPage: (p) => seen.push(p.file),
    });
    assert.deepEqual(
      result.pages.map((p) => [p.file, p.status, p.reason]),
      [
        ['about.html', 'skipped', 'already has og:image'],
        ['blog/hello world/index.html', 'updated', undefined],
        ['empty.html', 'skipped', 'no title'],
        ['index.html', 'updated', undefined],
        ['old.html', 'skipped', 'redirect page'],
      ],
    );
    assert.deepEqual(
      seen,
      result.pages.map((p) => p.file),
    );
    assert.deepEqual([result.updated, result.skipped, result.failed], [2, 3, 0]);

    const home = read(dir, 'index.html');
    assert.equal(meta(home, 'og:image'), 'https://example.com/docs/og/index.png');
    assert.equal(meta(home, 'og:title'), 'Home', 'the site name suffix is left to og:site_name');
    assert.equal(meta(home, 'og:description'), 'We & you');
    assert.match(home, /<meta property="og:description" content="We &amp; you">/);
    assert.equal(meta(home, 'og:image:width'), '1200');
    assert.equal(meta(home, 'og:image:height'), '630');
    assert.equal(meta(home, 'og:image:type'), 'image/png');
    assert.equal(meta(home, 'og:image:alt'), 'Home');
    assert.equal(meta(home, 'og:site_name'), 'Acme');
    assert.equal(meta(home, 'twitter:card'), 'summary_large_image');
    assert.match(home, /\n {4}<meta name="twitter:card" content="summary_large_image">\n {2}<\/head>/);

    const post = read(dir, 'blog/hello world/index.html');
    assert.equal(meta(post, 'og:image'), 'https://example.com/docs/og/blog/hello%20world.png');
    assert.equal(meta(post, 'twitter:card'), 'summary', 'an existing twitter:card is kept');
    assert.equal(meta(post, 'og:title'), 'Hello');
    assert.equal(meta(post, 'og:image:width'), '1200', 'a leftover og:image:width is replaced');
    assert.equal(parseHead(post).tags.filter((t) => t.key === 'og:image:width').length, 1);

    assert.deepEqual(imageInfo(readFileSync(join(dir, 'og', 'index.png'))), {
      format: 'png',
      width: 1200,
      height: 630,
    });
    assert.ok(existsSync(join(dir, 'og', 'blog', 'hello world.png')));
    assert.equal(read(dir, 'about.html').includes('og/about.png'), false);

    // A second run finds og:image everywhere and changes nothing.
    const again = await buildSite({ dir, baseUrl: 'https://example.com/docs' });
    assert.equal(again.updated, 0);
    assert.equal(read(dir, 'index.html'), home);
  });

  it('replaces existing image tags with force', async () => {
    const html =
      '<head>\n  <title>T</title>\n  <meta property="og:image" content="old.png">\n  <meta property="og:image:alt" content="old">\n  <meta name="twitter:image" content="old.png">\n</head>';
    const dir = site({ 'a.html': html });
    const result = await buildSite({
      dir,
      baseUrl: 'https://example.com',
      force: true,
      template: 'minimal',
      theme: 'dark',
    });
    assert.equal(result.updated, 1);
    const out = read(dir, 'a.html');
    assert.equal(out.includes('old'), false);
    assert.equal(meta(out, 'og:image'), 'https://example.com/og/a.png');
    assert.equal(meta(out, 'og:image:alt'), 'T');
    assert.equal(meta(out, 'twitter:image'), undefined);
  });

  it('writes nothing in a dry run', async () => {
    const html = '<head><title>T</title></head>';
    const dir = site({ 'a.html': html });
    const result = await buildSite({ dir, baseUrl: 'https://example.com', dryRun: true });
    assert.equal(result.pages[0].status, 'updated');
    assert.equal(result.pages[0].imageUrl, 'https://example.com/og/a.png');
    assert.ok(result.pages[0].added.includes('og:image'));
    assert.equal(read(dir, 'a.html'), html);
    assert.equal(existsSync(join(dir, 'og')), false);
  });

  it('honours out, exclude, size, colors and logo, and warns about missing glyphs', async () => {
    const dir = site({
      'a.html': '<head><title>日本語 title</title></head>',
      'drafts/b.html': '<head><title>B</title></head>',
      'blog.html': '<head><title>Blog</title></head>',
      'blog/index.html': '<head><title>Blog index</title></head>',
    });
    const logo = join(dir, 'logo.png');
    writeFileSync(logo, readFileSync(new URL('./fixtures/logo.png', import.meta.url)));
    const result = await buildSite({
      dir,
      baseUrl: 'http://localhost:8080/',
      out: 'assets/cards',
      concurrency: 1,
      exclude: ['drafts/**'],
      width: 800,
      height: 420,
      colors: { accent: '#e11d48' },
      logo,
    });
    const byFile = Object.fromEntries(result.pages.map((p) => [p.file, p]));
    assert.equal(byFile['drafts/b.html'].reason, 'excluded');
    assert.equal(byFile['a.html'].image, 'assets/cards/a.png');
    assert.match(byFile['a.html'].warnings[0], /cannot draw 日 本 語/);
    assert.equal(byFile['blog/index.html'].image, 'assets/cards/blog.png');
    assert.equal(byFile['blog.html'].image, 'assets/cards/blog-page.png', 'names never collide');
    assert.equal(meta(read(dir, 'a.html'), 'og:image:width'), '800');
    assert.deepEqual(imageInfo(readFileSync(join(dir, 'assets', 'cards', 'a.png'))), {
      format: 'png',
      width: 800,
      height: 420,
    });
  });

  it('skips files that are not UTF-8, and reports pages that fail', async () => {
    const dir = site({ 'ok.html': '<head><title>OK</title></head>', 'b.html': '<head><title>B</title></head>' });
    writeFileSync(
      join(dir, 'latin1.html'),
      Buffer.from([...Buffer.from('<head><title>Caf'), 0xe9, ...Buffer.from('</title></head>')]),
    );
    mkdirSync(join(dir, 'og', 'b.png'), { recursive: true }); // a folder where the image should go
    const result = await buildSite({ dir, baseUrl: 'https://example.com' });
    const byFile = Object.fromEntries(result.pages.map((p) => [p.file, p]));
    assert.equal(byFile['latin1.html'].reason, 'not UTF-8');
    assert.equal(byFile['b.html'].status, 'failed');
    assert.match(byFile['b.html'].reason, /EISDIR|EPERM|illegal operation|operation not permitted/i);
    assert.equal(read(dir, 'b.html'), '<head><title>B</title></head>', 'a failed page is left as it was');
    assert.equal(byFile['ok.html'].status, 'updated');
  });

  it('rejects bad options', async () => {
    const dir = site({ 'a.html': '<title>A</title>' });
    const bad = [
      [{ dir, baseUrl: 'example.com' }, /absolute URL/],
      [{ dir, baseUrl: 'ftp://example.com' }, /https:\/\//],
      [{ dir, baseUrl: 'https://example.com', out: '../elsewhere' }, /must be inside/],
      [{ dir: join(dir, 'missing'), baseUrl: 'https://example.com' }, /Cannot read/],
      [{ dir, baseUrl: 'https://example.com', logo: join(dir, 'nope.png') }, /Cannot read logo/],
      [{ dir, baseUrl: 'https://example.com', template: 'nope' }, /Unknown template/],
    ];
    for (const [options, message] of bad) {
      await assert.rejects(buildSite(options), (e) => e instanceof CardError && message.test(e.message));
    }
  });
});
