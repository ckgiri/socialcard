import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { unsupportedCharacters, type FontInput } from './fonts.js';
import { metaValue, parseHead, rewriteHead, type MetaTag, type NewTag } from './html.js';
import { CardError, renderCard, type CardOptions, type ImageSource } from './render.js';

export interface BuildOptions {
  /** The folder with the built site, e.g. `dist`. */
  dir: string;
  /** The public URL of the site, e.g. `https://example.com`. og:image URLs must be absolute. */
  baseUrl: string;
  /** Where to write images, relative to `dir`. Default `og`. */
  out?: string;
  template?: CardOptions['template'];
  theme?: CardOptions['theme'];
  colors?: CardOptions['colors'];
  /** Shown on every card. Defaults to each page's og:site_name, then the host name of `baseUrl`. */
  siteName?: string;
  logo?: ImageSource;
  fonts?: FontInput[];
  emoji?: CardOptions['emoji'];
  width?: number;
  height?: number;
  /** Replace og:image on pages that already have one. */
  force?: boolean;
  /** Report what would change without writing anything. */
  dryRun?: boolean;
  /** Glob patterns of pages to leave alone, relative to `dir`, e.g. `drafts/**` or `404.html`. */
  exclude?: string[];
  /** How many pages to render at once. Default: up to 4, depending on the CPU. */
  concurrency?: number;
  /** Called after each page, in file order. */
  onPage?: (page: PageResult) => void;
}

export interface PageResult {
  /** The HTML file, relative to `dir`, with `/` separators. */
  file: string;
  status: 'updated' | 'skipped' | 'failed';
  /** Why a page was skipped or failed. */
  reason?: string;
  /** The image file, relative to `dir`. */
  image?: string;
  imageUrl?: string;
  /** The meta tags that were added. */
  added?: string[];
  /** Things to know, such as characters the built-in font cannot draw. */
  warnings?: string[];
}

export interface BuildResult {
  pages: PageResult[];
  updated: number;
  skipped: number;
  failed: number;
}

const SKIP_DIRS = new Set(['node_modules']);

const IMAGE_KEYS = [
  'og:image',
  'og:image:url',
  'og:image:secure_url',
  'og:image:width',
  'og:image:height',
  'og:image:type',
  'og:image:alt',
  'twitter:image',
  'twitter:image:src',
  'twitter:image:alt',
];

/** Turns a glob (`*`, `**`, `?`) into a regular expression for `/`-separated paths. */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  const g = glob.replace(/^\.?\//, '');
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!;
    if (c === '*' && g[i + 1] === '*') {
      i++;
      if (g[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else {
        re += '.*';
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

async function findHtml(root: string, skip: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string) => {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name) || full === skip) continue;
        await walk(full);
      } else if (entry.isFile() && /\.html?$/i.test(entry.name)) {
        found.push(full);
      }
    }
  };
  await walk(root);
  return found;
}

/** The image path for a page: `index.html` → `index.png`, `blog/index.html` → `blog.png`, `about.html` → `about.png`. */
export function imageNameFor(file: string): string {
  const noExt = file.replace(/\.html?$/i, '');
  if (noExt === 'index') return 'index';
  return noExt.replace(/\/index$/, '');
}

/** The path a page is served at: `blog/index.html` → `/blog/`, `about.html` → `/about.html`. */
export function pagePath(file: string): string {
  if (/(^|\/)index\.html?$/i.test(file)) return '/' + file.replace(/index\.html?$/i, '');
  return '/' + file;
}

/** Removes a trailing ` | Site name` (or ` - `, ` – `, ` — `, ` · `, ` :: `) from a title. */
export function stripSiteName(title: string, siteName: string | undefined): string {
  if (!siteName) return title;
  const esc = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = title
    .replace(new RegExp(`\\s+(?:[|\\-–—·•:]|::)\\s+${esc}$`, 'i'), '')
    .replace(new RegExp(`^${esc}\\s+(?:[|\\-–—·•:]|::)\\s+`, 'i'), '');
  return stripped.trim() || title;
}

function checkBaseUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new CardError(`--base-url must be an absolute URL such as https://example.com (got "${baseUrl}").`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new CardError('--base-url must start with https://');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  url.search = '';
  url.hash = '';
  return url;
}

/**
 * Adds a social card and meta tags to every HTML page in a built site.
 * Pages that already have og:image are skipped unless `force` is set.
 */
