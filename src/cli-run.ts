import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildSite, type BuildOptions } from './build.js';
import { checkPage, type CheckResult } from './check.js';
import { unsupportedCharacters, type FontInput } from './fonts.js';
import { CardError, renderCard, type CardOptions } from './render.js';
import { TEMPLATES, type Colors } from './templates.js';

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  fetch?: typeof fetch;
  /** Folder to look for socialcard.config.json in. Defaults to the current folder. */
  cwd?: string;
}

const TEMPLATE_NAMES = Object.keys(TEMPLATES).join(', ');

const HELP = `socialcard: social share images and meta tags for any site

Usage: socialcard <command> [options]

Commands:
  build <dir>               Add a share image and meta tags to every HTML page in a built site
  check <url|file>          Show how a page will look when shared, and what is wrong
  render                    Make one image

build:
  --base-url <url>          The site's public URL, e.g. https://example.com (required)
  --out <dir>               Image folder inside <dir> (default: og)
  --force                   Replace og:image on pages that already have one
  --dry-run                 Show what would change, write nothing
  --exclude <glob>          Leave these pages alone, e.g. "drafts/**" (repeatable)
  --config <file>           Config file (default: socialcard.config.json if it exists)

render:
  --title <text>            The title (required)
  --description <text>
  --url <text>              Shown on the card
  --label <text>            A date, section or tag
  --image <file|url>        A picture for templates that show one
  -o, --output <file>       Output file, .png or .svg (default: card.png)

Look (build, render):
  --template <name>         ${TEMPLATE_NAMES} (default: blog)
  --theme <light|dark>      Default: light
  --accent <color>          Also --background, --foreground, --muted
  --site-name <text>
  --logo <file|url>
  --font <file>             A TTF, OTF or WOFF font to use (repeatable)
  --emoji <none|twemoji>    twemoji downloads emoji images from a CDN (default: none)
  --width <px>              Default: 1200
  --height <px>             Default: 630

check:
  --base-url <url>          For a local file: the URL it will be published at
  --strict                  Exit with 1 on warnings too
  --user-agent <text>       User-Agent for the requests

  --json                    Print JSON (build, check)
  -h, --help                Show this help
  -v, --version             Show the version

Examples:
  socialcard build dist --base-url https://example.com
  socialcard check https://example.com/blog/hello
  socialcard render --title "Hello world" --template minimal -o hello.png
`;

class UsageError extends Error {}

const OPTIONS = {
  'base-url': { type: 'string' },
  out: { type: 'string' },
  force: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  exclude: { type: 'string', multiple: true },
  config: { type: 'string' },
  title: { type: 'string' },
  description: { type: 'string' },
  url: { type: 'string' },
  label: { type: 'string' },
  image: { type: 'string' },
  output: { type: 'string', short: 'o' },
  template: { type: 'string' },
  theme: { type: 'string' },
  accent: { type: 'string' },
  background: { type: 'string' },
  foreground: { type: 'string' },
  muted: { type: 'string' },
  'site-name': { type: 'string' },
  logo: { type: 'string' },
  font: { type: 'string', multiple: true },
  emoji: { type: 'string' },
  width: { type: 'string' },
  height: { type: 'string' },
  strict: { type: 'boolean' },
  'user-agent': { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

/** The settings a config file may hold. Paths are relative to the config file. */
export interface Config {
  baseUrl?: string;
  out?: string;
  template?: string;
  theme?: string;
  colors?: Partial<Colors>;
  siteName?: string;
  logo?: string;
  fonts?: string[];
  emoji?: string;
  width?: number;
  height?: number;
  exclude?: string[];
  force?: boolean;
}

const CONFIG_KEYS = new Set([
  'baseUrl',
  'out',
  'template',
  'theme',
  'colors',
  'siteName',
  'logo',
  'fonts',
  'emoji',
  'width',
  'height',
  'exclude',
  'force',
  '$schema',
]);

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return pkg.version;
}

async function loadConfig(values: Values, cwd: string): Promise<{ config: Config; dir: string }> {
  const path = values.config ? resolve(cwd, values.config) : resolve(cwd, 'socialcard.config.json');
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (values.config) throw new UsageError(`Cannot read ${values.config}: ${(error as Error).message}`);
    return { config: {}, dir: cwd };
  }
  let config: Config;
  try {
    config = JSON.parse(text) as Config;
  } catch (error) {
    throw new UsageError(`${basename(path)} is not valid JSON: ${(error as Error).message}`);
  }
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    throw new UsageError(`${basename(path)} must contain a JSON object.`);
  }
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.has(key)) throw new UsageError(`Unknown setting "${key}" in ${basename(path)}.`);
  }
  return { config, dir: dirname(path) };
}

