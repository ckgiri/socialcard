# Security

## What socialcard reads, writes and downloads

- `build` reads and rewrites HTML files in the folder you give it, and writes images into a folder inside it. It never touches files outside that folder. Run it on build output, not on your source files, and use `--dry-run` to see what it would change.
- `check` downloads the page you ask for and the images it names. It sends a `socialcard` User-Agent and follows redirects. It does not run JavaScript.
- `renderCard` downloads nothing, unless you pass image URLs (satori fetches them) or set `emoji: 'twemoji'`, which loads emoji images from the jsDelivr CDN.
- Text from pages is only used as text in images and as attribute values, which are escaped. A page cannot make socialcard write markup into another page.

## Reporting a vulnerability

Please report security problems privately through [GitHub's private vulnerability reporting](https://github.com/ckgiri/socialcard/security/advisories/new), not in a public issue. You will get a reply within a few days.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.x     | ✅        |
