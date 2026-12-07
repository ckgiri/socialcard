// Renders the template gallery for the demo page in docs/examples/. Run with `npm run docs`,
// which then lets socialcard add the page's own share image and meta tags.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { renderCard } from '../dist/index.js';

const out = new URL('../docs/examples/', import.meta.url);
mkdirSync(out, { recursive: true });
const logo = new Resvg(readFileSync(new URL('../assets/logo.svg', import.meta.url), 'utf8'), {
  fitTo: { mode: 'width', value: 192 },
})
  .render()
  .asPng();

const cards = {
  blog: {
    title: 'How we cut our build times in half with incremental caching',
    description: 'The three changes that took our CI from 14 minutes to 6, and the one that did not work.',
    siteName: 'Acme Engineering',
    url: 'acme.dev/blog/faster-builds',
    label: 'March 3, 2026',
    logo,
  },
  docs: {
    title: 'Configuration reference',
    description: 'Every setting in socialcard.config.json, with defaults and examples.',
    siteName: 'socialcard',
    label: 'Guides',
    url: 'example.com/docs/config',
    logo,
  },
  product: {
    title: 'Share images for every page',
    description: 'Open Graph images and meta tags for any static site, in one command.',
    siteName: 'socialcard',
    url: 'npx socialcard build dist',
    logo,
    colors: { accent: '#0ea5e9' },
  },
  minimal: { title: 'Notes on writing plain, useful documentation', siteName: 'jane.example' },
  github: {
    title: 'ckgiri/socialcard',
    description:
      'Social share images and meta tags for any site, plus a checker that shows how a link will look when shared.',
    label: 'TypeScript',
    url: 'github.com/ckgiri/socialcard',
    logo,
  },
};

for (const [template, options] of Object.entries(cards)) {
  for (const theme of ['light', 'dark']) {
    const png = await renderCard({ ...options, template, theme, width: 1200, height: 630 });
    writeFileSync(new URL(`${template}-${theme}.png`, out), png);
    console.log(`docs/examples/${template}-${theme}.png`);
  }
}
