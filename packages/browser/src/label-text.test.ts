import {
  clipPathHidesAll,
  clipRectHidesAll,
  isHiddenPiece,
  isIconFont,
  isIconPiece,
  renderedLabelText,
  stripTrailingHint,
  suggestName,
  type ClipBox,
  type LabelPiece,
} from './label-text.js';

/** A text node drawn at 16px in a text font, about 8px a character. */
const text = (
  t: string,
  extra: Partial<Extract<LabelPiece, { kind: 'text' }>> = {},
): LabelPiece => ({
  kind: 'text',
  from: 'node',
  text: t,
  width: t.length * 8,
  height: 20,
  fontSize: 16,
  fontFamily: 'system-ui, sans-serif',
  clips: [],
  ...extra,
});
const br: LabelPiece = { kind: 'break' };
const box = (c: Partial<ClipBox>): ClipBox => ({
  width: 100,
  height: 20,
  clipPath: 'none',
  clip: 'auto',
  overflow: 'visible',
  ...c,
});

describe('clipped text', () => {
  it('recognizes the visually hidden patterns', () => {
    expect(clipPathHidesAll('inset(50%)')).toBe(true);
    expect(clipPathHidesAll('inset(100%)')).toBe(true);
    expect(clipPathHidesAll('inset(10%)')).toBe(false);
    expect(clipPathHidesAll('none')).toBe(false);
    expect(clipPathHidesAll('circle(50% at 50% 50%)')).toBe(false);
    expect(clipRectHidesAll('rect(0px, 0px, 0px, 0px)')).toBe(true);
    expect(clipRectHidesAll('rect(1px, 1px, 1px, 1px)')).toBe(true);
    expect(clipRectHidesAll('rect(0px, 200px, 40px, 0px)')).toBe(false);
    expect(clipRectHidesAll('auto')).toBe(false);
  });

  it('drops text clipped away, under 2px, or moved off the page', () => {
    // ACT 2ee8b8 Passed Example 12: a 1px box with overflow hidden and clip-path inset(50%).
    const sr = box({ width: 1, height: 1, clipPath: 'inset(50%)', overflow: 'hidden' });
    expect(isHiddenPiece(text('gizmo', { clips: [sr] }))).toBe(true);
    expect(
      isHiddenPiece(text('gizmo', { clips: [box({ width: 1, height: 1, overflow: 'hidden' })] })),
    ).toBe(true);
    expect(
      isHiddenPiece(text('gizmo', { clips: [box({ clip: 'rect(0px, 0px, 0px, 0px)' })] })),
    ).toBe(true);
    expect(isHiddenPiece(text('gizmo', { width: 1 }))).toBe(true);
    expect(isHiddenPiece(text('gizmo', { offscreen: true }))).toBe(true);
    // A normal box that clips overflow (a truncated card title) still shows its text.
    expect(isHiddenPiece(text('gizmo', { clips: [box({ overflow: 'hidden' })] }))).toBe(false);
    expect(isHiddenPiece(text(' ', { width: 0 }))).toBe(false);
    expect(isHiddenPiece(br)).toBe(false);
  });
});

describe('icon-font text', () => {
  it('knows icon fonts by name', () => {
    expect(isIconFont('"Material Icons"')).toBe(true);
    expect(isIconFont('"Material Symbols Outlined", sans-serif')).toBe(true);
    expect(isIconFont('"Font Awesome 6 Free"')).toBe(true);
    expect(isIconFont('my-app-icons')).toBe(true);
    expect(isIconFont('system-ui, "Material Icons"')).toBe(false);
    expect(isIconFont('Lexicon, serif')).toBe(false);
  });

  it('treats a word in an icon font, or drawn about one em square, as an icon', () => {
    // ACT 2ee8b8 Passed Example 6: "search" drawn with Material Icons.
    expect(isIconPiece(text('search', { fontFamily: '"Material Icons"' }))).toBe(true);
    // The font loaded: the ligature is one 24px glyph at 24px.
    expect(isIconPiece(text('arrow_back', { width: 24, fontSize: 24 }))).toBe(true);
    expect(isIconPiece(text('search'))).toBe(false);
    // Short or narrow words can be that small in a text font.
    expect(isIconPiece(text('add', { width: 16 }))).toBe(false);
    expect(isIconPiece(text('fill', { width: 15 }))).toBe(false);
    // A button's value is text, whatever its font.
    expect(isIconPiece(text('search', { from: 'value', fontFamily: '"Material Icons"' }))).toBe(
      false,
    );
  });
});

