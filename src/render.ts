import { readFile } from 'node:fs/promises';
import { renderAsync } from '@resvg/resvg-js';
import satori from 'satori';
import { bundledFonts, cleanText, FONT_FAMILY, twemojiCode, TWEMOJI_URL, type FontInput } from './fonts.js';
import { imageInfo, mimeType } from './image-info.js';
import { TEMPLATES, THEMES, type CardElement, type Colors, type Template, type TemplateName } from './templates.js';

/** An image: a URL, a data URI, a file path, or the file's bytes. */
export type ImageSource = string | Uint8Array;

export interface CardOptions {
  title: string;
  description?: string;
  siteName?: string;
  /** Shown on the card (without `https://`). */
  url?: string;
  /** A short line such as a date, section or tag. */
  label?: string;
  logo?: ImageSource;
  image?: ImageSource;
  /** A built-in template name, or your own template function. Default `'blog'`. */
  template?: TemplateName | Template;
  /** Default `'light'`. */
  theme?: 'light' | 'dark';
  /** Overrides for the theme's colors. */
  colors?: Partial<Colors>;
  width?: number;
  height?: number;
  /**
   * Extra fonts (TTF, OTF or WOFF; not WOFF2). The first one becomes the main font, and the bundled
   * Inter stays as a fallback. Pass a font to draw scripts Inter lacks, such as CJK or Arabic.
   */
  fonts?: FontInput[];
  /**
   * `'none'` (default) removes emoji. `'twemoji'` draws them with Twemoji images downloaded from the
   * jsDelivr CDN, so it needs the network.
   */
  emoji?: 'none' | 'twemoji';
  /** `'png'` (default) returns a Buffer; `'svg'` returns a string. */
  format?: 'png' | 'svg';
  /** Used for the Twemoji download. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
}

/** Thrown for bad options. */
export class CardError extends Error {
  override name = 'CardError';
}

async function toDataUri(source: ImageSource | undefined, what: string): Promise<string | undefined> {
  if (source === undefined || source === '') return undefined;
  if (typeof source === 'string' && /^(https?:|data:)/i.test(source)) return source;
  let bytes: Uint8Array;
  try {
    bytes = typeof source === 'string' ? await readFile(source) : source;
  } catch (error) {
    throw new CardError(`Cannot read ${what} "${String(source)}": ${(error as Error).message}`);
  }
  const info = imageInfo(bytes);
  if (!info || !['png', 'jpeg', 'gif', 'webp', 'svg'].includes(info.format)) {
    throw new CardError(`The ${what} must be a PNG, JPEG, GIF, WebP or SVG image.`);
  }
  return `data:${mimeType(info.format)};base64,${Buffer.from(bytes).toString('base64')}`;
}

function size(value: number | undefined, fallback: number, what: string): number {
  const n = value ?? fallback;
  if (!Number.isInteger(n) || n < 100 || n > 4096)
    throw new CardError(`${what} must be a whole number from 100 to 4096.`);
  return n;
}

/**
 * Renders a social card. Returns a PNG Buffer, or an SVG string with `format: 'svg'`.
 *
 * ```js
 * const png = await renderCard({ title: 'Hello world', siteName: 'My blog', template: 'blog' });
 * ```
 */
export async function renderCard(options: CardOptions & { format?: 'png' }): Promise<Buffer>;
export async function renderCard(options: CardOptions & { format: 'svg' }): Promise<string>;
export async function renderCard(options: CardOptions): Promise<Buffer | string>;
export async function renderCard(options: CardOptions): Promise<Buffer | string> {
  const width = size(options.width, 1200, 'width');
  const height = size(options.height, 630, 'height');
  const template = typeof options.template === 'function' ? options.template : TEMPLATES[options.template ?? 'blog'];
  if (!template) {
    throw new CardError(
      `Unknown template "${String(options.template)}". Use one of: ${Object.keys(TEMPLATES).join(', ')}.`,
    );
  }
  const theme = options.theme ?? 'light';
  if (!(theme in THEMES)) throw new CardError(`Unknown theme "${String(theme)}". Use light or dark.`);
  const custom = options.fonts ?? [];
  const twemoji = options.emoji === 'twemoji';
  const clean = (text: string | undefined) =>
    text === undefined
      ? undefined
      : cleanText(text, { keepEmoji: twemoji, keepUnknown: custom.length > 0 }).text || undefined;

  const title = clean(String(options.title ?? '').slice(0, 300));
  if (!title) throw new CardError('A title is required.');
  const colors: Colors = { ...THEMES[theme] };
  for (const [key, value] of Object.entries(options.colors ?? {})) {
    if (value) colors[key as keyof Colors] = value;
  }

  const element = template({
    title,
    description: clean(options.description?.slice(0, 500)),
    siteName: clean(options.siteName?.slice(0, 100)),
    url: clean(
      options.url
        ?.replace(/^https?:\/\//i, '')
        .replace(/\/$/, '')
        .slice(0, 200),
    ),
    label: clean(options.label?.slice(0, 100)),
    logo: await toDataUri(options.logo, 'logo'),
    image: await toDataUri(options.image, 'image'),
    width,
    height,
    scale: Math.min(width / 1200, height / 630),
    theme,
    colors,
    fontFamily: custom[0]?.name ?? FONT_FAMILY,
  });

  const doFetch = options.fetch ?? globalThis.fetch;
  const svg = await satori(element as unknown as Parameters<typeof satori>[0], {
    width,
    height,
    fonts: [...custom, ...(await bundledFonts())] as Parameters<typeof satori>[1]['fonts'],
    loadAdditionalAsset: async (code: string, segment: string) => {
      if (code !== 'emoji' || !twemoji) return [];
      try {
        const res = await doFetch(`${TWEMOJI_URL}${twemojiCode(segment)}.svg`);
        if (!res.ok) return [];
        return `data:image/svg+xml;base64,${Buffer.from(await res.text()).toString('base64')}`;
      } catch {
        return [];
      }
    },
  });
  if (options.format === 'svg') return svg;
  if (options.format !== undefined && options.format !== 'png') {
    throw new CardError(`Unknown format "${String(options.format)}". Use png or svg.`);
  }
  // renderAsync draws on a libuv worker thread, so several cards can render at once.
  return (await renderAsync(flattenPatterns(svg), { font: { loadSystemFonts: false } })).asPng();
}

const PATTERN =
  /<pattern id="([^"]+)" x="0" y="0" width="1" height="1" patternUnits="objectBoundingBox">(<linearGradient id="([^"]+)"[^>]*>(?:<stop[^>]*\/>)*<\/linearGradient>)<rect x="0" y="0" width="[\d.]+" height="[\d.]+" fill="url\(#\3\)"\/><\/pattern>/g;

/**
 * satori draws a gradient background as a pattern holding one gradient-filled rectangle. resvg renders patterns
 * slowly, so when the pattern covers the element exactly once, use the gradient directly: its coordinates are
 * relative to the element's box either way, so the image is the same and renders several times faster.
 */
export function flattenPatterns(svg: string): string {
  const ids = new Map<string, string>();
  const out = svg.replace(PATTERN, (_m, pattern: string, gradient: string, gradientId: string) => {
    ids.set(pattern, gradientId);
    return gradient;
  });
  return ids.size
    ? out.replace(/url\(#([^)]+)\)/g, (m, id: string) => (ids.has(id) ? `url(#${ids.get(id)})` : m))
    : out;
}

export type { CardElement };
