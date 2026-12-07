import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { formatCheck, run } from '../dist/cli-run.js';
import { imageInfo } from '../dist/index.js';
import { fakeFetch, png, tempDir } from './helpers.js';

async function cli(args, extra = {}) {
  const out = [];
  const err = [];
  const code = await run(args, { out: (t) => out.push(t), err: (t) => err.push(t), ...extra });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const FONT = new URL('../fonts/inter-latin-400-normal.woff', import.meta.url);
const LOGO = new URL('./fixtures/logo.png', import.meta.url);

function siteDir() {
  const dir = tempDir('socialcard-cli-');
  mkdirSync(join(dir, 'dist', 'blog'), { recursive: true });
  writeFileSync(join(dir, 'dist', 'index.html'), '<html><head><title>Home</title></head></html>');
  writeFileSync(join(dir, 'dist', 'blog', 'index.html'), '<html><head><title>Blog</title></head></html>');
  writeFileSync(
    join(dir, 'dist', 'skip.html'),
    '<head><meta property="og:image" content="https://x.com/a.png"></head>',
  );
  return dir;
}

describe('cli basics', () => {
  it('prints help and the version', async () => {
    assert.match((await cli(['--help'])).out, /^socialcard: social share images/);
    assert.match((await cli(['help'])).out, /Usage: socialcard <command>/);
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal((await cli(['-v'])).out, pkg.version);
  });

  it('exits with 2 on usage errors', async () => {
    const cases = [
      [[], /No command given/],
      [['dance'], /Unknown command: dance/],
      [['--nope'], /Unknown option '--nope'/],
      [['build'], /build needs one folder/],
      [['build', 'dist'], /build needs --base-url/],
      [['check'], /check needs a URL/],
      [['render'], /render needs --title/],
      [['render', 'x', '--title', 'a'], /render takes no arguments/],
      [['render', '--title', 'a', '-o', 'a.jpg'], /must end in .png or .svg/],
      [['render', '--title', 'a', '--template', 'fancy'], /Unknown template "fancy"/],
      [['render', '--title', 'a', '--theme', 'blue'], /--theme must be light or dark/],
      [['render', '--title', 'a', '--emoji', 'apple'], /--emoji must be none or twemoji/],
      [['render', '--title', 'a', '--width', 'wide'], /--width must be a whole number/],
      [['render', '--title', 'a', '--font', 'x.woff2'], /WOFF2 is not supported/],
      [['render', '--title', 'a', '--font', 'missing.ttf'], /Cannot read font missing.ttf/],
      [['render', '--title', 'a', '--config', 'missing.json'], /Cannot read missing.json/],
    ];
    const cwd = tempDir();
    for (const [args, message] of cases) {
      const r = await cli(args, { cwd });
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.err, message, args.join(' '));
      assert.match(r.err, /Usage: socialcard/);
    }
  });
});

describe('cli render', () => {
  it('writes a PNG or an SVG', async () => {
    const cwd = tempDir();
    copyFileSync(LOGO, join(cwd, 'logo.png'));
    const r = await cli(
      [
        'render',
        '--title',
        'Hello',
        '--description',
        'World',
        '--logo',
        'logo.png',
        '--image',
        'logo.png',
        '--accent',
        '#e11d48',
      ],
      { cwd },
    );
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, 'Wrote card.png');
    assert.deepEqual(imageInfo(readFileSync(join(cwd, 'card.png'))), { format: 'png', width: 1200, height: 630 });

    const svg = await cli(
      [
        'render',
        '--title',
        'Hi',
        '-o',
        'out.svg',
        '--template',
        'github',
        '--theme',
        'dark',
        '--width',
        '800',
        '--height',
        '420',
      ],
      { cwd },
    );
    assert.equal(svg.code, 0, svg.err);
    assert.match(readFileSync(join(cwd, 'out.svg'), 'utf8'), /^<svg[^>]+width="800"/);
  });

  it('warns about characters the built-in font lacks, and takes fonts', async () => {
    const cwd = tempDir();
    const warn = await cli(['render', '--title', 'Hello 日本'], { cwd });
    assert.equal(warn.code, 0);
    assert.match(warn.err, /cannot draw 日 本/);
    copyFileSync(FONT, join(cwd, 'Mine-Bold.woff'));
    const font = await cli(
      ['render', '--title', 'Hello 日本', '--font', 'Mine-Bold.woff', '--font', 'Mine-Bold.woff'],
      { cwd },
    );
    assert.equal(font.code, 0, font.err);
    assert.equal(font.err, '');
  });

  it('reports a bad image as an error (exit 1)', async () => {
    const cwd = tempDir();
    writeFileSync(join(cwd, 'bad.png'), 'nope');
    const r = await cli(['render', '--title', 'x', '--logo', 'bad.png'], { cwd });
    assert.equal(r.code, 1);
    assert.match(r.err, /^socialcard: The logo must be/);
  });
});