describe('renderedLabelText', () => {
  it('joins the drawn text and keeps blocks on their own lines', () => {
    expect(renderedLabelText([text('Hello'), br, text('world')])).toBe('Hello\nworld');
    // ACT 2ee8b8 Passed Example 9: three inline letters.
    expect(renderedLabelText([text('A'), text('C'), text('T')])).toBe('ACT');
    expect(renderedLabelText([text('  compose   '), br, text(' email ')])).toBe('compose\nemail');
  });

  it('leaves out clipped text and icons', () => {
    const sr = box({ width: 1, height: 1, clipPath: 'inset(50%)', overflow: 'hidden' });
    expect(
      renderedLabelText([
        text('Download '),
        text('gizmo', { clips: [sr] }),
        text(' specification'),
      ]),
    ).toBe('Download specification');
    expect(
      renderedLabelText([text('search', { fontFamily: 'Material Icons' }), text('Find')]),
    ).toBe('Find');
    expect(renderedLabelText([text('search', { fontFamily: 'Material Icons' })])).toBe('');
  });

  it('reads CSS generated content, which has no measured box', () => {
    const before: LabelPiece = { kind: 'text', from: 'pseudo', text: 'Subscribe', fontSize: 16 };
    expect(renderedLabelText([before])).toBe('Subscribe');
  });
});

describe('stripTrailingHint', () => {
  it('drops a hint in parentheses at the end (ACT 2ee8b8, Passed Example 14)', () => {
    expect(stripTrailingHint('Search by date (YYYY-MM-DD)')).toBe('Search by date');
    expect(stripTrailingHint('Name (required)')).toBe('Name');
    expect(stripTrailingHint('Order (two) now')).toBe('Order (two) now');
    expect(stripTrailingHint('(optional)')).toBe('(optional)');
    expect(stripTrailingHint('Name (a) (b) ')).toBe('Name (a)');
    expect(stripTrailingHint('Name (a)b)')).toBe('Name (a)b)');
    expect(stripTrailingHint('Plain label  ')).toBe('Plain label');
  });

  it('runs in linear time on long runs of whitespace (no ReDoS on page text)', () => {
    const evil = [
      `a(${'\t'.repeat(100_000)}`,
      `a${' \t'.repeat(100_000)})`,
      `${'('.repeat(100_000)}x`,
    ];
    const start = performance.now();
    for (const s of evil) stripTrailingHint(s);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('suggestName', () => {
  it('starts the name with the visible text and keeps the extra words', () => {
    expect(suggestName('Search', 'Find products')).toBe('Search products');
    expect(suggestName('Read more', 'Learn more about pricing')).toBe('Read more about pricing');
  });

  it('puts the visible words back together when the name has them all', () => {
    expect(suggestName('Buy now', 'Buy this tent now')).toBe('Buy now');
    expect(suggestName('Download specification', 'Download the specification')).toBe(
      'Download specification',
    );
    expect(suggestName('Delete', 'Delete item 3 of 5')).toBe('Delete item 3 of 5');
  });

  it('falls back to the visible text when the words cannot be lined up', () => {
    expect(suggestName('ACT rules', 'WCAG')).toBe('ACT rules');
    expect(suggestName('Proof of 2×2=4', 'Proof of two multiplied by two is four')).toBe(
      'Proof of 2×2=4',
    );
    expect(suggestName('Search by date (YYYY-MM-DD)', 'Find by day')).toBe('Search by date');
    expect(suggestName('', 'Close')).toBe('Close');
  });
});
