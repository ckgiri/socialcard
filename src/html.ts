/**
 * A small, forgiving reader for the <head> of an HTML page. It finds tags with regular expressions over a copy of
 * the page in which comments, scripts, styles and similar blocks are blanked out, so offsets stay the same and edits
 * touch only the bytes they mean to.
 */

export interface MetaTag {
  /** The `property` or `name` (or `itemprop`), lower-cased. */
  key: string;
  content: string;
  /** Offsets of the whole tag in the page. */
  start: number;
  end: number;
}

export interface PageHead {
  /** Tags by key; the first tag wins when a key repeats. */
  meta: Map<string, MetaTag>;
  /** Every meta tag with a key, in order. */
  tags: MetaTag[];
  title?: string;
  canonical?: string;
  lang?: string;
  /** True if the page redirects with `<meta http-equiv="refresh">`. */
  redirect: boolean;
  /** Where to insert new tags: just before `</head>`, or after `<head>`, `<html>` or the doctype. */
  insertAt: number;
  /** Indentation of the existing tags in the head. */
  indent: string;
  newline: string;
}

const BLANK = /<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript|textarea|svg)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const TAG = (name: string) => new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi');
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  copy: '©',
  reg: '®',
  trade: '™',
};

/** Decodes HTML character references (numeric ones, and the common named ones). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);?/gi, (match, ref: string) => {
    if (ref[0] === '#') {
      const cp = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\uFFFD';
    }
    return NAMED[ref.toLowerCase()] ?? match;
  });
}

/** Escapes text for a double-quoted attribute value. */
export function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Parses the attributes of one tag. Names are lower-cased; the first of a repeated attribute wins. */
export function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const inner = tag.replace(/^<[^\s/>]+/, '').replace(/\/?>$/, '');
  for (const m of inner.matchAll(ATTR)) {
    const name = m[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function blank(html: string): string {
  return html.replace(BLANK, (m) => m.replace(/[^\n]/g, ' '));
}

function clean(text: string): string {
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

/** Reads the meta tags, title, canonical link and language of a page. */
export function parseHead(html: string): PageHead {
  const masked = blank(html);
  const headEnd = masked.search(/<\/head\s*>/i);
  const bodyStart = masked.search(/<body[\s>]/i);
  const limit = headEnd >= 0 ? headEnd : bodyStart >= 0 ? bodyStart : masked.length;
  const scope = masked.slice(0, limit);

  const meta = new Map<string, MetaTag>();
  const tags: MetaTag[] = [];
  let redirect = false;
  for (const m of scope.matchAll(TAG('meta'))) {
    const attrs = parseAttributes(html.slice(m.index, m.index + m[0].length));
    if (attrs['http-equiv']?.toLowerCase() === 'refresh' && /url\s*=/i.test(attrs.content ?? '')) redirect = true;
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop)?.trim().toLowerCase();
    if (!key || attrs.content === undefined) continue;
    const tag = { key, content: attrs.content.trim(), start: m.index, end: m.index + m[0].length };
    tags.push(tag);
    if (!meta.has(key)) meta.set(key, tag);
  }

  let canonical: string | undefined;
  for (const m of scope.matchAll(TAG('link'))) {
    const attrs = parseAttributes(html.slice(m.index, m.index + m[0].length));
    if (!canonical && attrs.rel?.toLowerCase().split(/\s+/).includes('canonical') && attrs.href)
      canonical = attrs.href.trim();
  }

  let title: string | undefined;
  const t = /<title\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(scope);
  if (t) {
    const from = t.index + t[0].length;
    const close = html.slice(from).search(/<\/title\s*>/i);
    if (close >= 0) title = clean(html.slice(from, from + close)) || undefined;
  }

  const htmlTag = TAG('html').exec(masked);
  const lang = htmlTag ? parseAttributes(htmlTag[0]).lang : undefined;

  let insertAt: number;
  if (headEnd >= 0) {
    insertAt = headEnd;
  } else {
    const anchor = TAG('head').exec(scope) ?? htmlTag ?? /<!doctype[^>]*>/i.exec(masked);
    insertAt = anchor ? anchor.index + anchor[0].length : 0;
  }

  const newline = html.includes('\r\n') ? '\r\n' : '\n';
  // Indent new tags like the last line in the head that starts with a tag; else one step past </head>.
  const headOpen = TAG('head').exec(scope);
  const inside = html.slice(headOpen ? headOpen.index + headOpen[0].length : 0, insertAt);
  const tagLines = [...inside.matchAll(/(?:^|\n)([ \t]*)<[a-z]/gi)];
  let indent = tagLines.length ? tagLines[tagLines.length - 1]![1]! : '';
  if (!tagLines.length && headEnd >= 0) {
    const before = masked.slice(0, headEnd);
    const closingIndent = /\n([ \t]*)$/.exec(before);
    if (closingIndent) indent = closingIndent[1] + '  ';
  }

  return { meta, tags, title, canonical, lang, redirect, insertAt, indent, newline };
}

/** The value of the first tag with any of these keys. */
export function metaValue(head: PageHead, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = head.meta.get(key)?.content;
    if (value) return decodeEntities(value).replace(/\s+/g, ' ').trim() || undefined;
  }
  return undefined;
}

export interface NewTag {
  /** `property` for og:* tags, `name` for the others. */
  key: string;
  content: string;
}

/** Writes a meta tag, using `property` for Open Graph keys and `name` for everything else. */
export function metaTag(tag: NewTag): string {
  const attr = /^(og|article|book|profile|fb):/.test(tag.key) ? 'property' : 'name';
  return `<meta ${attr}="${escapeAttr(tag.key)}" content="${escapeAttr(tag.content)}">`;
}

/**
 * Returns the page with `remove` tags taken out and `add` tags inserted into the head. Nothing else changes.
 * Removed tags take their own line with them when they are alone on it.
 */
export function rewriteHead(html: string, head: PageHead, add: NewTag[], remove: MetaTag[] = []): string {
  const cuts = remove
    .map((tag) => {
      let { start, end } = tag;
      const lineStart = html.lastIndexOf('\n', start - 1) + 1;
      const before = html.slice(lineStart, start);
      const after = /^[ \t]*(\r?\n|$)/.exec(html.slice(end));
      if (/^[ \t]*$/.test(before) && after) {
        start = lineStart;
        end += after[0].length;
      }
      return { start, end };
    })
    .sort((a, b) => b.start - a.start);

  let insertAt = head.insertAt;
  const nl = head.newline;
  const lineStart = html.lastIndexOf('\n', insertAt - 1) + 1;
  const closing = /^<\/head/i.test(html.slice(insertAt));
  let insert: string;
  if (add.length && closing && /^[ \t]*$/.test(html.slice(lineStart, insertAt))) {
    // `</head>` is on its own line: add one line per tag above it.
    insert = add.map((tag) => head.indent + metaTag(tag) + nl).join('');
    insertAt = lineStart;
  } else if (add.length && !closing && /^\r?\n/.test(html.slice(insertAt))) {
    // After `<head>`, `<html>` or the doctype, followed by a line break: one line per tag.
    insert = add.map((tag) => nl + head.indent + metaTag(tag)).join('');
  } else {
    // Minified or inline markup: keep it on one line.
    insert = add.map(metaTag).join('');
  }

  let out = html;
  let pos = insertAt;
  for (const cut of cuts) {
    if (cut.start < pos) pos -= Math.min(cut.end, pos) - cut.start;
    out = out.slice(0, cut.start) + out.slice(cut.end);
  }
  return out.slice(0, pos) + insert + out.slice(pos);
}
