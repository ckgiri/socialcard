import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { metaValue, parseHead, type PageHead } from './html.js';
import { imageInfo, type ImageFormat } from './image-info.js';

const MB = 1024 * 1024;

/**
 * Documented platform limits. Sources:
 * - X: https://developer.x.com/en/docs/x-for-websites/cards/overview/summary-card-with-large-image and .../markup
 * - Facebook: https://developers.facebook.com/docs/sharing/webmasters/images/
 * - LinkedIn: https://www.linkedin.com/help/linkedin/answer/a521928
 * Slack and Discord publish no limits for link previews.
 */
export const LIMITS = {
  x: {
    titleMax: 70,
    descriptionMax: 200,
    minWidth: 300,
    minHeight: 157,
    maxWidth: 4096,
    maxHeight: 4096,
    maxBytes: 5 * MB,
    ratio: 2,
    formats: ['jpeg', 'png', 'webp', 'gif'] as ImageFormat[],
  },
  facebook: { minWidth: 200, minHeight: 200, smallWidth: 600, smallHeight: 315, maxBytes: 8 * MB, ratio: 1.91 },
  linkedin: { minWidth: 1200, minHeight: 627, maxBytes: 5 * MB, ratio: 1.91, thumbnailBelow: 401 },
  /** Not documented by the platforms: a rough length after which titles and descriptions are often cut. */
  approximate: { title: 60, description: 160 },
} as const;

export type Severity = 'error' | 'warning' | 'info';

export interface Problem {
  severity: Severity;
  message: string;
}

export type Platform = 'X' | 'Facebook' | 'LinkedIn' | 'Slack' | 'Discord';

export interface Preview {
  platform: Platform;
  siteName?: string;
  title?: string;
  description?: string;
  image?: string;
  /** How the image is shown: `large`, `small` (a thumbnail) or `none`. */
  imageStyle: 'large' | 'small' | 'none';
}

export interface ImageCheck {
  url: string;
  loaded: boolean;
  status?: number;
  contentType?: string;
  bytes?: number;
  format?: ImageFormat;
  width?: number;
  height?: number;
  error?: string;
  /** When checking a local file: the image file found in the site folder instead of downloading it. */
  localFile?: string;
}

export interface CheckResult {
  /** The page that was checked (after redirects). */
  url: string;
  tags: Record<string, string>;
  previews: Preview[];
  images: ImageCheck[];
  problems: Problem[];
  errors: number;
  warnings: number;
}

export interface CheckOptions {
  fetch?: typeof fetch;
  /** Milliseconds per request. Default 15000. */
  timeout?: number;
  userAgent?: string;
  /** For a local file: the URL it will be published at, to resolve relative links. */
  baseUrl?: string;
}

const UA = 'socialcard (+https://github.com/ckgiri/socialcard)';
const READ_LIMIT = 9 * MB;

function isUrl(target: string): boolean {
  return /^https?:\/\//i.test(target);
}

