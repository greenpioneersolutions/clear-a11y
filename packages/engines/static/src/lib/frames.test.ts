import { createFinding, type Finding } from '@clear-a11y/core';
import type { FrameInfo } from '../rules/frame-same-name-different-content.js';
import {
  FRAME_TITLE_UNIQUE,
  frameNameMismatchFindings,
  frameTitleUniqueSelectors,
  refineFrameFindings,
} from './frames.js';

const page = { url: 'http://localhost/', state: 'default', viewport: 'desktop' };

const frame = (selector: string, over: Partial<FrameInfo> = {}): FrameInfo => ({
  selector,
  name: 'Map',
  rendered: true,
  readable: true,
  url: 'http://localhost/shop-map.html',
  title: 'Map: our shop',
  text: '12 Market Street',
  src: 'http://localhost/shop-map.html',
  ...over,
});

const pickup = (selector: string, over: Partial<FrameInfo> = {}) =>
  frame(selector, {
    url: 'http://localhost/pickup-map.html',
    src: 'http://localhost/pickup-map.html',
    title: 'Map: pickup point',
    text: '4 Dock Road',
    ...over,
  });

const axe = (selector: string, ruleId = FRAME_TITLE_UNIQUE): Finding =>
  createFinding({
    ruleId,
    wcag: ['4.1.2'],
    tier: 'needs-review',
    confidence: 0.5,
    engine: 'engine-static',
    page,
    target: { selector },
    message: 'Frames must have a unique title attribute',
    evidence: {},
    question: 'Does this element meet "Frames must have a unique title attribute"?',
  });

const targets = (entries: Array<[string, number | null]>) => new Map(entries);

describe('refineFrameFindings', () => {
  it("drops axe's question when the frames show the same content", () => {
    const out = refineFrameFindings(
      [axe('#a'), axe('#b'), axe('#x', 'static/other')],
      {
        frames: [frame('#a'), frame('#b')],
        targets: targets([
          ['#a', 0],
          ['#b', 1],
        ]),
      },
      page,
    );
    expect(out.map((f) => f.ruleId)).toEqual(['static/other']);
  });

  it("reports frames with different content once, folding in axe's questions", () => {
    const out = refineFrameFindings(
      [axe('#a'), axe('#b')],
      {
        frames: [frame('#a'), pickup('#b')],
        targets: targets([
          ['#a', 0],
          ['#b', 1],
        ]),
      },
      page,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      ruleId: 'static/frame-same-name-different-content',
      tier: 'likely',
      target: { selector: '#a', name: 'Map' },
    });
    expect(out[0]!.evidence.data?.['alsoReportedBy']).toEqual([FRAME_TITLE_UNIQUE]);
    expect(out[0]!.message).toContain('"Map: pickup point"');
  });

  it('reports frames named by aria-label, which axe does not compare', () => {
    const out = refineFrameFindings(
      [],
      { frames: [frame('#a'), pickup('#b')], targets: targets([]) },
      page,
    );
    expect(out.map((f) => f.ruleId)).toEqual(['static/frame-same-name-different-content']);
    expect(out[0]!.evidence.data?.['alsoReportedBy']).toBeUndefined();
  });

  it('asks instead of reporting when the name reads as an advertising slot', () => {
    const out = refineFrameFindings(
      [],
      {
        frames: [frame('#a', { name: 'advertising' }), pickup('#b', { name: 'advertising' })],
        targets: targets([]),
      },
      page,
    );
    expect(out[0]).toMatchObject({ tier: 'needs-review' });
    expect(out[0]!.question).toBeTruthy();
  });

  it("drops axe's question when advert slots show adverts (ACT 4b1c6c Passed Example 8)", () => {
    const out = refineFrameFindings(
      [axe('#a'), axe('#b')],
      {
        frames: [
          frame('#a', { name: 'Advertisement', title: 'Advertisement: bike service' }),
          pickup('#b', { name: 'Advertisement', title: 'Advertisement: coffee' }),
        ],
        targets: targets([
          ['#a', 0],
          ['#b', 1],
        ]),
      },
      page,
    );
    expect(out).toEqual([]);
  });

  it("keeps axe's question when a frame could not be read or was not found", () => {
    const unreadable = pickup('#b', { readable: false, url: '', title: '', text: '' });
    const out = refineFrameFindings(
      [axe('#a'), axe('#b'), axe('#gone')],
      {
        frames: [frame('#a'), unreadable],
        targets: targets([
          ['#a', 0],
          ['#b', 1],
          ['#gone', null],
        ]),
      },
      page,
    );
    expect(out.map((f) => f.target.selector)).toEqual(['#a', '#b', '#gone']);
  });

  it('lists the selectors to look up once each', () => {
    expect(frameTitleUniqueSelectors([axe('#a'), axe('#a'), axe('#b', 'static/x')])).toEqual([
      '#a',
    ]);
  });
});

describe('frameNameMismatchFindings', () => {
  const gds = frame('body > main > iframe', {
    name: 'Facebook',
    url: 'http://localhost/example-pages/demo.html',
    src: 'http://localhost/example-pages/demo.html',
    title: 'Sandbox for testing fails',
    heading: 'Demo page',
    text: 'Demo page This is a basic page to use as a demo page for iframes and webchat etc',
  });

  it('asks about a frame whose name names something else (GDS "Facebook")', () => {
    const [f, ...rest] = frameNameMismatchFindings([gds], page);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'static/frame-name-mismatch',
      wcag: ['4.1.2'],
      tier: 'needs-review',
      target: { selector: 'body > main > iframe', role: 'iframe', name: 'Facebook' },
    });
    expect(f!.message).toContain('"Sandbox for testing fails"');
    expect(f!.message).toContain('"Demo page"');
    expect(f!.question).toMatch(/\?$/);
    expect(f!.evidence.data).toMatchObject({
      title: 'Sandbox for testing fails',
      heading: 'Demo page',
    });
  });

  it('leaves frames whose name matches, and frames that share a name, alone', () => {
    expect(frameNameMismatchFindings([frame('#a')], page)).toEqual([]);
    // Two frames named "Facebook": the shared name is frame-same-name-different-content's question.
    expect(frameNameMismatchFindings([gds, { ...gds, selector: '#second' }], page)).toEqual([]);
    // A hidden twin doesn't count as sharing the name.
    expect(
      frameNameMismatchFindings([gds, { ...gds, selector: '#hidden', rendered: false }], page),
    ).toHaveLength(1);
  });

  it('asks about five frames at most per page', () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      frame(`#f${i}`, { name: `Weather widget ${i}`, title: 'Opening hours', text: '' }),
    );
    expect(frameNameMismatchFindings(many, page)).toHaveLength(5);
  });
});
