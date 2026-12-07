/** A satori element: a plain object shaped like a React element, so no React is needed. */
export interface CardElement {
  type: string;
  props: {
    style?: Record<string, string | number>;
    children?: CardChild | CardChild[];
    [key: string]: unknown;
  };
}

export type CardChild = CardElement | string | number | null | undefined | false;

export interface Colors {
  background: string;
  foreground: string;
  muted: string;
  accent: string;
}

export interface TemplateData {
  title: string;
  description?: string;
  siteName?: string;
  /** Shown on the card, without `https://`. */
  url?: string;
  /** A short line such as a date, section or tag. */
  label?: string;
  /** Image URL or data URI. */
  logo?: string;
  /** Image URL or data URI. */
  image?: string;
  width: number;
  height: number;
  /** `min(width / 1200, height / 630)`: multiply sizes by it so a template works at any size. */
  scale: number;
  theme: 'light' | 'dark';
  colors: Colors;
  /** The font family to use (the bundled Inter, or the first font you passed). */
  fontFamily: string;
}

export type Template = (data: TemplateData) => CardElement;

export const THEMES: Record<'light' | 'dark', Colors> = {
  light: { background: '#ffffff', foreground: '#0f172a', muted: '#64748b', accent: '#4f46e5' },
  dark: { background: '#0b1120', foreground: '#f8fafc', muted: '#94a3b8', accent: '#818cf8' },
};

/** Builds a satori element. */
export function h(type: string, style: Record<string, string | number>, ...children: CardChild[]): CardElement {
  const kids = children.filter((c) => c !== null && c !== undefined && c !== false);
  return {
    type,
    props: { style: { boxSizing: 'border-box', ...style }, children: kids.length === 1 ? kids[0] : kids },
  };
}

function img(src: string, style: Record<string, string | number>): CardElement {
  return { type: 'img', props: { src, style, width: style.width, height: style.height } };
}

/** Parses `#rgb`, `#rrggbb` or `rgb(r, g, b)` into numbers; other colors give `undefined`. */
export function parseColor(color: string): [number, number, number] | undefined {
  const c = color.trim();
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (m) return [parseInt(m[1]! + m[1]!, 16), parseInt(m[2]! + m[2]!, 16), parseInt(m[3]! + m[3]!, 16)];
  m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/i.exec(c);
  if (m) return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return undefined;
}