function number(value: string | number | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new UsageError(`--${name} must be a whole number.`);
  return n;
}

async function loadFonts(paths: string[], base: string): Promise<FontInput[]> {
  return Promise.all(
    paths.map(async (path, i) => {
      if (/\.woff2$/i.test(path)) throw new UsageError(`${path}: WOFF2 is not supported; use TTF, OTF or WOFF.`);
      let data: Buffer;
      try {
        data = await readFile(resolve(base, path));
      } catch (error) {
        throw new UsageError(`Cannot read font ${path}: ${(error as Error).message}`);
      }
      const bold = /bold|black|heavy|[6-9]00/i.test(basename(path));
      return { name: `Custom ${i + 1}`, data, weight: bold ? 700 : 400, style: 'normal' as const };
    }),
  );
}

/** Card options shared by build and render, from flags and the config file. Flags win. */
async function look(values: Values, config: Config, configDir: string, cwd: string) {
  const template = values.template ?? config.template;
  if (template !== undefined && !(template in TEMPLATES)) {
    throw new UsageError(`Unknown template "${template}". Use one of: ${TEMPLATE_NAMES}.`);
  }
  const theme = values.theme ?? config.theme;
  if (theme !== undefined && theme !== 'light' && theme !== 'dark')
    throw new UsageError('--theme must be light or dark.');
  const emoji = values.emoji ?? config.emoji;
  if (emoji !== undefined && emoji !== 'none' && emoji !== 'twemoji')
    throw new UsageError('--emoji must be none or twemoji.');
  const colors: Partial<Colors> = { ...config.colors };
  for (const key of ['accent', 'background', 'foreground', 'muted'] as const)
    if (values[key]) colors[key] = values[key];
  const fontPaths = values.font
    ? values.font.map((p) => [p, cwd] as const)
    : (config.fonts ?? []).map((p) => [p, configDir] as const);
  const fonts: FontInput[] = [];
  for (const [path, base] of fontPaths) fonts.push(...(await loadFonts([path], base)));
  fonts.forEach((f, i) => (f.name = `Custom ${i + 1}`));
  let logo = values.logo ?? config.logo;
  if (logo && !/^(https?:|data:)/i.test(logo)) logo = resolve(values.logo ? cwd : configDir, logo);
  return {
    template: template as CardOptions['template'],
    theme: theme as CardOptions['theme'],
    emoji: emoji as CardOptions['emoji'],
    colors,
    fonts: fonts.length ? fonts : undefined,
    logo,
    siteName: values['site-name'] ?? config.siteName,
    width: number(values.width ?? config.width, 'width'),
    height: number(values.height ?? config.height, 'height'),
  };
}

export async function run(argv: string[], io: Io): Promise<number> {
  const cwd = io.cwd ?? process.cwd();
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
    } catch (error) {
      throw new UsageError((error as Error).message);
    }
    const { values, positionals } = parsed;
    if (values.version) {
      io.out(version());
      return 0;
    }
    const [command, ...rest] = positionals;
    if (values.help || command === 'help') {
      io.out(HELP);
      return 0;
    }
    if (!command) throw new UsageError('No command given.');
    if (command === 'build') return await build(rest, values, io, cwd);
    if (command === 'check') return await check(rest, values, io);
    if (command === 'render') return await render(rest, values, io, cwd);
    throw new UsageError(`Unknown command: ${command}`);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`socialcard: ${error.message}\n\n${HELP}`);
      return 2;
    }
    io.err(`socialcard: ${(error as Error).message}`);
    return 1;
  }
}

