import {
  blockCollapsed,
  bypassVerified,
  contentFirst,
  continueInDocumentOrder,
  detectSkipLinkMissing,
  isBlockToggleCandidate,
  landmarkAfterBlock,
  leadingBlockLength,
  MAX_GAP_CHARS,
  MIN_REPEATED_STOPS,
  skipLinkMissingRule,
  tabPresses,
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

describe('landmarkAfterBlock', () => {
  // Document-order positions: a header and menu with six stops at 10, 12, ... 20.
  const menu = [10, 12, 14, 16, 18, 20].map((at) => ({ at, inNav: true }));

  it('counts a main that starts after the menu', () => {
    expect(landmarkAfterBlock(menu, { start: 25, end: 60 })).toBe(true);
  });

  it('does not count a main that holds the header and menu', () => {
    expect(landmarkAfterBlock(menu, { start: 2, end: 60 })).toBe(false);
    expect(landmarkAfterBlock(menu, { start: 10, end: 60 })).toBe(false);
  });

  it('counts a main that comes before the menu: the content is placed first', () => {
    expect(landmarkAfterBlock(menu, { start: 1, end: 8 })).toBe(true);
  });

  it('counts a main that starts inside the menu only when few of its stops are left inside', () => {
    // Starts after four of the six stops: two left, fewer than MIN_REPEATED_STOPS.
    expect(landmarkAfterBlock(menu, { start: 17, end: 60 })).toBe(true);
    // Starts after the first stop: five menu stops are still in front of the content.
    expect(landmarkAfterBlock(menu, { start: 11, end: 60 })).toBe(false);
    expect(MIN_REPEATED_STOPS).toBe(5);
  });

  it('counts a main whose first links are its own content, not a menu', () => {
    // An index page: <main><h1>…</h1><ul> eight links </ul></main>, no navigation markup.
    const list = [10, 12, 14, 16, 18, 20, 22, 24].map((at) => ({ at, inNav: false }));
    expect(landmarkAfterBlock(list, { start: 2, end: 60 })).toBe(true);
    // The menu outside main, then the content's links packed after it: main still counts.
    const mixed = [...menu, { at: 30, inNav: false }, { at: 32, inNav: false }];
    expect(landmarkAfterBlock(mixed, { start: 25, end: 60 })).toBe(true);
  });

  it('leaves out stops with no position and counts any main when there is no block', () => {
    expect(landmarkAfterBlock([{ at: -1, inNav: true }], { start: 0, end: 5 })).toBe(true);
    expect(landmarkAfterBlock([], { start: 0, end: 5 })).toBe(true);
  });
});

describe('contentFirst', () => {
  it('passes a page whose content text comes before the first Tab stop', () => {
    expect(contentFirst({ leadTextChars: 119, firstStopInNav: false })).toBe(true);
  });

  it('does not pass a short tagline or date before the menu', () => {
    expect(contentFirst({ leadTextChars: 40, firstStopInNav: false })).toBe(false);
    expect(contentFirst({ leadTextChars: MAX_GAP_CHARS, firstStopInNav: false })).toBe(false);
  });

  it('does not pass when the first Tab stop is a navigation link', () => {
    expect(contentFirst({ leadTextChars: 300, firstStopInNav: true })).toBe(false);
  });
});

describe('isBlockToggleCandidate', () => {
  const base = { name: '', pressable: true, expanded: null, controlsBlock: false };

  it('takes a control that names the block it hides or toggles (SCR28)', () => {
    expect(isBlockToggleCandidate({ ...base, name: 'Toggle table of content' })).toBe(true);
    expect(isBlockToggleCandidate({ ...base, name: 'Hide table of contents' })).toBe(true);
    expect(isBlockToggleCandidate({ ...base, name: 'Hide menu' })).toBe(true);
    expect(isBlockToggleCandidate({ ...base, name: 'Collapse navigation' })).toBe(true);
  });

  it('takes a control that toggles the repeated content (ACT 3e12e1 passed examples 2 and 4)', () => {
    expect(isBlockToggleCandidate({ ...base, name: 'Toggle repeated content' })).toBe(true);
    expect(isBlockToggleCandidate({ ...base, name: 'Hide repeated blocks' })).toBe(true);
    // Content that isn't the repeated block is not what SCR28 hides.
    expect(isBlockToggleCandidate({ ...base, name: 'Toggle extra content' })).toBe(false);
    expect(isBlockToggleCandidate({ ...base, name: 'Hide content' })).toBe(false);
  });

  it('takes an expanded control that names a menu, or one that controls the block', () => {
    expect(isBlockToggleCandidate({ ...base, name: 'Menu', expanded: 'true' })).toBe(true);
    expect(isBlockToggleCandidate({ ...base, name: '☰', controlsBlock: true })).toBe(true);
  });

  it('leaves alone controls that would open something, or say nothing about a menu', () => {
    expect(isBlockToggleCandidate({ ...base, name: 'Menu', expanded: 'false' })).toBe(false);
    expect(
      isBlockToggleCandidate({ ...base, name: 'Menu', expanded: 'false', controlsBlock: true }),
    ).toBe(false);
    expect(isBlockToggleCandidate({ ...base, name: 'Menu' })).toBe(false);
    expect(isBlockToggleCandidate({ ...base, name: 'Hide this notice' })).toBe(false);
    expect(isBlockToggleCandidate({ ...base, name: 'Sign in' })).toBe(false);
  });

  it('leaves alone controls it is not safe to press', () => {
    expect(isBlockToggleCandidate({ ...base, name: 'Hide menu', pressable: false })).toBe(false);
  });

  it('stays fast on a long adversarial name', () => {
    const name = 'toggle '.repeat(50_000) + 'x';
    const t = Date.now();
    expect(isBlockToggleCandidate({ ...base, name })).toBe(false);
    expect(Date.now() - t).toBeLessThan(200);
  });
});

describe('blockCollapsed', () => {
  const block = ['#a', '#b', '#c'];

  it('is true when every stop of the block left the Tab order', () => {
    expect(blockCollapsed(block, ['#toggle', '#content-link'])).toBe(true);
  });

  it('is false when any stop of the block is still a Tab stop', () => {
    // A toggle that only flips aria-expanded, or hides the links from sight only.
    expect(blockCollapsed(block, ['#toggle', '#a', '#b', '#c'])).toBe(false);
    expect(blockCollapsed(block, ['#toggle', '#c'])).toBe(false);
  });

  it('is false for an empty block', () => {
    expect(blockCollapsed([], ['#toggle'])).toBe(false);
  });
});

describe('tabPresses', () => {
  it('counts one Tab per stop without skip links', () => {
    // Eight menu links (stops 0-7): the content's first stop is stop 8, nine presses away.
    expect(tabPresses(8, [])).toEqual({ withoutSkip: 9, withSkip: null, enter: 0 });
  });

  it('counts Tab to the skip link, Enter, and one Tab to where it lands', () => {
    // Skip link at stop 0 lands on stop 9: Tab, Enter, Tab.
    expect(tabPresses(9, [{ skipIndex: 0, landedAt: 9 }])).toEqual({
      withoutSkip: 10,
      withSkip: 2,
      enter: 1,
    });
  });

  it('adds the stops left after the landing and each further skip link', () => {
    // Skip link at stop 0 lands on stop 3 (an app's own skip link at 4), which lands on 12; two
    // stops of a short menu are left before the content at 14.
    expect(
      tabPresses(14, [
        { skipIndex: 0, landedAt: 3 },
        { skipIndex: 4, landedAt: 12 },
      ]),
    ).toEqual({ withoutSkip: 15, withSkip: 2 + 2 + 2, enter: 2 });
  });
});
