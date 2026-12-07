import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decodeEntities,
  escapeAttr,
  metaTag,
  metaValue,
  parseAttributes,
  parseHead,
  rewriteHead,
} from '../dist/html.js';

const IMAGE = [
  { key: 'og:image', content: 'https://example.com/og/a.png' },
  { key: 'twitter:card', content: 'summary_large_image' },
];

function inject(html, add = IMAGE, removeKeys = []) {
  const head = parseHead(html);
  return rewriteHead(
    html,
    head,
    add,
    head.tags.filter((t) => removeKeys.includes(t.key)),
  );
}

describe('parseAttributes and entities', () => {
  it('reads quoted, unquoted and valueless attributes', () => {
    assert.deepEqual(parseAttributes(`<meta property="og:title" content='It"s' data-x=1 hidden>`), {
      property: 'og:title',
      content: 'It"s',
      'data-x': '1',
      hidden: '',
    });
    assert.deepEqual(parseAttributes('<META NAME="A" name="b" Content="x &amp; y"/>'), { name: 'A', content: 'x & y' });
  });

  it('decodes numeric and named references, and leaves unknown ones', () => {
    assert.equal(
      decodeEntities('a &amp; b &lt;c&gt; &#39;d&#x27; &quot;e&quot; &mdash; &copy;'),
      'a & b <c> \'d\' "e" — ©',
    );
    assert.equal(decodeEntities('&unknown; &#0; &#xD800; &#128512;'), '&unknown; � � 😀');
    assert.equal(decodeEntities('&nbsp;'), String.fromCodePoint(0xa0));
  });

  it('escapes attribute values and picks property or name', () => {
    assert.equal(escapeAttr(`"a" & <b>`), '&quot;a&quot; &amp; &lt;b&gt;');
    assert.equal(
      metaTag({ key: 'og:title', content: 'A "B"' }),
      '<meta property="og:title" content="A &quot;B&quot;">',
    );
    assert.equal(metaTag({ key: 'twitter:card', content: 'x' }), '<meta name="twitter:card" content="x">');
    assert.equal(metaTag({ key: 'article:author', content: 'x' }), '<meta property="article:author" content="x">');
  });
});

describe('parseHead', () => {
  it('reads meta tags, title, canonical and lang', () => {
    const head = parseHead(`<!doctype html><html lang="de"><head>
      <title> Hello &amp;
        world </title>
      <meta property="og:title" content="First">
      <meta property="og:title" content="Second">
      <meta name="Description" content="  Desc  ">
      <meta itemprop="name" content="Item">
      <meta charset="utf-8">
      <meta name="no-content">
      <link rel="stylesheet" href="a.css"><link rel="Canonical alternate" href=" https://example.com/x ">
    </head><body><meta property="og:image" content="in-body.png"></body></html>`);
    assert.equal(head.title, 'Hello & world');
    assert.equal(head.lang, 'de');
    assert.equal(head.canonical, 'https://example.com/x');
    assert.equal(metaValue(head, 'og:title'), 'First');
    assert.equal(metaValue(head, 'description'), 'Desc');
    assert.equal(metaValue(head, 'name'), 'Item');
    assert.equal(metaValue(head, 'og:image'), undefined, 'tags after </head> are ignored');
    assert.equal(metaValue(head, 'missing', 'og:title'), 'First');
    assert.equal(head.tags.length, 4);
    assert.equal(head.redirect, false);
  });

  it('ignores tags inside comments, scripts, styles, templates and noscript', () => {
    const head = parseHead(`<html><head>
      <!-- <meta property="og:image" content="comment.png"> </head> -->
      <script>document.write('<meta property="og:image" content="script.png"></head>')</script>
      <style>/* <title>Nope</title> */</style>
      <template><meta property="og:image" content="template.png"></template>
      <noscript><meta property="og:image" content="noscript.png"></noscript>
      <title>Real</title>
    </head></html>`);
    assert.equal(head.meta.has('og:image'), false);
    assert.equal(head.title, 'Real');
  });

  it('handles > inside quoted attribute values', () => {
    const head = parseHead(
      '<head><meta name="description" content="a > b"><meta property="og:title" content="T"></head>',
    );
    assert.equal(metaValue(head, 'description'), 'a > b');
    assert.equal(metaValue(head, 'og:title'), 'T');
  });

  it('detects redirect pages', () => {
    assert.equal(parseHead('<head><meta http-equiv="refresh" content="0; url=/new/"></head>').redirect, true);
    assert.equal(parseHead('<head><meta http-equiv="refresh" content="30"></head>').redirect, false);
  });

  it('works without a head, a closing head, or any markup', () => {
    assert.equal(parseHead('<title>Only title</title><p>x</p>').title, 'Only title');
    assert.equal(parseHead('<html><head><title>T</title><body>x</body>').title, 'T');
    assert.equal(parseHead('').title, undefined);
    assert.equal(parseHead('<title></title>').title, undefined);
    assert.equal(parseHead('<title>Unclosed').title, undefined);
  });
});