describe('cli build', () => {
  it('builds a site and prints what it did', async () => {
    const cwd = siteDir();
    const r = await cli(['build', 'dist', '--base-url', 'https://example.com', '--template', 'docs'], { cwd });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /updated {6}blog\/index.html → og\/blog.png/);
    assert.match(r.out, /skipped {6}skip.html \(already has og:image\)/);
    assert.match(r.out, /2 updated, 1 skipped, 0 failed\./);
    assert.ok(existsSync(join(cwd, 'dist', 'og', 'index.png')));
  });

  it('supports --dry-run, --json, --exclude and an empty folder', async () => {
    const cwd = siteDir();
    const dry = await cli(['build', 'dist', '--base-url', 'https://example.com', '--dry-run', '--exclude', 'blog/**'], {
      cwd,
    });
    assert.match(dry.out, /would update index.html → og\/index.png/);
    assert.match(dry.out, /skipped {6}blog\/index.html \(excluded\)/);
    assert.match(dry.out, /1 would be updated, 2 skipped/);
    assert.equal(existsSync(join(cwd, 'dist', 'og')), false);

    const json = await cli(['build', 'dist', '--base-url', 'https://example.com', '--json', '--dry-run'], { cwd });
    const result = JSON.parse(json.out);
    assert.equal(result.updated, 2);

    mkdirSync(join(cwd, 'empty'));
    const empty = await cli(['build', 'empty', '--base-url', 'https://example.com'], { cwd });
    assert.equal(empty.out, 'No HTML files found in empty.');
  });

  it('prints warnings and exits 1 when a page fails', async () => {
    const cwd = siteDir();
    writeFileSync(join(cwd, 'dist', 'index.html'), '<head><title>日本 Home</title></head>');
    mkdirSync(join(cwd, 'dist', 'og', 'blog.png'), { recursive: true });
    const r = await cli(['build', 'dist', '--base-url', 'https://example.com'], { cwd });
    assert.equal(r.code, 1);
    assert.match(r.out, /failed {7}blog\/index.html/);
    assert.match(r.out, /⚠ the built-in font cannot draw 日 本/);
  });

  it('reads socialcard.config.json, with flags taking precedence', async () => {
    const cwd = siteDir();
    copyFileSync(LOGO, join(cwd, 'logo.png'));
    copyFileSync(FONT, join(cwd, 'font.woff'));
    writeFileSync(
      join(cwd, 'socialcard.config.json'),
      JSON.stringify({
        $schema: 'x',
        baseUrl: 'https://config.example.com',
        out: 'cards',
        template: 'product',
        theme: 'dark',
        colors: { accent: '#0ea5e9' },
        siteName: 'Configured',
        logo: 'logo.png',
        fonts: ['font.woff'],
        emoji: 'none',
        width: 1000,
        height: 525,
        exclude: ['skip.html'],
        force: false,
      }),
    );
    const r = await cli(['build', 'dist', '--json', '--muted', '#999999'], { cwd });
    assert.equal(r.code, 0, r.err);
    const result = JSON.parse(r.out);
    assert.equal(
      result.pages.find((p) => p.file === 'index.html').imageUrl,
      'https://config.example.com/cards/index.png',
    );
    assert.equal(result.pages.find((p) => p.file === 'skip.html').reason, 'excluded');
    assert.equal(imageInfo(readFileSync(join(cwd, 'dist', 'cards', 'index.png'))).width, 1000);

    const flag = await cli(
      ['build', 'dist', '--base-url', 'https://flag.example.com', '--force', '--json', '--out', 'og'],
      { cwd },
    );
    assert.equal(
      JSON.parse(flag.out).pages.find((p) => p.file === 'index.html').imageUrl,
      'https://flag.example.com/og/index.png',
    );
  });

  it('rejects broken config files', async () => {
    const cwd = siteDir();
    const write = (text) => writeFileSync(join(cwd, 'socialcard.config.json'), text);
    write('{ nope');
    assert.match((await cli(['build', 'dist'], { cwd })).err, /is not valid JSON/);
    write('[]');
    assert.match((await cli(['build', 'dist'], { cwd })).err, /must contain a JSON object/);
    write('{"baseURL": "https://x.com"}');
    assert.match((await cli(['build', 'dist'], { cwd })).err, /Unknown setting "baseURL"/);
    const other = join(cwd, 'other.json');
    writeFileSync(other, '{"baseUrl": "ftp://x"}');
    const r = await cli(['build', 'dist', '--config', 'other.json'], { cwd });
    assert.equal(r.code, 1);
    assert.match(r.err, /--base-url must start with https/);
  });
});