/** The color with transparency, as `rgba()`. Colors that cannot be parsed are returned unchanged. */
export function alpha(color: string, a: number): string {
  const rgb = parseColor(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})` : color;
}

/** True if dark text reads better than white text on this color. */
export function isLight(color: string): boolean {
  const rgb = parseColor(color);
  if (!rgb) return true;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
}

function charWidth(ch: string): number {
  if (ch === ' ') return 0.27;
  if (/[iljtfrI.,:;'!|()[\]]/.test(ch)) return 0.33;
  if (/[mwMW@%]/.test(ch)) return 0.88;
  if (/[A-Z]/.test(ch)) return 0.7;
  if (/[a-z0-9]/.test(ch)) return 0.57;
  // CJK and other wide scripts.
  if (/[\u1100-\u11FF\u2E80-\uA4CF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) return 1;
  return 0.62;
}

/** Estimates how many lines `text` takes at a font size, wrapping at spaces (or anywhere in very long words). */
export function estimateLines(text: string, fontSize: number, maxWidth: number): number {
  const space = charWidth(' ') * fontSize;
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let w = 0;
    for (const ch of word) w += charWidth(ch) * fontSize;
    if (used === 0) {
      used = w;
    } else if (used + space + w <= maxWidth) {
      used += space + w;
    } else {
      lines++;
      used = w;
    }
    while (used > maxWidth) {
      lines++;
      used -= maxWidth;
    }
  }
  return lines;
}

/**
 * Picks the largest font size (from `max` down to `min`) at which `text` fits in `maxLines` lines of `maxWidth`.
 * Text that does not fit even at `min` is clamped with an ellipsis by the `lineClamp` style.
 */
export function fitText(
  text: string,
  opts: { maxWidth: number; maxLines: number; max: number; min: number; maxHeight?: number; lineHeight?: number },
) {
  const step = Math.max(1, Math.round((opts.max - opts.min) / 12));
  for (let size = opts.max; size > opts.min; size -= step) {
    const lines = estimateLines(text, size * 1.04, opts.maxWidth);
    const tall = opts.maxHeight !== undefined && lines * size * (opts.lineHeight ?? 1.12) > opts.maxHeight;
    if (lines <= opts.maxLines && !tall) return { fontSize: size, lines };
  }
  return { fontSize: opts.min, lines: Math.min(opts.maxLines, estimateLines(text, opts.min * 1.04, opts.maxWidth)) };
}

function clamp(lines: number): Record<string, string | number> {
  return { display: 'block', lineClamp: lines, overflow: 'hidden' };
}

function title(
  d: TemplateData,
  maxWidth: number,
  max: number,
  min: number,
  maxLines = 3,
  align = 'left',
  maxHeight?: number,
) {
  const fit = fitText(d.title, { maxWidth, maxLines, max: max * d.scale, min: min * d.scale, maxHeight });
  return h(
    'div',
    {
      ...clamp(maxLines),
      fontSize: fit.fontSize,
      fontWeight: 800,
      lineHeight: 1.12,
      letterSpacing: -0.02 * fit.fontSize,
      textAlign: align,
      maxWidth,
      ...(align === 'center' ? { width: maxWidth } : {}),
    },
    d.title,
  );
}

function description(d: TemplateData, color: string, maxWidth: number, lines = 2, align = 'left') {
  if (!d.description) return null;
  return h(
    'div',
    { ...clamp(lines), fontSize: 30 * d.scale, lineHeight: 1.4, color, maxWidth, textAlign: align, fontWeight: 400 },
    d.description,
  );
}

function brand(d: TemplateData, color: string, size = 30) {
  const s = d.scale;
  if (!d.logo && !d.siteName) return null;
  return h(
    'div',
    { display: 'flex', alignItems: 'center', gap: 16 * s },
    d.logo
      ? img(d.logo, { width: size * 1.6 * s, height: size * 1.6 * s, borderRadius: 10 * s, objectFit: 'contain' })
      : null,
    d.siteName ? h('div', { ...clamp(1), fontSize: size * s, fontWeight: 600, color }, d.siteName) : null,
  );
}

function root(d: TemplateData, style: Record<string, string | number>, ...children: CardChild[]) {
  return h(
    'div',
    {
      display: 'flex',
      width: d.width,
      height: d.height,
      fontFamily: d.fontFamily,
      color: d.colors.foreground,
      backgroundColor: d.colors.background,
      ...style,
    },
    ...children,
  );
}

/** A blog post: site name, big title, description, URL and an accent bar. An `image` shows on the right. */
export const blog: Template = (d) => {
  const s = d.scale;
  const pad = 72 * s;
  const side = d.image ? Math.min(d.height - 2 * pad, d.width * 0.34) : 0;
  const textWidth = d.width - 2 * pad - (side ? side + 56 * s : 0);
  return root(
    d,
    {
      padding: pad,
      backgroundImage: `linear-gradient(225deg, ${alpha(d.colors.accent, 0.16)} 0%, ${alpha(d.colors.accent, 0)} 45%)`,
    },
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: textWidth,
        height: d.height - 2 * pad,
      },
      h(
        'div',
        { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
        brand(d, d.colors.foreground) ?? h('div', {}),
        d.label && !d.image ? h('div', { fontSize: 24 * s, color: d.colors.muted }, d.label) : null,
      ),
      h(
        'div',
        { display: 'flex', flexDirection: 'column', gap: 24 * s },
        d.label && d.image
          ? h('div', { fontSize: 24 * s, color: d.colors.accent, fontWeight: 600 }, d.label.toUpperCase())
          : null,
        title(
          d,
          textWidth,
          76,
          40,
          3,
          'left',
          d.height - 2 * pad - 190 * s - (d.description ? 84 * s : 0) - (d.label && d.image ? 40 * s : 0),
        ),
        description(d, d.colors.muted, textWidth),
      ),
      h(
        'div',
        { display: 'flex', alignItems: 'center', gap: 20 * s },
        h('div', { width: 64 * s, height: 8 * s, borderRadius: 4 * s, backgroundColor: d.colors.accent }),
        d.url
          ? h('div', { ...clamp(1), fontSize: 24 * s, color: d.colors.muted, maxWidth: textWidth - 90 * s }, d.url)
          : null,
      ),
    ),
    d.image
      ? h(
          'div',
          { display: 'flex', marginLeft: 56 * s, alignItems: 'center' },
          img(d.image, {
            width: side,
            height: side,
            borderRadius: 28 * s,
            objectFit: 'cover',
            boxShadow: `0 ${16 * s}px ${48 * s}px ${alpha('#000000', 0.18)}`,
          }),
        )
      : null,
  );
};

/** Documentation: a grid background, breadcrumb (site name / label), title and description. */
export const docs: Template = (d) => {
  const s = d.scale;
  const pad = 72 * s;
  const stripe = 14 * s;
  const textWidth = d.width - 2 * pad - stripe;
  const grid = alpha(d.colors.foreground, d.theme === 'dark' ? 0.06 : 0.05);
  // Grid lines as thin boxes: resvg draws them much faster than a repeating background pattern.
  const cell = 48 * s;
  const lines: CardElement[] = [];
  for (let x = cell; x < d.width; x += cell) {
    lines.push(h('div', { position: 'absolute', left: x, top: 0, width: 1, height: d.height, backgroundColor: grid }));
  }
  for (let y = cell; y < d.height; y += cell) {
    lines.push(h('div', { position: 'absolute', left: 0, top: y, width: d.width, height: 1, backgroundColor: grid }));
  }
  return root(
    d,
    {},
    ...lines,
    h('div', { width: stripe, height: '100%', backgroundColor: d.colors.accent }),
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: pad,
        width: d.width - stripe,
      },
      h(
        'div',
        { display: 'flex', alignItems: 'center', gap: 16 * s, fontSize: 28 * s },
        brand(d, d.colors.foreground, 28),
        d.label && (d.siteName || d.logo) ? h('div', { color: d.colors.muted }, '/') : null,
        d.label ? h('div', { ...clamp(1), color: d.colors.accent, fontWeight: 600 }, d.label) : null,
      ),
      h(
        'div',
        { display: 'flex', flexDirection: 'column', gap: 24 * s },
        title(d, textWidth, 72, 40, 3, 'left', d.height - 2 * pad - 180 * s - (d.description ? 84 * s : 0)),
        description(d, d.colors.muted, textWidth),
      ),
      d.url
        ? h(
            'div',
            {
              display: 'flex',
              alignSelf: 'flex-start',
              fontSize: 22 * s,
              color: d.colors.muted,
              border: `${2 * s}px solid ${alpha(d.colors.foreground, 0.12)}`,
              backgroundColor: d.colors.background,
              borderRadius: 999,
              padding: `${10 * s}px ${22 * s}px`,
            },
            d.url,
          )
        : h('div', {}),
    ),
  );
};

/** A product or landing page: accent gradient, white text, and the `image` (or logo) on the right. */
export const product: Template = (d) => {
  const s = d.scale;
  const pad = 72 * s;
  const ink = isLight(d.colors.accent) ? '#0f172a' : '#ffffff';
  const visual = d.image ?? d.logo;
  const side = visual ? Math.min(d.height - 2 * pad, d.width * 0.36) : 0;
  const textWidth = d.width - 2 * pad - (side ? side + 64 * s : 0);
  return root(
    d,
    {
      padding: pad,
      color: ink,
      backgroundColor: d.colors.accent,
      backgroundImage: `linear-gradient(135deg, ${alpha('#ffffff', 0.18)} 0%, ${alpha('#ffffff', 0)} 50%, ${alpha('#000000', 0.25)} 100%)`,
      alignItems: 'center',
    },
    h(
      'div',
      {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: textWidth,
        height: d.height - 2 * pad,
      },
      d.siteName
        ? h('div', { ...clamp(1), fontSize: 30 * s, fontWeight: 600, opacity: 0.9 }, d.siteName)
        : h('div', {}),
      h(
        'div',
        { display: 'flex', flexDirection: 'column', gap: 24 * s },
        title(d, textWidth, 72, 40, 3, 'left', d.height - 2 * pad - 164 * s - (d.description ? 84 * s : 0)),
        description(d, alpha(ink, 0.82), textWidth),
      ),
      d.url || d.label
        ? h(
            'div',
            {
              display: 'flex',
              alignSelf: 'flex-start',
              fontSize: 24 * s,
              fontWeight: 600,
              color: d.colors.accent,
              backgroundColor: ink === '#ffffff' ? '#ffffff' : '#0f172a',
              borderRadius: 999,
              padding: `${12 * s}px ${28 * s}px`,
            },
            (d.label ?? d.url)!,
          )
        : h('div', {}),
    ),
    visual
      ? h(
          'div',
          {
            display: 'flex',
            marginLeft: 64 * s,
            width: side,
            height: side,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: d.image ? 28 * s : side,
            backgroundColor: d.image ? 'transparent' : alpha('#ffffff', 0.16),
          },
          d.image
            ? img(d.image, {
                width: side,
                height: side,
                borderRadius: 28 * s,
                objectFit: 'cover',
                boxShadow: `0 ${24 * s}px ${64 * s}px ${alpha('#000000', 0.3)}`,
              })
            : img(visual, { width: side * 0.55, height: side * 0.55, objectFit: 'contain' }),
        )
      : null,
  );
};

/** Just the title, centred, with the site name below. An `image` becomes a darkened background. */
export const minimal: Template = (d) => {
  const s = d.scale;
  const pad = 96 * s;
  const textWidth = d.width - 2 * pad;
  const bg = d.image;
  const ink = bg ? '#ffffff' : d.colors.foreground;
  return root(
    d,
    { flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: pad, color: ink, gap: 36 * s },
    bg
      ? img(bg, { position: 'absolute', top: 0, left: 0, width: d.width, height: d.height, objectFit: 'cover' })
      : null,
    bg
      ? h('div', {
          position: 'absolute',
          top: 0,
          left: 0,
          width: d.width,
          height: d.height,
          backgroundImage: `linear-gradient(180deg, ${alpha('#000000', 0.45)} 0%, ${alpha('#000000', 0.75)} 100%)`,
        })
      : null,
    title(d, textWidth, 84, 44, 3, 'center', d.height - 2 * pad - 120 * s),
    h('div', { width: 72 * s, height: 6 * s, borderRadius: 3 * s, backgroundColor: d.colors.accent }),
    d.siteName || d.url
      ? h(
          'div',
          { ...clamp(1), fontSize: 28 * s, color: bg ? alpha('#ffffff', 0.85) : d.colors.muted, textAlign: 'center' },
          (d.siteName ?? d.url)!,
        )
      : null,
  );
};

/** A repository card in the style of GitHub's: `owner/name`, description, avatar and a coloured bar. */
export const github: Template = (d) => {
  const s = d.scale;
  const pad = 80 * s;
  const avatar = d.logo ?? d.image;
  const side = avatar ? 180 * s : 0;
  const textWidth = d.width - 2 * pad - (side ? side + 48 * s : 0);
  const slash = d.title.indexOf('/');
  const owner = slash > 0 && slash < d.title.length - 1 ? d.title.slice(0, slash + 1) : '';
  const name = owner ? d.title.slice(slash + 1) : d.title;
  const fit = fitText(d.title, { maxWidth: textWidth, maxLines: 3, max: 72 * s, min: 40 * s });
  return root(
    d,
    { flexDirection: 'column' },
    h(
      'div',
      { display: 'flex', flex: 1, padding: `${pad}px ${pad}px ${pad * 0.7}px`, justifyContent: 'space-between' },
      h(
        'div',
        { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: textWidth },
        h(
          'div',
          { display: 'flex', flexDirection: 'column', gap: 28 * s },
          h(
            'div',
            {
              ...clamp(3),
              fontSize: fit.fontSize,
              lineHeight: 1.15,
              letterSpacing: -0.02 * fit.fontSize,
              maxWidth: textWidth,
            },
            owner ? h('span', { fontWeight: 400, color: d.colors.muted }, owner) : null,
            h('span', { fontWeight: 800 }, name),
          ),
          description(d, d.colors.muted, textWidth, 3),
        ),
        h(
          'div',
          { display: 'flex', gap: 32 * s, fontSize: 24 * s, color: d.colors.muted },
          d.label ? h('div', { ...clamp(1), color: d.colors.foreground, fontWeight: 600 }, d.label) : null,
          d.url ? h('div', { ...clamp(1) }, d.url) : null,
        ),
      ),
      avatar
        ? img(avatar, { width: side, height: side, borderRadius: 24 * s, objectFit: 'cover', marginLeft: 48 * s })
        : null,
    ),
    h(
      'div',
      { display: 'flex', height: 18 * s, width: '100%' },
      h('div', { flex: 6, backgroundColor: d.colors.accent }),
      h('div', { flex: 3, backgroundColor: alpha(d.colors.accent, 0.6) }),
      h('div', { flex: 1, backgroundColor: alpha(d.colors.accent, 0.3) }),
    ),
  );
};

export const TEMPLATES = { blog, docs, product, minimal, github } satisfies Record<string, Template>;

export type TemplateName = keyof typeof TEMPLATES;
