# Contributing to socialcard

Thanks for helping. Small, focused pull requests are the easiest to review.

## Good first contributions

- **A template.** Add a function to [src/templates.ts](src/templates.ts) and to `TEMPLATES`, add an example to [scripts/examples.mjs](scripts/examples.mjs), run `npm run examples`, and show the image in the README gallery. Templates must look right with only a title, with a very long title, and in both themes.
- **A check.** If a platform documents a limit that `check` does not test, add it to `LIMITS` in [src/check.ts](src/check.ts) with a link to the documentation in the pull request. Undocumented limits must be marked as approximate.
- **A page that `build` rewrites badly.** Add the smallest HTML that shows the problem to [test/html.test.js](test/html.test.js), then fix it.
- **Framework recipes** for the README, tested with a real project.

## Project layout

- `src/render.ts`: `renderCard()`, which turns a template into SVG with satori and into PNG with resvg.
- `src/templates.ts`: the built-in templates and the helpers they use (`h`, `fitText`, colors).
- `src/fonts.ts`: the bundled Inter font and the list of characters it can draw.
- `src/html.ts`: reading and editing the `<head>` of a page without a full HTML parser.
- `src/build.ts`: the `build` command.
- `src/check.ts` and `src/image-info.ts`: the `check` command and reading image sizes from their first bytes.
- `src/cli-run.ts`: the command line.
- `fonts/`: Inter WOFF files from [@fontsource/inter](https://fontsource.org/fonts/inter) and their license.

## Setup

```sh
git clone https://github.com/ckgiri/socialcard.git
cd socialcard
npm install
npm test
```

Node 22 or newer is recommended for development. The package itself supports Node 20+.

## Checks

`npm run check` runs everything CI runs: lint, formatting, types, tests with coverage, and package checks. Run `npm run format` to fix formatting.

Tests live in `test/` and run against the built `dist/`. They never use the network: use `fakeFetch` from [test/helpers.js](test/helpers.js).

## Releasing

1. Update the version in `package.json` and add a section to `CHANGELOG.md`.
2. Commit, then push a tag such as `v1.0.1`. The release workflow publishes to npm and creates the GitHub release.

## Demo page

`docs/` is the GitHub Pages site (https://ckgiri.github.io/socialcard/). After changing a template, run `npm run docs` to render the gallery and refresh the page's own share image.