export async function buildSite(options: BuildOptions): Promise<BuildResult> {
  const root = resolve(options.dir);
  const base = checkBaseUrl(options.baseUrl);
  const outDir = resolve(root, options.out ?? 'og');
  const outRel = relative(root, outDir);
  if (outRel.startsWith('..') || isAbsolute(outRel)) {
    throw new CardError(`The output folder must be inside ${options.dir}, so the images are published with the site.`);
  }
  const exclude = (options.exclude ?? []).map(globToRegExp);
  let files: string[];
  try {
    files = await findHtml(root, outDir);
  } catch (error) {
    throw new CardError(`Cannot read ${options.dir}: ${(error as Error).message}`);
  }
  const logo =
    typeof options.logo === 'string' && !/^(https?:|data:)/i.test(options.logo)
      ? await readLogo(options.logo)
      : options.logo;
  const width = options.width ?? 1200;
  const height = options.height ?? 630;
  // Image names are decided up front, in file order, so they do not depend on which page renders first.
  const used = new Set<string>();
  const jobs = files.map((full) => {
    const file = relative(root, full).split(sep).join('/');
    let name = imageNameFor(file);
    if (used.has(name)) name += '-page';
    used.add(name);
    return { full, file, name };
  });

  // Render a few pages at once (resvg draws on worker threads), but report them in file order.
  const pages: PageResult[] = new Array<PageResult>(jobs.length);
  let next = 0;
  let reported = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      const job = jobs[i]!;
      pages[i] = await buildPage(job.file, job.full, job.name);
      // Not `onPage?.(pages[reported++])`: optional calls skip evaluating their arguments.
      for (; reported < jobs.length && pages[reported]; reported++) options.onPage?.(pages[reported]!);
    }
  };
  const concurrency = Math.max(1, Math.min(options.concurrency ?? Math.min(4, availableParallelism()), jobs.length));
  await Promise.all(Array.from({ length: concurrency }, worker));

  async function buildPage(file: string, full: string, name: string): Promise<PageResult> {
    if (exclude.some((re) => re.test(file))) return { file, status: 'skipped', reason: 'excluded' };
    const bytes = await readFile(full);
    const html = bytes.toString('utf8');
    if (!Buffer.from(html, 'utf8').equals(bytes)) return { file, status: 'skipped', reason: 'not UTF-8' };
    const head = parseHead(html);
    if (head.redirect) return { file, status: 'skipped', reason: 'redirect page' };
    const existing = head.meta.has('og:image') || head.meta.has('og:image:url') || head.meta.has('og:image:secure_url');
    if (existing && !options.force) return { file, status: 'skipped', reason: 'already has og:image' };

    const pageTitle = metaValue(head, 'og:title', 'twitter:title') ?? head.title;
    if (!pageTitle) return { file, status: 'skipped', reason: 'no title' };
    const siteName = options.siteName ?? metaValue(head, 'og:site_name', 'application-name') ?? base.hostname;
    const description = metaValue(head, 'og:description', 'description', 'twitter:description');
    // og:site_name carries the site name, so og:title and the card get the title without a ' | Site' suffix.
    const title = stripSiteName(pageTitle, siteName);

    const image = (outRel ? outRel.split(sep).join('/') + '/' : '') + name + '.png';
    const imageUrl = new URL(encodeURI(image), base).href;
    const shown = new URL(encodeURI(pagePath(file).slice(1)), base);
    const url = (shown.host + shown.pathname).replace(/\/$/, '').replace(/\/index\.html?$/i, '');

    const add: NewTag[] = [];
    if (!head.meta.has('og:title')) add.push({ key: 'og:title', content: title });
    if (!head.meta.has('og:description') && description) add.push({ key: 'og:description', content: description });
    const namedSite = options.siteName ?? metaValue(head, 'application-name');
    if (!head.meta.has('og:site_name') && namedSite) add.push({ key: 'og:site_name', content: namedSite });
    add.push(
      { key: 'og:image', content: imageUrl },
      { key: 'og:image:type', content: 'image/png' },
      { key: 'og:image:width', content: String(width) },
      { key: 'og:image:height', content: String(height) },
      { key: 'og:image:alt', content: title },
    );
    if (!head.meta.has('twitter:card')) add.push({ key: 'twitter:card', content: 'summary_large_image' });
    // With --force, replace every image tag. Without it there is no og:image, so any og:image:* tags are leftovers.
    const remove: MetaTag[] = head.tags.filter((t) =>
      options.force ? IMAGE_KEYS.includes(t.key) : t.key.startsWith('og:image:'),
    );
    const result: PageResult = { file, status: 'updated', image, imageUrl, added: add.map((t) => t.key) };
    if (!options.fonts?.length) {
      const missing = unsupportedCharacters([pageTitle, description, siteName].join(' '));
      if (missing.length) {
        result.warnings = [
          `the built-in font cannot draw ${missing.slice(0, 8).join(' ')}; they were left out (use --font)`,
        ];
      }
    }
    if (options.dryRun) return result;

    try {
      const png = await renderCard({
        title,
        description,
        siteName,
        url,
        logo,
        template: options.template,
        theme: options.theme,
        colors: options.colors,
        fonts: options.fonts,
        emoji: options.emoji,
        width,
        height,
      });
      const target = join(root, ...image.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, png);
      await writeFile(full, rewriteHead(html, head, add, remove));
    } catch (error) {
      if (error instanceof CardError) throw error;
      return { file, status: 'failed', reason: (error as Error).message };
    }
    return result;
  }

  return {
    pages,
    updated: pages.filter((p) => p.status === 'updated').length,
    skipped: pages.filter((p) => p.status === 'skipped').length,
    failed: pages.filter((p) => p.status === 'failed').length,
  };
}

async function readLogo(path: string): Promise<Uint8Array> {
  try {
    return await readFile(path);
  } catch (error) {
    throw new CardError(`Cannot read logo "${path}": ${(error as Error).message}`);
  }
}