describe('cli check', () => {
  const GOOD =
    '<head><title>T</title><meta property="og:title" content="Title"><meta property="og:description" content="Desc"><meta property="og:image" content="https://e.com/og.png"><meta name="twitter:card" content="summary_large_image"><meta property="og:url" content="https://e.com/"><meta property="og:site_name" content="E"><meta property="og:image:alt" content="x"></head>';

  it('prints the previews and problems, and exits by severity', async () => {
    const fetch = fakeFetch({ 'https://e.com/': GOOD, 'https://e.com/og.png': png(1200, 630, 2048) });
    const ok = await cli(['check', 'https://e.com/'], { fetch });
    assert.equal(ok.code, 0, ok.err);
    assert.match(
      ok.out,
      /^https:\/\/e.com\/\n\nX\n {2}Title {8}Title\n {2}Description {2}Desc\n {2}Image {8}large \(1200×630, PNG, 2 KB\)/,
    );
    assert.match(ok.out, /Slack {2}· {2}E/);
    assert.match(ok.out, /✔ No problems found\./);

    const bad = fakeFetch({ 'https://e.com/': '<title>Only</title>' });
    const r = await cli(['check', 'https://e.com/'], { fetch: bad });
    assert.equal(r.code, 1);
    assert.match(r.out, /Image {8}\(none\)/);
    assert.match(r.out, /✖ og:image is missing/);
    assert.match(r.out, /1 error, 3 warnings, 2 suggestions\./);
  });

  it('fails on warnings with --strict, prints JSON, and checks several pages', async () => {
    const fetch = fakeFetch({
      'https://e.com/': GOOD.replace('<meta property="og:description" content="Desc">', ''),
      'https://e.com/og.png': png(1200, 630, 3 * 1024 * 1024),
      'https://e.com/b': GOOD,
    });
    assert.equal((await cli(['check', 'https://e.com/'], { fetch })).code, 0);
    assert.equal((await cli(['check', 'https://e.com/', '--strict'], { fetch })).code, 1);
    const json = JSON.parse((await cli(['check', 'https://e.com/', '--json'], { fetch })).out);
    assert.equal(json.warnings, 1);
    const many = await cli(['check', 'https://e.com/', 'https://e.com/b', '--json'], { fetch });
    assert.equal(JSON.parse(many.out).length, 2);
    const text = await cli(['check', 'https://e.com/', 'https://e.com/b', '--user-agent', 'Test/1'], { fetch });
    assert.match(text.out, /─{60}/);
    assert.match(text.out, /3.0 MB/);
    assert.equal(fetch.calls.at(-1).init.headers['user-agent'], 'Test/1');
  });

  it('shows where a local image was read from, and when an image does not load', async () => {
    const cwd = tempDir();
    mkdirSync(join(cwd, 'og'));
    writeFileSync(join(cwd, 'og', 'a.png'), png(1200, 630, 500));
    writeFileSync(join(cwd, 'a.html'), GOOD.replace('https://e.com/og.png', 'https://e.com/og/a.png'));
    const r = await cli(['check', join(cwd, 'a.html')], { fetch: fakeFetch({}) });
    assert.match(r.out, /https:\/\/e.com\/og\/a.png \(read from .*a.png\)/);
    assert.match(r.out, /500 B/);
    const broken = await cli(['check', 'https://e.com/'], { fetch: fakeFetch({ 'https://e.com/': GOOD }) });
    assert.match(broken.out, /Image {8}not shown \(does not load\)/);
  });

  it('exits with 1 when the page cannot be fetched', async () => {
    const r = await cli(['check', 'https://e.com/'], { fetch: fakeFetch({}) });
    assert.equal(r.code, 1);
    assert.match(r.err, /answered 404 Not Found/);
  });

  it('formats long text and unknown sizes', () => {
    const text = formatCheck({
      url: 'u',
      tags: {},
      previews: [{ platform: 'Facebook', title: 'x'.repeat(200), imageStyle: 'large', image: 'i' }],
      images: [{ url: 'i', loaded: true }],
      problems: [{ severity: 'info', message: 'm' }],
      errors: 0,
      warnings: 0,
    });
    assert.match(text, /x{89}…/);
    assert.match(text, /Image {8}large \(\)/);
    assert.match(text, /0 errors, 0 warnings, 1 suggestion\./);
  });
});
