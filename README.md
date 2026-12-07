<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/logo-dark.svg">
  <img src="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/logo.svg" alt="socialcard logo" width="96" height="96">
</picture>

# socialcard

### Share images and meta tags for any site, in one command

Generates an Open Graph image for every page of your built site, adds the meta tags,<br>
and shows you how a link will look on X, Facebook, LinkedIn, Slack and Discord.

[![npm version](https://img.shields.io/npm/v/socialcard?color=cb3837&logo=npm)](https://www.npmjs.com/package/socialcard)
[![npm downloads](https://img.shields.io/npm/dm/socialcard?color=blue)](https://www.npmjs.com/package/socialcard)
[![CI](https://github.com/ckgiri/socialcard/actions/workflows/ci.yml/badge.svg)](https://github.com/ckgiri/socialcard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

**any static site** · **5 templates** · **meta tags** · **link preview checker** · **works offline** · **no React** · **CLI + API**

[Live demo](https://ckgiri.github.io/socialcard/) · [Quick start](#-quick-start) · [Templates](#-templates) · [build](#-build-every-page-of-a-site) · [check](#-check-how-a-link-will-look) · [render](#%EF%B8%8F-render-one-image) · [API](#-api) · [Recipes](#-recipes) · [FAQ](#-faq)

⭐ **Star this repo** if it helps &nbsp;·&nbsp; 🐛 **[Report a problem](https://github.com/ckgiri/socialcard/issues/new/choose)** &nbsp;·&nbsp; 💖 **[Sponsor](https://github.com/sponsors/ckgiri)**

</div>

---

## 💡 What is socialcard?

When someone shares a link, X, Facebook, LinkedIn, Slack and Discord show a preview built from the page's Open Graph tags. Without an `og:image`, the link shows up as a small grey box, or as plain text.

socialcard fixes that for sites of any kind: Astro, Hugo, Eleventy, Jekyll, a static Next.js export, or plain HTML. Run it on your build output and it:

1. **Renders a 1200×630 image for every page**, from the page's own title and description.
2. **Adds the meta tags** each page is missing: `og:image` (with size, type and alt text), `og:title`, `og:description`, `og:site_name` and `twitter:card`.
3. **Checks the result**: `socialcard check` shows what each platform will display and what is wrong.

It uses [satori](https://github.com/vercel/satori) to lay out the card and [resvg](https://github.com/thx/resvg-js) to turn it into a PNG, and ships with the Inter font, so it needs no browser, no fonts to download and no setup.

## 🚀 Quick start

Build your site as usual, then:

```sh
npx socialcard build dist --base-url https://example.com
```

```
updated      blog/hello/index.html → og/blog/hello.png
updated      docs/index.html → og/docs.png
updated      index.html → og/index.png
skipped      about.html (already has og:image)

3 updated, 1 skipped, 0 failed.
```

Deploy `dist` as before. Each page now has tags like these, and an image in `dist/og/`:

```html
<meta property="og:title" content="Hello world" />
<meta property="og:image" content="https://example.com/og/blog/hello.png" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Hello world" />
<meta name="twitter:card" content="summary_large_image" />
```

To run it on every build, install it and add a `postbuild` script:

```sh
npm install --save-dev socialcard
```

```json
{
  "scripts": {
    "build": "astro build",
    "postbuild": "socialcard build dist --base-url https://example.com"
  }
}
```

npm runs `postbuild` after `npm run build`. pnpm and Yarn 2+ do not run `pre`/`post` scripts by default; there, chain the commands: `"build": "astro build && socialcard build dist --base-url https://example.com"`.

Node 20 or newer.

## 🎨 Templates

Pick one with `--template`, add `--theme dark` for the dark version, and set your colors with `--accent`, `--background`, `--foreground` and `--muted`.

<table>
<tr>
<td width="50%"><b><code>blog</code></b> (default)<br><img src="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/examples/blog.png" alt="The blog template"></td>
<td width="50%"><b><code>docs</code></b> (shown with <code>--theme dark</code>)<br><img src="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/examples/docs.png" alt="The docs template, dark theme"></td>
</tr>
<tr>
<td><b><code>product</code></b> (shown with <code>--accent "#0ea5e9"</code>)<br><img src="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/examples/product.png" alt="The product template"></td>
<td><b><code>minimal</code></b><br><img src="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/examples/minimal.png" alt="The minimal template"></td>
</tr>
<tr>
<td><b><code>github</code></b><br><img src="https://raw.githubusercontent.com/ckgiri/socialcard/main/assets/examples/github.png" alt="The github repository card template"></td>
<td></td>
</tr>
</table>

| Template  | Good for               | Shows                                                                                                     |
| --------- | ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `blog`    | Posts, articles, news  | Logo and site name, label (e.g. a date), title, description, URL. `image` on the right                    |
| `docs`    | Documentation, guides  | Logo, site name / label as a breadcrumb, title, description, URL, on a grid                               |
| `product` | Landing pages, apps    | Accent-colored background, title, description, a pill with the label or URL, `image` or logo on the right |
| `minimal` | Personal sites, essays | Centered title and site name. `image` becomes a darkened background                                       |
| `github`  | Repositories, packages | `owner/name` title, description, avatar (logo), label and URL, a colored bar                              |

Every card is drawn from the page itself, so there is nothing to design per page. Long titles get a smaller font, and anything over three lines ends with "…". These images were made with `npm run examples` ([scripts/examples.mjs](scripts/examples.mjs)).

You can also write your own template: see [Custom templates](#custom-templates).

## 🏗️ Build every page of a site

```sh
socialcard build <dir> --base-url <url> [options]
```

For each `.html` file in `<dir>` (skipping `node_modules`, folders starting with `.`, and the image folder), socialcard reads:

| On the card | Comes from                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------ |
| Title       | `og:title`, else `twitter:title`, else `<title>`; a trailing `\| Site name` is removed     |
| Description | `og:description`, else `<meta name="description">`, else `twitter:description`             |
| Site name   | `--site-name`, else `og:site_name`, else `application-name`, else the host of `--base-url` |
| URL         | The page's address, e.g. `example.com/blog/hello`                                          |

and writes the image to `<dir>/og/`, named after the page: `index.html` → `og/index.png`, `blog/index.html` → `og/blog.png`, `blog/hello/index.html` → `og/blog/hello.png`, `about.html` → `og/about.png`.

| Option             | What it does                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `--base-url <url>` | **Required.** Your site's public URL. Platforms only accept absolute image URLs. A path works too: `https://user.github.io/repo/` |
| `--out <dir>`      | Image folder, inside `<dir>` (default `og`)                                                                                       |
| `--force`          | Also replace `og:image` on pages that already have one                                                                            |
| `--dry-run`        | Show what would change; write nothing                                                                                             |
| `--exclude <glob>` | Leave pages alone, e.g. `--exclude "drafts/**" --exclude 404.html` (repeatable)                                                   |
| `--config <file>`  | Read settings from this file (default: `socialcard.config.json`, if it exists)                                                    |
| `--json`           | Print the result as JSON                                                                                                          |

Plus the [look options](#look-options) below.

**What it leaves alone.** Pages that already have `og:image` (unless `--force`), redirect pages (`<meta http-equiv="refresh">`), pages with no title, and files that are not UTF-8. Existing `og:title`, `og:description` and `twitter:card` tags are never changed.

**How it edits HTML.** socialcard does not parse and re-serialize your pages. It finds the `<head>` (ignoring anything inside comments, scripts and styles), inserts the new tags just before `</head>` with the same indentation and line endings as the tags around them, and leaves every other byte as it was. Minified pages stay on one line. With `--force`, it removes the old image tags (`og:image*`, `twitter:image*`) first.

Run it on build output, not on source files: a second run on the same output skips every page, because they now have `og:image`.

### Config file

Instead of flags, put the settings in `socialcard.config.json` next to where you run the command. Flags win over the file. Paths are relative to the file.

```json
{
  "baseUrl": "https://example.com",
  "template": "blog",
  "theme": "light",
  "colors": { "accent": "#e11d48" },
  "siteName": "My site",
  "logo": "public/logo.png",
  "exclude": ["404.html", "drafts/**"]
}
```

All settings: `baseUrl`, `out`, `template`, `theme`, `colors` (`accent`, `background`, `foreground`, `muted`), `siteName`, `logo`, `fonts` (a list of font files), `emoji`, `width`, `height`, `exclude`, `force`. Unknown settings are an error, so typos don't go unnoticed.

### Look options

These work with `build` and `render`.

| Option                         | What it does                                                      |
| ------------------------------ | ----------------------------------------------------------------- |
| `--template <name>`            | `blog`, `docs`, `product`, `minimal` or `github` (default `blog`) |
| `--theme <light\|dark>`        | Default `light`                                                   |
| `--accent <color>`             | Also `--background`, `--foreground`, `--muted`. Any CSS color     |
| `--site-name <text>`           | The site name on every card                                       |
| `--logo <file\|url>`           | PNG, JPEG, GIF, WebP or SVG                                       |
| `--font <file>`                | A TTF, OTF or WOFF font to use instead of Inter (repeatable)      |
| `--emoji <none\|twemoji>`      | See [Emoji and other scripts](#emoji-and-other-scripts)           |
| `--width <px>` `--height <px>` | Default 1200×630, the size every platform handles well            |

## 🔍 Check how a link will look

```sh
socialcard check https://example.com/blog/hello
socialcard check dist/blog/hello/index.html
```

It fetches the page (or reads the file), reads its tags the way each platform does, downloads the images, and reads their size from the first bytes. For a local file, images under your `--base-url` are found in the site folder, so you can check before you deploy.

```sh
socialcard check dist/blog/static-sites-need-share-images/index.html
```

```
file:///…/dist/blog/static-sites-need-share-images/index.html

X
  Title        Why every static site needs share images (and how to add them in a minute)
  Description  Links with a picture get noticed. Here is what Open Graph images are, what size to make t…
  Image        large (1200×630, PNG, 113 KB)

Facebook
  Title        Why every static site needs share images (and how to add them in a minute)
  Description  Links with a picture get noticed. Here is what Open Graph images are, what size to make t…
  Image        large (1200×630, PNG, 113 KB)

LinkedIn
  Title        Why every static site needs share images (and how to add them in a minute)
  Image        large (1200×630, PNG, 113 KB)

Slack  ·  Northwind Studio
  ...

Problems
  ⚠ The title is 74 characters; X allows 70 and will cut it.
  ℹ og:url is missing. Facebook uses it to group shares of the same page.

0 errors, 1 warning, 1 suggestion.
```

And for a page without tags:

```
Problems
  ✖ og:image is missing, so links show without an image.
  ⚠ og:title is missing. Most platforms fall back to <title>, but set og:title to be sure.
  ⚠ og:description is missing. Some platforms use the meta description instead.
  ⚠ twitter:card is missing. X lists it as required; add <meta name="twitter:card" content="summary_large_image">.
```

| Option              | What it does                                                          |
| ------------------- | --------------------------------------------------------------------- |
| `--base-url <url>`  | For a local file: the URL it will be published at                     |
| `--strict`          | Exit with 1 on warnings too, not only on errors                       |
| `--user-agent <ua>` | Send this User-Agent (some sites serve tags only to certain crawlers) |
| `--json`            | Print JSON                                                            |

It exits with **1 if there is an error**, so you can use it in CI. You can pass several URLs or files at once.

### What it checks

| Check                                                      | Severity | Source                                                                                     |
| ---------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| No `og:image` (or `twitter:image`)                         | error    |                                                                                            |
| Image URL is relative                                      | error    | All platforms need absolute URLs                                                           |
| Image does not load, or is not an image                    | error    |                                                                                            |
| Image is SVG                                               | error    | [X][x-card]: "SVG is not supported"                                                        |
| Image under 200×200                                        | error    | [Facebook][fb]: minimum 200×200                                                            |
| Image under 300×157                                        | error    | [X][x-card]: summary_large_image minimum                                                   |
| Image over 4096×4096                                       | error    | [X][x-card] maximum                                                                        |
| File over 5 MB / over 8 MB                                 | error    | [X][x-card] and [LinkedIn][li]: 5 MB; [Facebook][fb]: 8 MB                                 |
| Image under 1200×627                                       | warning  | [LinkedIn][li] minimum; [Facebook][fb] shows images under 600×315 small                    |
| Aspect ratio outside about 1.75:1 to 2.1:1                 | warning  | [Facebook][fb] and [LinkedIn][li]: 1.91:1; [X][x-card]: 2:1                                |
| Format other than JPG, PNG, WebP, GIF                      | warning  | [X][x-card]                                                                                |
| `og:image:width`/`height` differ from the image            | warning  |                                                                                            |
| Title over 70 characters                                   | warning  | [X][x-markup]: `twitter:title` max 70                                                      |
| Description over 200 characters                            | warning  | [X][x-markup]: `twitter:description` max 200                                               |
| No `og:title` / no description                             | warning  |                                                                                            |
| No `twitter:card`, or an unknown card type                 | warning  | [X][x-markup] lists it as required                                                         |
| `http://` or `//` image URL                                | warning  |                                                                                            |
| Title over about 60, description over about 160 characters | info     | **Approximate.** Facebook, LinkedIn, Slack and Discord do not document where they cut text |
| `twitter:card` is `summary` with a wide image              | info     | `summary` shows a small square                                                             |
| No `og:url`, `og:image:alt` or `og:site_name`              | info     |                                                                                            |

The previews for Slack and Discord are a best guess: neither documents how it builds link previews. Discord shows a large image only with `twitter:card` set to `summary_large_image`, which is common knowledge but not documented either. Platforms change their layouts often; if a result looks wrong, please [open an issue](https://github.com/ckgiri/socialcard/issues/new?template=check.yml).

[x-card]: https://developer.x.com/en/docs/x-for-websites/cards/overview/summary-card-with-large-image
[x-markup]: https://developer.x.com/en/docs/x-for-websites/cards/overview/markup
[fb]: https://developers.facebook.com/docs/sharing/webmasters/images/
[li]: https://www.linkedin.com/help/linkedin/answer/a521928

## 🖼️ Render one image

```sh
socialcard render --title "Hello world" --description "My first post" --site-name "My blog" -o hello.png
socialcard render --title "ckgiri/socialcard" --template github --logo avatar.png -o repo.svg
```

| Option                 | What it does                           |
| ---------------------- | -------------------------------------- |
| `--title <text>`       | **Required**                           |
| `--description <text>` |                                        |
| `--url <text>`         | Shown on the card                      |
| `--label <text>`       | A date, section or tag                 |
| `--image <file\|url>`  | A picture, for templates that show one |
| `-o, --output <file>`  | `.png` or `.svg` (default `card.png`)  |

Plus the [look options](#look-options).

## 📦 API

```sh
npm install socialcard
```

```js
import { writeFile } from 'node:fs/promises';
import { renderCard } from 'socialcard';

const png = await renderCard({
  title: 'How we cut our build times in half',
  description: 'The three changes that took our CI from 14 minutes to 6.',
  siteName: 'Acme Engineering',
  url: 'acme.dev/blog/faster-builds',
  label: 'March 3, 2026',
  logo: './logo.png', // a file path, URL, data URI or bytes
  template: 'blog', // or your own function
  theme: 'light',
  colors: { accent: '#e11d48' },
});
await writeFile('card.png', png);

const svg = await renderCard({ title: 'Hello', format: 'svg' }); // a string
```

### `renderCard(options)`

Returns a `Promise<Buffer>` with a PNG, or a `Promise<string>` with `format: 'svg'`.

| Option            | Type                                                                   | Default            |
| ----------------- | ---------------------------------------------------------------------- | ------------------ |
| `title`           | `string` (required; cut at 300 characters)                             |                    |
| `description`     | `string`                                                               |                    |
| `siteName`        | `string`                                                               |                    |
| `url`             | `string`, shown without `https://`                                     |                    |
| `label`           | `string`, e.g. a date or section                                       |                    |
| `logo`            | file path, URL, data URI, or `Uint8Array`                              |                    |
| `image`           | file path, URL, data URI, or `Uint8Array`                              |                    |
| `template`        | `'blog' \| 'docs' \| 'product' \| 'minimal' \| 'github'` or a function | `'blog'`           |
| `theme`           | `'light' \| 'dark'`                                                    | `'light'`          |
| `colors`          | `{ background?, foreground?, muted?, accent? }`                        | theme colors       |
| `width`, `height` | `number`, 100 to 4096                                                  | `1200`, `630`      |
| `fonts`           | `{ name, data, weight?, style? }[]`                                    | Inter              |
| `emoji`           | `'none' \| 'twemoji'`                                                  | `'none'`           |
| `format`          | `'png' \| 'svg'`                                                       | `'png'`            |
| `fetch`           | used to download Twemoji                                               | `globalThis.fetch` |

Bad options throw a `CardError`.

### `buildSite(options)`

What `socialcard build` runs. Takes `dir`, `baseUrl`, and the same `out`, `force`, `dryRun`, `exclude`, `template`, `theme`, `colors`, `siteName`, `logo`, `fonts`, `emoji`, `width` and `height` as the CLI, plus `concurrency` (pages rendered at once, default up to 4) and `onPage(page)` to follow progress. Returns `{ pages, updated, skipped, failed }`; each page has `file`, `status` (`'updated' | 'skipped' | 'failed'`), `reason`, `image`, `imageUrl`, `added` (the tags it added) and `warnings`.

```js
import { buildSite } from 'socialcard';

const result = await buildSite({ dir: 'dist', baseUrl: 'https://example.com', template: 'docs' });
console.log(`${result.updated} pages updated`);
```

### `checkPage(urlOrFile, options?)`

What `socialcard check` runs. Returns `{ url, tags, previews, images, problems, errors, warnings }`. `previews` has one entry per platform with `title`, `description`, `image`, `siteName` and `imageStyle` (`'large' | 'small' | 'none'`). Options: `fetch`, `timeout` (ms, default 15000), `userAgent`, `baseUrl`. `checkHtml(html, pageUrl)` does the same for HTML you already have. The documented limits are exported as `LIMITS`.

### Custom templates

A template is a function that gets the card data and returns satori elements as plain objects. No React or JSX needed: `h(type, style, ...children)` builds them.

```js
import { renderCard, h } from 'socialcard';

const banner = (d) =>
  h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
      width: d.width,
      height: d.height,
      padding: 80 * d.scale,
      background: d.colors.accent,
      color: '#fff',
      fontFamily: d.fontFamily,
    },
    h('div', { fontSize: 72 * d.scale, fontWeight: 800 }, d.title),
    d.siteName ? h('div', { fontSize: 32 * d.scale, opacity: 0.8 }, d.siteName) : null,
  );

const png = await renderCard({ title: 'Hello', siteName: 'My site', template: banner });
```

The data: `title`, `description`, `siteName`, `url`, `label`, `logo` and `image` (as data URIs), `width`, `height`, `scale` (multiply your sizes by it, so the template works at any size), `theme`, `colors` and `fontFamily`. `fitText()` picks a font size for a title, and `alpha()` and `isLight()` help with colors. satori supports [a subset of CSS](https://github.com/vercel/satori#css): every `div` with more than one child needs `display: 'flex'`.

### Emoji and other scripts

The bundled Inter covers Latin (including Vietnamese and most European languages), Cyrillic and Greek, in weights 400, 600 and 800.

- **Emoji** are left out by default. With `emoji: 'twemoji'` (CLI: `--emoji twemoji`) they are drawn with [Twemoji](https://github.com/jdecked/twemoji) images, downloaded from the jsDelivr CDN, so that needs the network.
- **Other scripts** (Chinese, Japanese, Korean, Arabic, Hebrew, Hindi, Thai and others) are left out rather than drawn as boxes, and the CLI warns you. To draw them, pass a font that has them, for example [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) as TTF or OTF: `--font NotoSansJP-Bold.ttf`, or `fonts: [{ name: 'Noto Sans JP', data, weight: 700 }]`. Your font becomes the main font; Inter stays as the fallback. WOFF2 is not supported (a satori limit).
- Right-to-left text is drawn left to right. satori does not support bidirectional text.

## 🧩 Recipes

The command is the same everywhere; only the output folder changes. These are the frameworks' default output folders.

| Framework                       | Command after the build                                                |
| ------------------------------- | ---------------------------------------------------------------------- |
| Astro (static output)           | `socialcard build dist --base-url https://example.com`                 |
| Hugo                            | `socialcard build public --base-url https://example.com`               |
| Eleventy, Jekyll                | `socialcard build _site --base-url https://example.com`                |
| Next.js with `output: 'export'` | `socialcard build out --base-url https://example.com`                  |
| VitePress                       | `socialcard build docs/.vitepress/dist --base-url https://example.com` |
| Plain HTML                      | `socialcard build . --base-url https://example.com`                    |

**Hugo, without npm:** run `npx socialcard build public --base-url https://example.com` after `hugo` in your deploy script.

**GitHub Pages under a path:** use the full path as the base URL: `--base-url https://user.github.io/my-repo/`.

**Next.js with a server** (not a static export): pages are rendered on request, so there are no HTML files to update. Use Next.js's own [`opengraph-image`](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image) with `@vercel/og`, or call `renderCard()` in a route handler and return the PNG with `content-type: image/png`.

**CI check after deploy:**

```sh
npx socialcard check https://example.com/ https://example.com/blog/latest/ --strict
```

## 🆚 socialcard vs satori and @vercel/og

socialcard is built on satori, so this is less a competition than a question of what you need.

|                         | socialcard                          | satori                | @vercel/og                              |
| ----------------------- | ----------------------------------- | --------------------- | --------------------------------------- |
| What it is              | CLI and library for whole sites     | HTML/CSS → SVG engine | `ImageResponse` for edge/Next.js routes |
| Works with              | Any built site, any Node 20+ script | Any JS runtime        | Next.js and edge runtimes               |
| Templates               | 5 built in, or your own             | You write them        | You write them                          |
| Writing templates       | Plain objects with `h()`            | JSX or plain objects  | JSX                                     |
| Fonts                   | Inter bundled; add your own         | You load them         | One default font; load others yourself  |
| PNG output              | Yes (resvg)                         | SVG only              | Yes                                     |
| Adds meta tags to pages | Yes                                 | No                    | No (Next.js metadata does)              |
| Checks link previews    | Yes                                 | No                    | No                                      |
| Renders on request      | No: build time or your own code     | Your code             | Yes                                     |

Use **@vercel/og** if you run Next.js on Vercel or another edge runtime and want images rendered on request, for example with live data. Use **satori** directly if you want full control over the rendering pipeline. Use **socialcard** if you have a static site, or any site you can post-process, and want images and tags for every page without writing templates.

## ❓ FAQ

<details>
<summary><b>Does it change my source files?</b></summary>

No, only the folder you point it at. Point it at your build output (`dist`, `public`, `_site`, `out`), not at your source. Use `--dry-run` to see what would change first.

</details>

<details>
<summary><b>Why does it need <code>--base-url</code>?</b></summary>

`og:image` must be a full URL like `https://example.com/og/page.png`. Facebook, X, LinkedIn and the others fetch the image from their servers and don't resolve relative paths. socialcard cannot guess your domain from the HTML files.

</details>

<details>
<summary><b>How fast is it?</b></summary>

It renders up to four pages at once. On a laptop that is roughly 0.1 to 0.3 seconds per page, depending on the template, so a 500-page site takes about a minute. Pages that already have `og:image` are skipped, so if your build keeps the output folder between runs, only new pages are rendered.

</details>

<details>
<summary><b>Some pages already have their own share image. Will it overwrite them?</b></summary>

No. Pages with `og:image` are skipped unless you pass `--force`. Use `--exclude` to skip more pages.

</details>

<details>
<summary><b>The title on the card is different from my page title.</b></summary>

socialcard removes a trailing site name, like `| My site` or `— My site`, because the site name is already on the card (and in `og:site_name`). Set `og:title` on the page to control the title exactly.

</details>

<details>
<summary><b>Why PNG and not JPEG or WebP?</b></summary>

PNG is supported by every platform, keeps text sharp, and these cards (flat colors and text) compress well: about 30 to 150 KB each, far below every size limit.

</details>

<details>
<summary><b>I changed my tags, but X/Facebook/LinkedIn still show the old preview.</b></summary>

Platforms cache previews. Facebook has the [Sharing Debugger](https://developers.facebook.com/tools/debug/) and LinkedIn the [Post Inspector](https://www.linkedin.com/post-inspector/) to fetch a page again. Others refresh on their own, which can take days. Changing the image URL (for example by adding `?v=2`) also forces a new fetch.

</details>

<details>
<summary><b>Does it work offline?</b></summary>

`build` and `render` do, unless you use image URLs or `--emoji twemoji`. `check` needs the network for URLs, but not for local files whose images are in the site folder.

</details>

<details>
<summary><b>Does it run in the browser or on edge runtimes?</b></summary>

No. It uses the native resvg build and reads its fonts from disk, so it needs Node 20 or newer. For edge runtimes, use satori or @vercel/og.

</details>

## 💖 Sponsors

socialcard is free and MIT licensed. If it saves you time, please consider [sponsoring](https://github.com/sponsors/ckgiri). It helps keep the project maintained.

## 📄 License

[MIT](LICENSE) © CK Giri

The bundled [Inter](https://github.com/rsms/inter) font is © The Inter Project Authors and licensed under the [SIL Open Font License 1.1](fonts/OFL.txt). The WOFF files come from [@fontsource/inter](https://fontsource.org/fonts/inter). Card layout by [satori](https://github.com/vercel/satori) (MPL-2.0), PNG rendering by [resvg-js](https://github.com/thx/resvg-js) (MPL-2.0).