describe('rewriteHead', () => {
  it('adds one indented line per tag above </head>', () => {
    const html =
      '<!doctype html>\n<html>\n  <head>\n    <meta charset="utf-8">\n    <title>T</title>\n  </head>\n  <body></body>\n</html>\n';
    assert.equal(
      inject(html),
      '<!doctype html>\n<html>\n  <head>\n    <meta charset="utf-8">\n    <title>T</title>\n    <meta property="og:image" content="https://example.com/og/a.png">\n    <meta name="twitter:card" content="summary_large_image">\n  </head>\n  <body></body>\n</html>\n',
    );
  });

  it('keeps CRLF line endings and tabs', () => {
    const html = '<html>\r\n<head>\r\n\t<title>T</title>\r\n</head>\r\n</html>\r\n';
    const out = inject(html);
    assert.equal(
      out,
      '<html>\r\n<head>\r\n\t<title>T</title>\r\n\t<meta property="og:image" content="https://example.com/og/a.png">\r\n\t<meta name="twitter:card" content="summary_large_image">\r\n</head>\r\n</html>\r\n',
    );
    assert.equal(out.replace(/\r\n/g, '').includes('\n'), false);
  });

  it('keeps minified pages on one line', () => {
    const html = '<!DOCTYPE html><html><head><title>T</title></head><body>x</body></html>';
    assert.equal(
      inject(html),
      '<!DOCTYPE html><html><head><title>T</title><meta property="og:image" content="https://example.com/og/a.png"><meta name="twitter:card" content="summary_large_image"></head><body>x</body></html>',
    );
  });

  it('indents below </head> when the head has no other tags', () => {
    assert.equal(
      inject('<head>\n  </head>', [IMAGE[0]]),
      '<head>\n    <meta property="og:image" content="https://example.com/og/a.png">\n  </head>',
    );
  });

  it('inserts after <head> when there is no </head>', () => {
    assert.equal(
      inject('<html><head>\n<title>T</title>\n<body>x</body></html>', [IMAGE[0]]),
      '<html><head>\n<meta property="og:image" content="https://example.com/og/a.png">\n<title>T</title>\n<body>x</body></html>',
    );
  });

  it('inserts after <html>, the doctype, or at the start when there is no head at all', () => {
    assert.equal(
      inject('<html lang="en"><p>x</p></html>', [IMAGE[0]]),
      '<html lang="en"><meta property="og:image" content="https://example.com/og/a.png"><p>x</p></html>',
    );
    assert.equal(
      inject('<!doctype html><p>x</p>', [IMAGE[0]]),
      '<!doctype html><meta property="og:image" content="https://example.com/og/a.png"><p>x</p>',
    );
    assert.equal(
      inject('<p>x</p>', [IMAGE[0]]),
      '<meta property="og:image" content="https://example.com/og/a.png"><p>x</p>',
    );
  });

  it('is not fooled by </head> in a script or comment', () => {
    const html = '<head>\n<script>var a = "</head>";</script>\n<!-- </head> -->\n</head>\n<body></body>';
    const out = inject(html, [IMAGE[0]]);
    assert.equal(
      out,
      '<head>\n<script>var a = "</head>";</script>\n<!-- </head> -->\n<meta property="og:image" content="https://example.com/og/a.png">\n</head>\n<body></body>',
    );
  });

  it('removes tags with their line, and inline tags alone', () => {
    const html =
      '<head>\n  <meta property="og:image" content="old.png">\n  <title>T</title><meta name="twitter:image" content="old.png">\n</head>';
    const out = inject(html, [IMAGE[0]], ['og:image', 'twitter:image']);
    assert.equal(
      out,
      '<head>\n  <title>T</title>\n  <meta property="og:image" content="https://example.com/og/a.png">\n</head>',
    );
  });

  it('removes tags before the insert point when the head is not closed', () => {
    const html = '<head><meta property="og:image" content="old.png"><title>T</title>';
    const head = parseHead(html);
    assert.equal(head.insertAt, 6);
    const out = rewriteHead(html, head, [IMAGE[0]], head.tags);
    assert.equal(out, '<head><meta property="og:image" content="https://example.com/og/a.png"><title>T</title>');
  });

  it('changes nothing when there is nothing to do', () => {
    const html = '<head><title>T</title></head>';
    assert.equal(inject(html, []), html);
  });

  it('escapes values so they cannot break out of the attribute', () => {
    const out = inject('<head></head>', [{ key: 'og:title', content: '"><script>alert(1)</script>' }]);
    assert.equal(
      out,
      '<head><meta property="og:title" content="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"></head>',
    );
    assert.equal(metaValue(parseHead(out), 'og:title'), '"><script>alert(1)</script>');
  });

  it('round-trips: what it writes, it reads back, and the rest of the page is byte for byte the same', () => {
    const pages = [
      '﻿<!doctype html><html><head><title>BOM ✓ ünïcödé 日本語</title></head><body><pre>\n  keep   spacing\n</pre></body></html>',
      '<HTML><HEAD><TITLE>Upper</TITLE></HEAD><BODY></BODY></HTML>',
      '<html><head  data-x="</head>"><title>T</title></head  ><body>&amp;&nbsp;</body></html>',
    ];
    for (const html of pages) {
      const out = inject(html);
      const head = parseHead(out);
      assert.equal(metaValue(head, 'og:image'), 'https://example.com/og/a.png');
      assert.equal(metaValue(head, 'twitter:card'), 'summary_large_image');
      const added = out.length - html.length;
      const at = parseHead(html).insertAt;
      assert.equal(out.slice(0, at) + out.slice(at + added), html);
    }
  });
});
