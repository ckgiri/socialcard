import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanText, isCovered, isEmojiPart, twemojiCode, unsupportedCharacters } from '../dist/fonts.js';
import { alpha, estimateLines, fitText, h, isLight, parseColor } from '../dist/templates.js';

describe('fonts', () => {
  it('knows which characters Inter can draw', () => {
    for (const ch of ['A', 'é', 'Ж', 'Ω', 'ệ', '€', '—']) assert.equal(isCovered(ch.codePointAt(0)), true, ch);
    for (const ch of ['日', 'ع', 'א', 'क', '🚀']) assert.equal(isCovered(ch.codePointAt(0)), false, ch);
  });

  it('removes emoji and characters without a glyph, and collapses spaces', () => {
    assert.deepEqual(cleanText('Hi 👋🏽  there\n日本 ok'), { text: 'Hi there ok', removed: ['👋', '日', '本'] });
    assert.deepEqual(cleanText('Flag 🇫🇷!'), { text: 'Flag !', removed: ['🇫', '🇷'] });
    assert.equal(cleanText('© ® ™ stay').text, '© ® ™ stay');
    assert.equal(cleanText('keep 👋 日本', { keepEmoji: true, keepUnknown: true }).text, 'keep 👋 日本');
    assert.equal(cleanText('tab\there\u0007bell').text, 'tab here bell');
  });

  it('lists unsupported characters without emoji', () => {
    assert.deepEqual(unsupportedCharacters('Hello 🚀 العربية'), ['ا', 'ل', 'ع', 'ر', 'ب', 'ي', 'ة']);
    assert.deepEqual(unsupportedCharacters('Plain Latin, Кириллица'), []);
  });

  it('spots emoji parts', () => {
    assert.equal(isEmojiPart('🚀'), true);
    assert.equal(isEmojiPart(String.fromCodePoint(0x200d)), true);
    assert.equal(isEmojiPart('©'), false);
    assert.equal(isEmojiPart('a'), false);
  });

  it('builds Twemoji file names', () => {
    assert.equal(twemojiCode('🚀'), '1f680');
    assert.equal(twemojiCode('❤️'), '2764');
    assert.equal(twemojiCode('👨‍👩‍👧'), '1f468-200d-1f469-200d-1f467');
  });
});

describe('template helpers', () => {
  it('parses colors and adds transparency', () => {
    assert.deepEqual(parseColor('#fff'), [255, 255, 255]);
    assert.deepEqual(parseColor('#4f46e5'), [79, 70, 229]);
    assert.deepEqual(parseColor('#4f46e580'), [79, 70, 229]);
    assert.deepEqual(parseColor('rgb(1, 2, 3)'), [1, 2, 3]);
    assert.equal(parseColor('tomato'), undefined);
    assert.equal(alpha('#000', 0.5), 'rgba(0, 0, 0, 0.5)');
    assert.equal(alpha('tomato', 0.5), 'tomato');
  });

  it('tells light from dark colors', () => {
    assert.equal(isLight('#ffffff'), true);
    assert.equal(isLight('#facc15'), true);
    assert.equal(isLight('#0f172a'), false);
    assert.equal(isLight('#4f46e5'), false);
    assert.equal(isLight('tomato'), true);
  });

  it('estimates lines and picks a font size that fits', () => {
    assert.equal(estimateLines('Short', 72, 1000), 1);
    assert.equal(estimateLines('', 72, 1000), 1);
    assert.ok(estimateLines('word '.repeat(50), 72, 1000) > 3);
    assert.ok(estimateLines('x'.repeat(100), 72, 1000) >= 4, 'very long words wrap anywhere');
    assert.ok(estimateLines('日本語'.repeat(20), 72, 1000) >= 4);
    assert.deepEqual(fitText('Short', { maxWidth: 1000, maxLines: 3, max: 76, min: 40 }), { fontSize: 76, lines: 1 });
    const long = fitText('A fairly long title that will need a smaller font size to fit', {
      maxWidth: 1000,
      maxLines: 2,
      max: 76,
      min: 40,
    });
    assert.ok(long.fontSize < 76 && long.fontSize >= 40 && long.lines <= 2);
    assert.deepEqual(fitText('word '.repeat(100), { maxWidth: 1000, maxLines: 3, max: 76, min: 40 }), {
      fontSize: 40,
      lines: 3,
    });
    const short = fitText('Two words', { maxWidth: 1000, maxLines: 3, max: 76, min: 40, maxHeight: 50 });
    assert.ok(short.fontSize < 50);
  });

  it('builds elements and drops empty children', () => {
    assert.deepEqual(h('div', { color: 'red' }, 'a', null, false, undefined), {
      type: 'div',
      props: { style: { boxSizing: 'border-box', color: 'red' }, children: 'a' },
    });
    assert.deepEqual(h('div', {}, 'a', 'b').props.children, ['a', 'b']);
  });
});