/** Checks how a page will look when shared. `target` is a URL or a path to an HTML file. */
export async function checkPage(target: string, options: CheckOptions = {}): Promise<CheckResult> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const timeout = options.timeout ?? 15000;
  const headers = { 'user-agent': options.userAgent ?? UA, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
  if (!isUrl(target)) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) throw new Error(`Only http and https URLs can be checked: ${target}`);
    const looksLikeHost = /^[\w-]+(\.[\w-]+)+(\/|$)/.test(target) && !/\.html?$/i.test(target);
    let html: string;
    try {
      html = await readFile(target, 'utf8');
    } catch (error) {
      if (looksLikeHost) return checkPage('https://' + target, options);
      throw new Error(`Cannot read ${target}: ${(error as Error).message}`, { cause: error });
    }
    const local = pathToFileURL(resolve(target)).href;
    return checkHtml(html, options.baseUrl ?? local, { ...options, localDir: dirname(resolve(target)) });
  }
  let res: Response;
  try {
    res = await doFetch(target, { headers, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  } catch (error) {
    throw new Error(`Cannot fetch ${target}: ${describeError(error)}`, { cause: error });
  }
  if (!res.ok) throw new Error(`${target} answered ${res.status} ${res.statusText}`.trim());
  const html = await res.text();
  return checkHtml(html, res.url || target, options);
}

function describeError(error: unknown): string {
  const e = error as Error & { cause?: { code?: string; message?: string } };
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'timed out';
  return e.cause?.code ?? e.cause?.message ?? e.message;
}

function resolveUrl(value: string, base: string): string | undefined {
  try {
    return new URL(value, base).href;
  } catch {
    return undefined;
  }
}

/** Checks the meta tags of an HTML page. `pageUrl` is used to resolve relative links. */
export async function checkHtml(
  html: string,
  pageUrl: string,
  options: CheckOptions & { localDir?: string } = {},
): Promise<CheckResult> {
  const head = parseHead(html);
  const problems: Problem[] = [];
  const add = (severity: Severity, message: string) => problems.push({ severity, message });
  const tags: Record<string, string> = {};
  for (const [key, tag] of head.meta)
    if (/^(og|twitter):|^description$|^theme-color$/.test(key)) tags[key] = tag.content;
  if (head.title) tags.title = head.title;

  const v = (...keys: string[]) => metaValue(head, ...keys);
  const host = /^https?:/i.test(pageUrl) ? new URL(pageUrl).hostname : undefined;
  const ogTitle = v('og:title');
  const ogDesc = v('og:description');
  const desc = v('description');
  const ogImageRaw = v('og:image', 'og:image:url', 'og:image:secure_url');
  const twImageRaw = v('twitter:image', 'twitter:image:src');
  const card = v('twitter:card');

  // Texts.
  const title = ogTitle ?? v('twitter:title') ?? head.title;
  if (!ogTitle && head.title)
    add('warning', 'og:title is missing. Most platforms fall back to <title>, but set og:title to be sure.');
  if (!title) add('error', 'The page has no title: no og:title, twitter:title or <title>.');
  if (!ogDesc && !v('twitter:description')) {
    if (desc) add('warning', 'og:description is missing. Some platforms use the meta description instead.');
    else add('warning', 'The page has no description: no og:description or meta description.');
  }
  const xTitle = v('twitter:title') ?? ogTitle;
  if (xTitle && [...xTitle].length > LIMITS.x.titleMax) {
    add('warning', `The title is ${[...xTitle].length} characters; X allows ${LIMITS.x.titleMax} and will cut it.`);
  } else if (title && [...title].length > LIMITS.approximate.title) {
    add(
      'info',
      `The title is ${[...title].length} characters; titles over about ${LIMITS.approximate.title} are often cut (approximate).`,
    );
  }
  const xDesc = v('twitter:description') ?? ogDesc;
  if (xDesc && [...xDesc].length > LIMITS.x.descriptionMax) {
    add(
      'warning',
      `The description is ${[...xDesc].length} characters; X allows ${LIMITS.x.descriptionMax} and will cut it.`,
    );
  } else if ((ogDesc ?? desc) && [...(ogDesc ?? desc)!].length > LIMITS.approximate.description) {
    add(
      'info',
      `The description is ${[...(ogDesc ?? desc)!].length} characters; descriptions over about ${LIMITS.approximate.description} are often cut (approximate).`,
    );
  }

  // Images.
  const images: ImageCheck[] = [];
  const checkImage = async (raw: string, tag: string): Promise<string | undefined> => {
    if (!/^https?:\/\//i.test(raw)) {
      if (raw.startsWith('//')) add('warning', `${tag} starts with "//". Use a full https:// URL.`);
      else
        add(
          'error',
          `${tag} is not an absolute URL ("${raw}"). Platforms need a full URL such as https://example.com/og.png.`,
        );
    } else if (/^http:/i.test(raw)) {
      add('warning', `${tag} uses http://. Use https:// so every platform can load it.`);
    }
    const url = resolveUrl(raw, pageUrl);
    if (!url) {
      add('error', `${tag} is not a valid URL ("${raw}").`);
      return undefined;
    }
    const done = images.find((i) => i.url === url);
    if (done) return url;
    const local = options.localDir ? await findLocal(url, options.localDir) : undefined;
    const result = local
      ? { ...(await loadImage(local, options)), url, localFile: local }
      : await loadImage(url, options);
    images.push(result);
    reportImage(result, tag, add);
    return url;
  };

  let ogImage: string | undefined;
  let twImage: string | undefined;
  if (ogImageRaw) ogImage = await checkImage(ogImageRaw, 'og:image');
  if (twImageRaw) twImage = await checkImage(twImageRaw, 'twitter:image');
  if (!ogImageRaw && !twImageRaw) add('error', 'og:image is missing, so links show without an image.');
  else if (!ogImageRaw) add('warning', 'og:image is missing; only X uses twitter:image.');

  const main = images.find((i) => i.url === ogImage);
  const declaredW = Number(v('og:image:width'));
  const declaredH = Number(v('og:image:height'));
  if (main?.width && main.height && declaredW && declaredH && (declaredW !== main.width || declaredH !== main.height)) {
    add(
      'warning',
      `og:image:width/height say ${declaredW}×${declaredH}, but the image is ${main.width}×${main.height}.`,
    );
  }

  // Twitter card.
  if (!card) {
    add(
      'warning',
      'twitter:card is missing. X lists it as required; add <meta name="twitter:card" content="summary_large_image">.',
    );
  } else if (!['summary', 'summary_large_image', 'app', 'player'].includes(card)) {
    add('warning', `twitter:card is "${card}", which X does not know. Use summary_large_image.`);
  } else if (card === 'summary' && main?.width && main.height && main.width / main.height > 1.5) {
    add(
      'info',
      'twitter:card is "summary", so X shows a small square thumbnail. Use summary_large_image for a wide image.',
    );
  }

  // Nice to have.
  if (!v('og:url')) add('info', 'og:url is missing. Facebook uses it to group shares of the same page.');
  if ((ogImage || twImage) && !v('og:image:alt', 'twitter:image:alt')) {
    add('info', 'og:image:alt is missing. It describes the image to people who use screen readers.');
  }
  if (!v('og:site_name')) add('info', 'og:site_name is missing. Slack and Discord show the host name instead.');

  const ogImg = ogImage ?? twImage;
  const xImg = twImage ?? ogImage;
  const large = card === 'summary_large_image';
  const show = (url: string | undefined, style: 'large' | 'small') => {
    const loaded = images.find((i) => i.url === url)?.loaded;
    return url && loaded ? style : 'none';
  };
  const siteName = v('og:site_name');
  const previews: Preview[] = [
    {
      platform: 'X',
      title: xTitle ?? head.title,
      description: xDesc,
      image: xImg,
      imageStyle: card ? show(xImg, card === 'summary' ? 'small' : 'large') : 'none',
    },
    {
      platform: 'Facebook',
      siteName: host?.toUpperCase(),
      title,
      description: ogDesc ?? desc,
      image: ogImg,
      imageStyle: show(ogImg, main?.width && main.width < LIMITS.facebook.smallWidth ? 'small' : 'large'),
    },
    {
      platform: 'LinkedIn',
      siteName: host,
      title,
      image: ogImg,
      imageStyle: show(ogImg, main?.width && main.width < LIMITS.linkedin.thumbnailBelow ? 'small' : 'large'),
    },
    {
      platform: 'Slack',
      siteName: siteName ?? host,
      title,
      description: ogDesc ?? v('twitter:description') ?? desc,
      image: ogImg,
      imageStyle: show(ogImg, 'large'),
    },
    {
      platform: 'Discord',
      siteName,
      title,
      description: ogDesc ?? v('twitter:description') ?? desc,
      image: ogImg,
      imageStyle: show(ogImg, large ? 'large' : 'small'),
    },
  ];

  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  problems.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    url: pageUrl,
    tags,
    previews,
    images,
    problems,
    errors: problems.filter((p) => p.severity === 'error').length,
    warnings: problems.filter((p) => p.severity === 'warning').length,
  };
}

