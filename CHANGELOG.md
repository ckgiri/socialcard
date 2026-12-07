# Changelog

## 1.0.1 (2026-12-08)

- README: link to the live demo at https://ckgiri.github.io/socialcard/. No code changes.

## 1.0.0 (2026-12-08)

First release.

- `socialcard build <dir> --base-url <url>`: renders a share image for every HTML page of a built site and adds `og:image` (with width, height, type and alt), `og:title`, `og:description` and `twitter:card` where they are missing. Skips pages that already have `og:image` (unless `--force`), redirect pages and non-UTF-8 files. Supports `--dry-run`, `--exclude`, `--out` and `socialcard.config.json`.
- `socialcard check <url|file>`: shows what X, Facebook, LinkedIn, Slack and Discord will display, and reports missing tags, relative or broken image URLs, wrong sizes and aspect ratios, files over the size limits, and titles or descriptions that will be cut. Exits with 1 on errors (`--strict`: also on warnings); `--json` output.
- `socialcard render --title ...`: one image, PNG or SVG.
- `renderCard()`, `buildSite()` and `checkPage()` for use from code.
- Five templates (`blog`, `docs`, `product`, `minimal`, `github`), light and dark themes, custom colors, and custom templates as plain objects (no React).
- Inter is bundled (Latin, Latin Extended, Cyrillic, Greek, Vietnamese), so it works offline with no setup. Titles shrink to fit and are cut with an ellipsis after three lines.
