import { classifyNewClips, type ClipMeasure } from './clipping.js';
import {
  confirmGeneratedClips,
  paragraphBlocks,
  widenedTier,
  type ParagraphCandidate,
} from './spacing-coverage.js';

const block = (id: number, over: Partial<ParagraphCandidate> = {}): ParagraphCandidate => ({
  id,
  tag: 'div',
  parent: 100,
  lines: 2,
  blockFlow: true,
  excluded: false,
  marginBottom: 0,
  fontSize: 16,
  ...over,
});

const m = (
  id: number,
  clientHeight: number,
  scrollHeight: number,
  extra: Partial<ClipMeasure> = {},
): ClipMeasure => ({
  id,
  selector: `#e${id}`,
  clientWidth: 200,
  clientHeight,
  scrollWidth: 200,
  scrollHeight,
  ...extra,
});

describe('paragraphBlocks (#212 item 5)', () => {
  it('picks sibling blocks of the same tag that wrap onto two or more lines', () => {
    expect(paragraphBlocks([block(1), block(2), block(3, { lines: 4 })])).toEqual([1, 2, 3]);
  });

  it('leaves out a block with no qualifying sibling of the same tag', () => {
    expect(paragraphBlocks([block(1)])).toEqual([]);
    // A sibling with another tag doesn't count.
    expect(paragraphBlocks([block(1), block(2, { tag: 'li' })])).toEqual([]);
    // Neither does a same-tag block under another parent.
    expect(paragraphBlocks([block(1), block(2, { parent: 200 })])).toEqual([]);
  });

  it('leaves out one-line blocks, and a one-line sibling does not make a group', () => {
    expect(paragraphBlocks([block(1, { lines: 1 }), block(2, { lines: 1 })])).toEqual([]);
    expect(paragraphBlocks([block(1), block(2, { lines: 1 })])).toEqual([]);
  });

  it('leaves out blocks in flex or grid layouts, with block children, or inside widgets and code', () => {
    expect(
      paragraphBlocks([block(1, { blockFlow: false }), block(2, { blockFlow: false })]),
    ).toEqual([]);
    expect(paragraphBlocks([block(1, { excluded: true }), block(2, { excluded: true })])).toEqual(
      [],
    );
  });

  it('leaves out blocks whose bottom margin is already 2em', () => {
    expect(
      paragraphBlocks([block(1, { marginBottom: 32 }), block(2, { marginBottom: 31.8 })]),
    ).toEqual([]);
    expect(
      paragraphBlocks([block(1, { marginBottom: 16 }), block(2, { marginBottom: 8 })]),
    ).toEqual([1, 2]);
  });

  it('works for list items and skips a block with no font size', () => {
    expect(paragraphBlocks([block(1, { tag: 'li' }), block(2, { tag: 'li' })])).toEqual([1, 2]);
    expect(paragraphBlocks([block(1, { fontSize: 0 }), block(2, { fontSize: 0 })])).toEqual([]);
  });

  it('keeps to the cap', () => {
    const many = Array.from({ length: 50 }, (_, i) => block(i + 1));
    expect(paragraphBlocks(many, 10)).toHaveLength(10);
  });
});

describe('widenedTier', () => {
  it('never gives violation: a cut is likely, a clean truncation needs review', () => {
    expect(widenedTier({ tier: 'violation', truncated: false })).toBe('likely');
    expect(widenedTier({ tier: 'needs-review', truncated: true })).toBe('needs-review');
  });
});

describe('confirmGeneratedClips', () => {
  const clips = classifyNewClips([m(1, 40, 40), m(2, 40, 40)], [m(1, 40, 64), m(2, 40, 64)], {
    cutTier: 'likely',
  });

  it('keeps a box that hides nothing new once its generated text is turned off', () => {
    const kept = confirmGeneratedClips(clips, [m(1, 40, 40), m(2, 40, 64)]);
    expect(kept.map((c) => c.after.id)).toEqual([1]);
    expect(kept[0]?.tier).toBe('likely');
  });

  it('allows the rounding tolerance', () => {
    expect(confirmGeneratedClips(clips, [m(1, 40, 42)]).map((c) => c.after.id)).toEqual([1]);
    expect(confirmGeneratedClips(clips, [m(1, 40, 45)])).toEqual([]);
  });

  it('drops a box that is gone when measured again', () => {
    expect(confirmGeneratedClips(clips, [])).toEqual([]);
  });

  it('checks every axis that grew', () => {
    const both = classifyNewClips(
      [m(3, 40, 40)],
      [m(3, 40, 64, { clientWidth: 100, scrollWidth: 140 })],
      { cutTier: 'likely' },
    );
    // Generated text off: the height is back, but the width still overflows.
    expect(
      confirmGeneratedClips(both, [m(3, 40, 40, { clientWidth: 100, scrollWidth: 140 })]),
    ).toEqual([]);
    expect(
      confirmGeneratedClips(both, [m(3, 40, 40, { clientWidth: 100, scrollWidth: 100 })]),
    ).toHaveLength(1);
  });

  it('compares with what the box already hid before the spacing', () => {
    const already = classifyNewClips([m(4, 40, 50)], [m(4, 40, 80)], { cutTier: 'likely' });
    expect(confirmGeneratedClips(already, [m(4, 40, 50)])).toHaveLength(1);
    expect(confirmGeneratedClips(already, [m(4, 40, 70)])).toEqual([]);
  });
});