function reportImage(img: ImageCheck, tag: string, add: (s: Severity, m: string) => void) {
  if (!img.loaded) {
    add('error', `${tag} does not load (${img.error ?? img.status}): ${img.url}`);
    return;
  }
  if (img.contentType && !/^image\//i.test(img.contentType) && !img.format) {
    add('error', `${tag} is served as ${img.contentType}, not as an image.`);
    return;
  }
  if (!img.format) {
    add('warning', `${tag} is not a PNG, JPEG, GIF or WebP image socialcard recognises.`);
    return;
  }
  if (img.format === 'svg') {
    add('error', `${tag} is an SVG. X does not support SVG and most platforms ignore it; use PNG or JPEG.`);
    return;
  }
  if (!LIMITS.x.formats.includes(img.format)) {
    add(
      'warning',
      `${tag} is ${img.format.toUpperCase()}. X supports only JPG, PNG, WebP and GIF; PNG or JPEG is safest.`,
    );
  }
  if (img.bytes !== undefined) {
    const size = (img.bytes / MB).toFixed(1);
    if (img.bytes > LIMITS.facebook.maxBytes)
      add('error', `${tag} is ${size} MB; Facebook allows 8 MB, X and LinkedIn 5 MB.`);
    else if (img.bytes > LIMITS.x.maxBytes) add('error', `${tag} is ${size} MB; X and LinkedIn allow 5 MB.`);
  }
  const { width: w, height: h } = img;
  if (!w || !h) return;
  if (w < LIMITS.facebook.minWidth || h < LIMITS.facebook.minHeight) {
    add('error', `${tag} is ${w}×${h}; Facebook needs at least 200×200.`);
  } else if (w < LIMITS.x.minWidth || h < LIMITS.x.minHeight) {
    add('error', `${tag} is ${w}×${h}; X's large image card needs at least 300×157.`);
  } else if (w < LIMITS.linkedin.minWidth || h < LIMITS.linkedin.minHeight) {
    const fb =
      w < LIMITS.facebook.smallWidth || h < LIMITS.facebook.smallHeight
        ? ' Facebook shows images under 600×315 small.'
        : '';
    add('warning', `${tag} is ${w}×${h}; LinkedIn asks for at least 1200×627, and 1200×630 is best everywhere.${fb}`);
  }
  if (w > LIMITS.x.maxWidth || h > LIMITS.x.maxHeight) add('error', `${tag} is ${w}×${h}; X allows at most 4096×4096.`);
  const ratio = w / h;
  if (ratio < 1.75 || ratio > 2.1) {
    add(
      'warning',
      `${tag} has an aspect ratio of ${ratio.toFixed(2)}:1. Facebook and LinkedIn use 1.91:1 and X 2:1, so it will be cropped.`,
    );
  }
}