async function build(args: string[], values: Values, io: Io, cwd: string): Promise<number> {
  if (args.length !== 1)
    throw new UsageError('build needs one folder, e.g. socialcard build dist --base-url https://example.com');
  const { config, dir: configDir } = await loadConfig(values, cwd);
  const baseUrl = values['base-url'] ?? config.baseUrl;
  if (!baseUrl)
    throw new UsageError(
      'build needs --base-url (or baseUrl in socialcard.config.json), because og:image URLs must be absolute.',
    );
  const options: BuildOptions = {
    ...(await look(values, config, configDir, cwd)),
    dir: resolve(cwd, args[0]!),
    baseUrl,
    out: values.out ?? config.out,
    force: values.force ?? config.force,
    dryRun: values['dry-run'],
    exclude: [...(config.exclude ?? []), ...(values.exclude ?? [])],
    onPage: values.json
      ? undefined
      : (page) => {
          const verb = page.status === 'updated' ? (values['dry-run'] ? 'would update' : 'updated') : page.status;
          const detail = page.status === 'updated' ? `→ ${page.image}` : `(${page.reason})`;
          io.out(`${verb.padEnd(12)} ${page.file} ${detail}`);
          for (const warning of page.warnings ?? []) io.out(`${''.padEnd(12)} ⚠ ${warning}`);
        },
  };
  const result = await buildSite(options);
  if (values.json) {
    io.out(JSON.stringify(result, null, 2));
  } else if (result.pages.length === 0) {
    io.out(`No HTML files found in ${args[0]}.`);
  } else {
    const verb = values['dry-run'] ? 'would be updated' : 'updated';
    io.out(`\n${result.updated} ${verb}, ${result.skipped} skipped, ${result.failed} failed.`);
  }
  return result.failed > 0 ? 1 : 0;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const ICONS = { error: '✖', warning: '⚠', info: 'ℹ' } as const;

/** Formats a check result for the terminal. */
export function formatCheck(result: CheckResult): string {
  const lines: string[] = [result.url, ''];
  const cut = (text: string | undefined, max = 90) =>
    text === undefined ? '(none)' : [...text].length > max ? [...text].slice(0, max - 1).join('') + '…' : text;
  for (const p of result.previews) {
    lines.push(`${p.platform}${p.siteName ? `  ·  ${p.siteName}` : ''}`);
    lines.push(`  Title        ${cut(p.title)}`);
    if (p.platform !== 'LinkedIn') lines.push(`  Description  ${cut(p.description)}`);
    const img = result.images.find((i) => i.url === p.image);
    const facts = img?.loaded
      ? [
          img.width && img.height ? `${img.width}×${img.height}` : undefined,
          img.format?.toUpperCase(),
          img.bytes !== undefined ? formatBytes(img.bytes) : undefined,
        ]
          .filter(Boolean)
          .join(', ')
      : 'does not load';
    lines.push(
      `  Image        ${p.image ? `${p.imageStyle === 'none' ? 'not shown' : p.imageStyle} (${facts})` : '(none)'}`,
    );
    lines.push('');
  }
  if (result.images.length) {
    lines.push('Images');
    for (const img of result.images) {
      lines.push(`  ${img.url}${img.localFile ? ` (read from ${fileURLToPath(img.localFile)})` : ''}`);
    }
    lines.push('');
  }
  if (result.problems.length) {
    lines.push('Problems');
    for (const p of result.problems) lines.push(`  ${ICONS[p.severity]} ${p.message}`);
    lines.push('');
  }
  const infos = result.problems.length - result.errors - result.warnings;
  lines.push(
    result.problems.length === 0
      ? '✔ No problems found.'
      : `${result.errors} error${result.errors === 1 ? '' : 's'}, ${result.warnings} warning${result.warnings === 1 ? '' : 's'}, ${infos} suggestion${infos === 1 ? '' : 's'}.`,
  );
  return lines.join('\n');
}

async function check(args: string[], values: Values, io: Io): Promise<number> {
  if (args.length === 0) throw new UsageError('check needs a URL or an HTML file.');
  let failed = false;
  const results: CheckResult[] = [];
  for (const target of args) {
    const result = await checkPage(target, {
      fetch: io.fetch,
      baseUrl: values['base-url'],
      userAgent: values['user-agent'],
    });
    results.push(result);
    if (result.errors > 0 || (values.strict && result.warnings > 0)) failed = true;
    if (!values.json) {
      if (results.length > 1) io.out('\n' + '─'.repeat(60) + '\n');
      io.out(formatCheck(result));
    }
  }
  if (values.json) io.out(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
  return failed ? 1 : 0;
}

async function render(args: string[], values: Values, io: Io, cwd: string): Promise<number> {
  if (args.length) throw new UsageError(`render takes no arguments (got "${args[0]}"). Use --title.`);
  if (!values.title) throw new UsageError('render needs --title.');
  const { config, dir: configDir } = await loadConfig(values, cwd);
  const output = resolve(cwd, values.output ?? 'card.png');
  const format = /\.svg$/i.test(output) ? 'svg' : 'png';
  if (!/\.(png|svg)$/i.test(output)) throw new UsageError('--output must end in .png or .svg.');
  const opts = await look(values, config, configDir, cwd);
  let image = values.image;
  if (image && !/^(https?:|data:)/i.test(image)) image = resolve(cwd, image);
  const card = await renderCard({
    ...opts,
    title: values.title,
    description: values.description,
    url: values.url,
    label: values.label,
    image,
    format,
    fetch: io.fetch,
  });
  await writeFile(output, card);
  if (!opts.fonts) {
    const missing = unsupportedCharacters([values.title, values.description, opts.siteName].join(' '));
    if (missing.length) {
      io.err(
        `⚠ The built-in font cannot draw ${missing.slice(0, 8).join(' ')}; they were left out. Pass --font with a font that has them.`,
      );
    }
  }
  io.out(`Wrote ${values.output ?? 'card.png'}`);
  return 0;
}

export { CardError };
