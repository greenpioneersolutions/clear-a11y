import {
  bypassVerified,
  continueInDocumentOrder,
  detectSkipLinkMissing,
  leadingBlockLength,
  MAX_GAP_CHARS,
  MIN_REPEATED_STOPS,
  skipLinkMissingRule,
} from './skip-link-missing.js';

const page = { hasSkipLink: false, hasMainLandmark: false, hasHeadings: false, leadingNavStops: 8 };

describe('keyboard/skip-link-missing', () => {
  it('has rule metadata', () => {
    expect(skipLinkMissingRule.id).toBe('keyboard/skip-link-missing');
    expect(skipLinkMissingRule.wcag).toEqual(['2.4.1']);
    expect(skipLinkMissingRule.tier).toBe('needs-review');
  });

  it('detects the barrier: long navigation, no skip link, no landmarks, no headings', () => {
    expect(detectSkipLinkMissing(page)).toBe(true);
  });

  it('does not flag pages with a skip link, a main landmark or headings', () => {
    expect(detectSkipLinkMissing({ ...page, hasSkipLink: true })).toBe(false);
    expect(detectSkipLinkMissing({ ...page, hasMainLandmark: true })).toBe(false);
    expect(detectSkipLinkMissing({ ...page, hasHeadings: true })).toBe(false);
  });

  it('does not flag short navigation', () => {
    expect(detectSkipLinkMissing({ ...page, leadingNavStops: 3 })).toBe(false);
  });
});

describe('leadingBlockLength', () => {
  const nav = { inNav: true, linkLike: true, gapChars: 0 };
  const link = (gapChars: number | null) => ({ inNav: false, linkLike: true, gapChars });

  it('counts stops inside navigation markup', () => {
    expect(leadingBlockLength([nav, nav, nav])).toBe(3);
  });

  it('counts links packed together without navigation markup (table or div layouts)', () => {
    expect(leadingBlockLength([link(null), link(0), link(4), link(12), link(0), link(0)])).toBe(6);
  });

  it('ends the block at a stop with sentences of text before it', () => {
    expect(leadingBlockLength([link(0), link(0), link(MAX_GAP_CHARS + 1), link(0)])).toBe(2);
  });

  it('ends the block at a stop that comes earlier in the document than the previous one', () => {
    expect(leadingBlockLength([link(0), link(0), link(null), link(0)])).toBe(2);
  });

  it('ends the block at a form field or button outside navigation markup', () => {
    const field = { inNav: false, linkLike: false, gapChars: 0 };
    expect(leadingBlockLength([link(0), link(0), field, link(0)])).toBe(2);
    expect(leadingBlockLength([field, link(0)])).toBe(0);
  });

  it('keeps form fields that sit inside navigation markup (a search box in the header)', () => {
    expect(leadingBlockLength([nav, { inNav: true, linkLike: false, gapChars: 80 }, nav])).toBe(3);
  });

  it('flags a packed block of five or more with nothing to jump past it', () => {
    const facts = [link(0), link(0), link(0), link(0), link(0)];
    expect(detectSkipLinkMissing({ ...page, leadingNavStops: leadingBlockLength(facts) })).toBe(
      true,
    );
  });
});

describe('bypassVerified', () => {
  it('needs a working skip link that leaves no navigation block to Tab through', () => {
    expect(bypassVerified({ workingSkipLinks: 1, leadingNavStopsAfter: 0 })).toBe(true);
    expect(bypassVerified({ workingSkipLinks: 2, leadingNavStopsAfter: 4 })).toBe(true);
  });

  it('is not verified when the skip link lands before another block', () => {
    expect(bypassVerified({ workingSkipLinks: 1, leadingNavStopsAfter: MIN_REPEATED_STOPS })).toBe(
      false,
    );
  });

  it('is not verified without a skip link the engine operated (landmarks and headings alone)', () => {
    expect(bypassVerified({ workingSkipLinks: 0, leadingNavStopsAfter: 0 })).toBe(false);
  });
});

describe('continueInDocumentOrder', () => {
  const tabbable = ['#skip', '#logo', '#menu-1', '#menu-2', '#menu-3', '#story'];

  it('returns the tabbable elements after the last walked stop', () => {
    expect(continueInDocumentOrder(['#skip', '#logo'], tabbable)).toEqual([
      '#menu-1',
      '#menu-2',
      '#menu-3',
      '#story',
    ]);
  });

  it('leaves out stops the walk already visited', () => {
    expect(continueInDocumentOrder(['#skip', '#menu-3', '#logo'], tabbable)).toEqual([
      '#menu-1',
      '#menu-2',
      '#story',
    ]);
  });

  it('returns nothing when the last stop is not a light-DOM tabbable element, or nothing was walked', () => {
    expect(continueInDocumentOrder(['#skip', 'my-widget >>> button'], tabbable)).toEqual([]);
    expect(continueInDocumentOrder([], tabbable)).toEqual([]);
  });
});
