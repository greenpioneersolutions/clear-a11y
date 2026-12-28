import { allInsideContent, anyShowing, loopHeldByOpenedContent } from './opened-content.js';

describe('loopHeldByOpenedContent', () => {
  it('is true when the loop sat in the opened content and Escape closed it', () => {
    expect(
      loopHeldByOpenedContent({ inContent: true, escapedAfterEscape: true, showingAfter: false }),
    ).toBe(true);
  });

  it('is false when the loop reached outside the content the state opened', () => {
    expect(
      loopHeldByOpenedContent({ inContent: false, escapedAfterEscape: true, showingAfter: false }),
    ).toBe(false);
  });

  it('is false when Escape did not let Tab leave the loop', () => {
    expect(
      loopHeldByOpenedContent({ inContent: true, escapedAfterEscape: false, showingAfter: false }),
    ).toBe(false);
  });

  it('is false when the content still shows after Escape (focus left it some other way)', () => {
    expect(
      loopHeldByOpenedContent({ inContent: true, escapedAfterEscape: true, showingAfter: true }),
    ).toBe(false);
  });
});

describe('in-page reads for a loop in opened content', () => {
  // A stand-in for the page: a tree of named elements, some hidden.
  type Node = { id: string; parent?: Node; hidden?: boolean };
  const panel: Node = { id: '#panel' };
  const close: Node = { id: '#close', parent: panel };
  const save: Node = { id: '#save', parent: panel };
  const other: Node = { id: '#other' };
  const hiddenPanel: Node = { id: '#hidden-panel', hidden: true };
  const inHidden: Node = { id: '#in-hidden', parent: hiddenPanel };
  const all = [panel, close, save, other, hiddenPanel, inHidden];
  const el = (n: Node) => ({
    node: n,
    contains: (o: { node: Node }) => {
      for (let p: Node | undefined = o.node; p; p = p.parent) if (p === n) return true;
      return false;
    },
  });
  const els = new Map(all.map((n) => [n.id, el(n)]));
  const withPage = <T>(fn: () => T): T => {
    const g = globalThis as { window?: unknown };
    const before = g.window;
    g.window = {
      __clearA11y: {
        query: (s: string) => els.get(s) ?? null,
        isVisible: (e: { node: Node }) => {
          for (let p: Node | undefined = e.node; p; p = p.parent) if (p.hidden) return false;
          return true;
        },
      },
    };
    try {
      return fn();
    } finally {
      g.window = before;
    }
  };

  it('finds every loop member inside a showing root', () => {
    expect(
      withPage(() => allInsideContent({ members: ['#close', '#save'], roots: ['#panel'] })),
    ).toBe(true);
  });

  it('is false when one member is outside the roots, missing, or the root is hidden', () => {
    expect(
      withPage(() => allInsideContent({ members: ['#close', '#other'], roots: ['#panel'] })),
    ).toBe(false);
    expect(
      withPage(() => allInsideContent({ members: ['#close', '#gone'], roots: ['#panel'] })),
    ).toBe(false);
    expect(
      withPage(() => allInsideContent({ members: ['#in-hidden'], roots: ['#hidden-panel'] })),
    ).toBe(false);
  });

  it('is false for no members or no roots', () => {
    expect(withPage(() => allInsideContent({ members: [], roots: ['#panel'] }))).toBe(false);
    expect(withPage(() => allInsideContent({ members: ['#close'], roots: [] }))).toBe(false);
  });

  it('tells whether any element still shows', () => {
    expect(withPage(() => anyShowing(['#in-hidden', '#close']))).toBe(true);
    expect(withPage(() => anyShowing(['#in-hidden', '#gone']))).toBe(false);
  });
});
