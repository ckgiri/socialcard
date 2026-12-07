import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { CardError, h, imageInfo, renderCard, TEMPLATES } from '../dist/index.js';
import { fakeFetch, tempDir } from './helpers.js';

const LOGO = readFileSync(new URL('./fixtures/logo.png', import.meta.url));
const INTER = readFileSync(new URL('../fonts/inter-latin-400-normal.woff', import.meta.url));
const dir = tempDir();

describe('renderCard', () => {
  for (const name of Object.keys(TEMPLATES)) {
    for (const theme of ['light', 'dark']) {
      it(`renders the ${name} template (${theme})`, async () => {
        const png = await renderCard({
          title: 'ckgiri/socialcard: social cards for every page',
          description: 'Open Graph images and meta tags for any site, in one command.',
          siteName: 'socialcard',
          url: 'https://example.com/docs/',
          label: 'Guides',
          logo: LOGO,
          template: name,
          theme,
        });
        assert.ok(Buffer.isBuffer(png));
        assert.deepEqual(imageInfo(png), { format: 'png', width: 1200, height: 630 });
      });
    }
  }

  it('renders templates with an image, and with only a title', async () => {
    for (const template of Object.keys(TEMPLATES)) {
      const withImage = await renderCard({ title: 'Picture', template, image: LOGO, label: 'Tag' });
      assert.equal(imageInfo(withImage).format, 'png', template);
      const bare = await renderCard({ title: 'Just a title', template });
      assert.equal(imageInfo(bare).format, 'png', template);
    }
  });

  it('returns SVG text and respects width and height', async () => {
    const svg = await renderCard({ title: 'Hello', format: 'svg', width: 800, height: 400 });
    assert.equal(typeof svg, 'string');
    assert.match(svg, /^<svg[^>]+width="800"[^>]+height="400"/);
    const png = await renderCard({ title: 'Hello', width: 600, height: 315 });
    assert.deepEqual(imageInfo(png), { format: 'png', width: 600, height: 315 });
  });

  it('copes with very long titles, emoji, CJK, RTL and control characters', async () => {
    const svg = await renderCard({
      title: 'A '.repeat(400) + '🚀👨‍👩‍👧 日本語 العربية Привет Ελληνικά Tiếng Việt\u0000\t',
      description: 'word '.repeat(300),
      siteName: '🎉',
      format: 'svg',
    });
    assert.match(svg, /^<svg/);
    const png = await renderCard({ title: 'Ünïcödé — “quotes” © ™ ½ €', template: 'minimal' });
    assert.equal(imageInfo(png).width, 1200);
  });

  it('accepts logos and images as bytes, data URIs and file paths', async () => {
    const file = join(dir, 'logo.png');
    writeFileSync(file, LOGO);
    const data = `data:image/png;base64,${LOGO.toString('base64')}`;
    for (const logo of [LOGO, new Uint8Array(LOGO), data, file]) {
      const svg = await renderCard({ title: 'Logo', logo, format: 'svg' });
      assert.match(svg, /<image|<pattern/, String(typeof logo));
    }
  });

  it('accepts a custom template made with h()', async () => {
    let seen;
    const template = (d) => {
      seen = d;
      return h(
        'div',
        { display: 'flex', width: d.width, height: d.height, background: d.colors.accent, color: '#fff', fontSize: 64 },
        d.title,
      );
    };
    const png = await renderCard({ title: 'Custom', template, colors: { accent: '#ff0000', muted: '' } });
    assert.equal(imageInfo(png).width, 1200);
    assert.equal(seen.colors.accent, '#ff0000');
    assert.equal(seen.colors.muted, '#64748b', 'empty colors keep the theme value');
    assert.equal(seen.scale, 1);
    assert.equal(seen.fontFamily, 'Inter');
  });

  it('uses the first custom font as the main font and keeps text Inter lacks', async () => {
    let seen;
    const template = (d) => ((seen = d), TEMPLATES.minimal(d));
    await renderCard({ title: 'Hello 日本', fonts: [{ name: 'Mine', data: INTER, weight: 400 }], template });
    assert.equal(seen.fontFamily, 'Mine');
    assert.equal(seen.title, 'Hello 日本');
    await renderCard({ title: 'Hello 日本', template });
    assert.equal(seen.title, 'Hello', 'without a font for it, CJK is left out instead of drawn as boxes');
  });

  it('draws Twemoji when asked, and survives CDN failures', async () => {
    const fetch = fakeFetch({
      'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/1f680.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="18" fill="red"/></svg>',
      'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/1f389.svg': new Error('offline'),
    });
    const svg = await renderCard({ title: 'Launch 🚀 🎉 👍', emoji: 'twemoji', fetch, format: 'svg' });
    assert.match(svg, /<image|<pattern/);
    assert.deepEqual(
      fetch.calls.map((c) => c.url.split('/').pop()),
      ['1f680.svg', '1f389.svg', '1f44d.svg'],
    );
  });

  it('rejects bad options with a CardError', async () => {
    const bad = [
      [{}, /title is required/],
      [{ title: '   ' }, /title is required/],
      [{ title: '🚀' }, /title is required/],
      [{ title: 'x', template: 'fancy' }, /Unknown template "fancy"/],
      [{ title: 'x', theme: 'blue' }, /Unknown theme/],
      [{ title: 'x', width: 50 }, /width must be/],
      [{ title: 'x', height: 1.5 }, /height must be/],
      [{ title: 'x', format: 'jpg' }, /Unknown format/],
      [{ title: 'x', logo: join(dir, 'missing.png') }, /Cannot read logo/],
      [{ title: 'x', image: Buffer.from('not an image') }, /image must be a PNG/],
    ];
    for (const [options, message] of bad) {
      await assert.rejects(renderCard(options), (error) => error instanceof CardError && message.test(error.message));
    }
  });
});
