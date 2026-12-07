import { readFile } from 'node:fs/promises';

/** A font for satori: TTF, OTF or WOFF data (not WOFF2). */
export interface FontInput {
  name: string;
  data: Uint8Array | ArrayBuffer;
  weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
  style?: 'normal' | 'italic';
}

/** The Inter subsets bundled in `fonts/`, with the code points each one covers (from @fontsource/inter). */
const SUBSETS: Record<string, string> = {
  latin:
    '0000-00FF,0131,0152-0153,02BB-02BC,02C6,02DA,02DC,0304,0308,0329,2000-206F,20AC,2122,2191,2193,2212,2215,FEFF,FFFD',
  'latin-ext':
    '0100-02BA,02BD-02C5,02C7-02CC,02CE-02D7,02DD-02FF,0304,0308,0329,1D00-1DBF,1E00-1E9F,1EF2-1EFF,2020,20A0-20AB,20AD-20C0,2113,2C60-2C7F,A720-A7FF',
  cyrillic: '0301,0400-045F,0490-0491,04B0-04B1,2116',
  'cyrillic-ext': '0460-052F,1C80-1C8A,20B4,2DE0-2DFF,A640-A69F,FE2E-FE2F',
  greek: '0370-0377,037A-037F,0384-038A,038C,038E-03A1,03A3-03FF',
  vietnamese:
    '0102-0103,0110-0111,0128-0129,0168-0169,01A0-01A1,01AF-01B0,0300-0301,0303-0304,0308-0309,0323,0329,1EA0-1EF9,20AB',
};

const WEIGHTS = [400, 600, 800] as const;

/** The family name templates use for the bundled font. Each subset is loaded under its own name so satori falls back between them. */
export const FONT_FAMILY = 'Inter';

const RANGES: [number, number][] = Object.values(SUBSETS)
  .flatMap((list) => list.split(','))
  .map((part) => {
    const [a, b = a] = part.split('-') as [string, string?];
    return [parseInt(a, 16), parseInt(b, 16)] as [number, number];
  })
  .sort((x, y) => x[0] - y[0]);

/** True if the bundled Inter font can draw this code point. */
export function isCovered(codePoint: number): boolean {
  let lo = 0;
  let hi = RANGES.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [start, end] = RANGES[mid]!;
    if (codePoint < start) hi = mid - 1;
    else if (codePoint > end) lo = mid + 1;
    else return true;
  }
  return false;
}

let cache: Promise<FontInput[]> | undefined;

/** Loads the bundled Inter font files (Latin, Latin Extended, Cyrillic, Greek and Vietnamese; weights 400, 600, 800). */
export function bundledFonts(): Promise<FontInput[]> {
  cache ??= Promise.all(
    Object.keys(SUBSETS).flatMap((subset) =>
      WEIGHTS.map(async (weight) => ({
        name: subset === 'latin' ? FONT_FAMILY : `${FONT_FAMILY} ${subset}`,
        weight,
        style: 'normal' as const,
        data: await readFile(new URL(`../fonts/inter-${subset}-${weight}-normal.woff`, import.meta.url)),
      })),
    ),
  );
  return cache;
}

/** Joiners, variation selectors, keycaps, tags and skin tones: invisible on their own. */
const EMOJI_GLUE = /^(?:\u200D|\uFE0E|\uFE0F|\u20E3|[\u{E0020}-\u{E007F}]|[\u{1F3FB}-\u{1F3FF}])$/u;
/** Regional indicators, which pair up into flags. */
const EMOJI_PART = /^[\u{1F1E6}-\u{1F1FF}]$/u;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/** True for emoji code points and the joiners, selectors and modifiers that build emoji sequences. */
export function isEmojiPart(char: string): boolean {
  if (EMOJI_GLUE.test(char) || EMOJI_PART.test(char)) return true;
  return PICTOGRAPHIC.test(char) && !isCovered(char.codePointAt(0)!);
}

export interface CleanResult {
  text: string;
  /** Characters that were removed because no font can draw them. */
  removed: string[];
}

/**
 * Prepares text for the bundled font: removes emoji (unless `keepEmoji`) and, unless `keepUnknown`,
 * characters Inter cannot draw (CJK, Arabic, Hebrew, Devanagari, Thai...), which would otherwise show as boxes.
 */
export function cleanText(text: string, options: { keepEmoji?: boolean; keepUnknown?: boolean } = {}): CleanResult {
  const removed = new Set<string>();
  let out = '';
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) {
      out += ' ';
      continue;
    }
    if (isEmojiPart(char)) {
      if (options.keepEmoji) out += char;
      else if (!EMOJI_GLUE.test(char)) removed.add(char);
      continue;
    }
    if (isCovered(cp) || options.keepUnknown) out += char;
    else removed.add(char);
  }
  return { text: out.replace(/\s+/g, ' ').trim(), removed: [...removed] };
}

/** Characters in `text` that the bundled font cannot draw (emoji excluded). */
export function unsupportedCharacters(text: string): string[] {
  return cleanText(text, { keepEmoji: true }).removed;
}

/** Converts an emoji to the file name Twemoji uses: code points in hex, joined by `-`. */
export function twemojiCode(emoji: string): string {
  const chars = emoji.includes('\u200D') ? emoji : emoji.replace(/\uFE0F/g, '');
  return [...chars].map((c) => c.codePointAt(0)!.toString(16)).join('-');
}

export const TWEMOJI_URL = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/';
