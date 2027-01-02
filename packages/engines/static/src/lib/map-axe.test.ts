import type { AxeResults } from 'axe-core';
import {
  AXE_DISABLED_RULES,
  axeReason,
  axeTargetToSelector,
  inFrame,
  mapAxeResults,
  wcagFromTags,
} from './map-axe.js';

const page = { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' };

const rule = (
  id: string,
  tags: string[],
  nodes: Array<{ target: string[]; html: string; failureSummary?: string }>,
) => ({
  id,
  impact: 'serious' as const,
  tags,
  description: `${id} description`,
  help: `${id} help`,
  helpUrl: `https://dequeuniversity.com/rules/axe/4.14/${id}`,
  nodes: nodes.map((n) => ({ ...n, impact: 'serious' as const, any: [], all: [], none: [] })),
});

describe('mapAxeResults', () => {
  it('maps violations to violation findings with WCAG SCs from tags', () => {
    const results = {
      violations: [
        rule(
          'image-alt',
          ['cat.text-alternatives', 'wcag2a', 'wcag111'],
          [
            {
              target: ['#hero'],
              html: '<img id="hero">',
              failureSummary: 'Fix any of the following:\n  Element does not have an alt attribute',
            },
          ],
        ),
      ],
      incomplete: [],
    } as unknown as AxeResults;
    const [f] = mapAxeResults(results, page);
    expect(f).toMatchObject({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      engine: 'engine-static',
      target: { selector: '#hero' },
      message: 'image-alt help: Element does not have an alt attribute',
      evidence: { html: '<img id="hero">', data: { axeRule: 'image-alt', impact: 'serious' } },
    });
    expect(f?.fix).toContain('https://dequeuniversity.com/rules/axe/4.14/image-alt');
  });

  it('maps incomplete results to needs-review with a yes/no question', () => {
    const results = {
      violations: [],
      incomplete: [
        rule('color-contrast', ['wcag2aa', 'wcag143'], [{ target: ['#hero-title'], html: '<h1>' }]),
      ],
    } as unknown as AxeResults;
    const [f] = mapAxeResults(results, page);
    expect(f?.tier).toBe('needs-review');
    expect(f?.question).toMatch(/4\.5:1/);
  });

  it("keeps axe's reason for a question, and none for a violation", () => {
    const contrast = rule(
      'color-contrast',
      ['wcag2aa', 'wcag143'],
      [{ target: ['#stores > li'], html: '<li>' }],
    );
    contrast.nodes[0]!.any = [
      { id: 'color-contrast', data: { messageKey: 'bgOverlap', fgColor: '#1a1a1a' } },
    ] as never;
    const results = { violations: [], incomplete: [contrast] } as unknown as AxeResults;
    expect(mapAxeResults(results, page)[0]?.evidence.data).toMatchObject({
      axeRule: 'color-contrast',
      axeReason: 'bgOverlap',
    });
    const asViolation = { violations: [contrast], incomplete: [] } as unknown as AxeResults;
    expect(mapAxeResults(asViolation, page)[0]?.evidence.data).not.toHaveProperty('axeReason');
  });

  it('suggests the nearest passing color for a contrast violation, and none for a question', () => {
    const contrast = rule(
      'color-contrast',
      ['wcag2aa', 'wcag143'],
      [{ target: ['.note'], html: '<p class="note">' }],
    );
    contrast.nodes[0]!.any = [
      {
        id: 'color-contrast',
        data: {
          fgColor: '#777777',
          bgColor: '#ffffff',
          contrastRatio: 4.48,
          fontSize: '12.0pt (16px)',
          fontWeight: 'normal',
          messageKey: null,
          expectedContrastRatio: '4.5:1',
        },
      },
    ] as never;
    const asViolation = { violations: [contrast], incomplete: [] } as unknown as AxeResults;
    const [f] = mapAxeResults(asViolation, page);
    expect(f?.tier).toBe('violation');
    expect(f?.fix).toMatch(/^Change the text color .* is #767676, darker: 4\.54:1\. /);
    expect(f?.fix).toContain('https://dequeuniversity.com/rules/axe/4.14/color-contrast');
    expect(f?.evidence.data).toMatchObject({
      axeRule: 'color-contrast',
      suggestedColor: '#767676',
      suggestedRatio: 4.54,
    });

    const asQuestion = { violations: [], incomplete: [contrast] } as unknown as AxeResults;
    const [q] = mapAxeResults(asQuestion, page);
    expect(q?.fix).toBe(
      'color-contrast description See https://dequeuniversity.com/rules/axe/4.14/color-contrast',
    );
    expect(q?.evidence.data).not.toHaveProperty('suggestedColor');
    // The suggestion doesn't change what identifies the finding.
    expect(q?.id).toBe(f?.id);
  });

  it('gives other rules no suggestion', () => {
    const other = rule(
      'link-in-text-block',
      ['wcag2a', 'wcag141'],
      [{ target: ['a'], html: '<a>' }],
    );
    other.nodes[0]!.any = [
      {
        id: 'link-in-text-block',
        data: { fgColor: '#777777', bgColor: '#ffffff', expectedContrastRatio: '4.5:1' },
      },
    ] as never;
    const [f] = mapAxeResults(
      { violations: [other], incomplete: [] } as unknown as AxeResults,
      page,
    );
    expect(f?.evidence.data).not.toHaveProperty('suggestedColor');
  });

  it('reads the reason from any check list, and skips checks without one', () => {
    expect(
      axeReason({
        any: [],
        all: [{ id: 'aria-valid-attr-value', data: { messageKey: 'controlsWithinPopup' } }],
        none: [],
      } as never),
    ).toBe('controlsWithinPopup');
    expect(
      axeReason({ any: [{ id: 'x', data: ['aria-x="y"'] }], all: [], none: [] } as never),
    ).toBe(undefined);
    expect(axeReason({ any: [{ id: 'x', data: null }], all: [], none: [] } as never)).toBe(
      undefined,
    );
  });

  it("drops bypass results on a frame's own document and keeps the top document's", () => {
    const results = {
      violations: [],
      incomplete: [
        rule(
          'bypass',
          ['cat.keyboard', 'wcag2a', 'wcag241'],
          [
            { target: ['html'], html: '<html lang="en">' },
            { target: ['#map-frame', 'html'], html: '<html lang="en">' },
          ],
        ),
      ],
    } as unknown as AxeResults;
    const out = mapAxeResults(results, page);
    expect(out.map((f) => f.target.selector)).toEqual(['html']);
  });

  it('keeps other results inside frames, with the frame path in the selector', () => {
    const results = {
      violations: [
        rule(
          'image-alt',
          ['cat.text-alternatives', 'wcag2a', 'wcag111'],
          [{ target: ['#gallery-frame', 'img'], html: '<img src="side.svg">' }],
        ),
      ],
      incomplete: [],
    } as unknown as AxeResults;
    expect(mapAxeResults(results, page)[0]?.target.selector).toBe('#gallery-frame >>> img');
  });

  it('drops rules without WCAG success criteria', () => {
    const results = {
      violations: [rule('region', ['best-practice'], [{ target: ['p'], html: '<p>' }])],
      incomplete: [],
    } as unknown as AxeResults;
    expect(mapAxeResults(results, page)).toEqual([]);
  });
});

describe('helpers', () => {
  it('flattens shadow and frame targets', () => {
    expect(axeTargetToSelector(['iframe', ['my-el', 'button']] as never)).toBe(
      'iframe >>> my-el >>> button',
    );
  });

  it('tells frame targets from shadow-root targets', () => {
    expect(inFrame(['#hero'])).toBe(false);
    expect(inFrame([['my-card', 'img']] as unknown as string[])).toBe(false);
    expect(inFrame(['#gallery-frame', 'img'])).toBe(true);
    expect(inFrame(['#outer', ['my-card', 'img']] as unknown as string[])).toBe(true);
  });

  it('turns off frame-focusable-content (engine-keyboard checks that failure)', () => {
    expect(AXE_DISABLED_RULES).toEqual(['frame-focusable-content']);
  });

  it('dedupes SCs', () => {
    expect(wcagFromTags(['wcag2a', 'wcag412', 'wcag412', 'wcag131'])).toEqual(['4.1.2', '1.3.1']);
  });
});