/**
 * For a local HTML file, finds the file an image URL points to by trying the URL's path below each parent folder
 * of the page, so images can be checked before the site is deployed.
 */
async function findLocal(url: string, dir: string): Promise<string | undefined> {
  if (url.startsWith('file:')) return undefined;
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return undefined;
  }
  const parts = path.split('/').filter(Boolean);
  if (!parts.length || parts.includes('..')) return undefined;
  for (let current = dir, level = 0; level < 8; current = dirname(current), level++) {
    // Also try without leading segments, for sites served below a path such as /repo/.
    for (let skip = 0; skip < Math.min(parts.length, 3); skip++) {
      const candidate = join(current, ...parts.slice(skip));
      const info = await stat(candidate).catch(() => undefined);
      if (info?.isFile()) return pathToFileURL(candidate).href;
    }
    if (dirname(current) === current) break;
  }
  return undefined;
}

async function loadImage(url: string, options: CheckOptions & { localDir?: string }): Promise<ImageCheck> {
  if (url.startsWith('file:')) {
    try {
      const bytes = new Uint8Array(await readFile(new URL(url)));
      return { url, loaded: true, bytes: bytes.length, ...imageInfo(bytes) };
    } catch (error) {
      return { url, loaded: false, error: (error as NodeJS.ErrnoException).code ?? 'cannot read file' };
    }
  }
  const doFetch = options.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    res = await doFetch(url, {
      headers: { 'user-agent': options.userAgent ?? UA, accept: 'image/*,*/*;q=0.8' },
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeout ?? 15000),
    });
  } catch (error) {
    return { url, loaded: false, error: describeError(error) };
  }
  const contentType = res.headers.get('content-type') ?? undefined;
  if (!res.ok) {
    await res.body?.cancel();
    return { url, loaded: false, status: res.status, contentType };
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let complete = true;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes - value.length < 512 * 1024) chunks.push(value);
      if (bytes > READ_LIMIT) {
        complete = false;
        await reader.cancel();
        break;
      }
    }
  }
  const head = new Uint8Array(Math.min(bytes, 512 * 1024));
  let offset = 0;
  for (const c of chunks) {
    head.set(c.subarray(0, head.length - offset), offset);
    offset += Math.min(c.length, head.length - offset);
  }
  const length = Number(res.headers.get('content-length'));
  return {
    url,
    loaded: true,
    status: res.status,
    contentType,
    bytes: complete ? bytes : Math.max(bytes, length || 0),
    ...imageInfo(head),
  };
}

export type { PageHead };
