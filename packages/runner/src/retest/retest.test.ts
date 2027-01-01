import { createFinding, decideRetestStatus } from '@clear-a11y/core';
import { isIdSelector, normalizeName } from './locate.js';
import {
  APP_RETEST_MESSAGE,
  isAppScanResult,
  pageViewsToReopen,
  previousUsedDarkScheme,
  retest,
  retestEngineFacts,
  splitManual,
  viewportByName,
  type RetestOptions,
} from './retest.js';
import { parseReviewExport } from './review.js';
import { decideClickFix, type ClickFixProbe } from './verifiers.js';

const probe = (over: Partial<ClickFixProbe> = {}): ClickFixProbe => ({
  native: true,
  focusable: true,
  role: 'button',
  click: true,
  enter: true,
  space: true,
  ...over,
});

describe('decideClickFix', () => {
  it('is the recommended fix for a working native button', () => {
    const v = decideClickFix(probe());
    expect(v.outcome).toBe('recommended');
    expect(v.checks.every((c) => c.passed)).toBe(true);
  });

  it('is a different fix when tabindex, role and key handlers work', () => {
    const v = decideClickFix(probe({ native: false }));
    expect(v.outcome).toBe('alternative');
    expect(v.note).toMatch(/role="button"/);
  });

  it('is unfixed when Enter does nothing but clicking does', () => {
    const v = decideClickFix(probe({ native: false, enter: false, space: false }));
    expect(v.outcome).toBe('unfixed');
    expect(v.checks.find((c) => c.id === 'enter')).toMatchObject({ passed: false });
  });

  it('is unfixed when the element is not focusable or exposes no control role', () => {
    expect(decideClickFix(probe({ focusable: false })).outcome).toBe('unfixed');
    expect(decideClickFix(probe({ native: false, role: 'generic' })).outcome).toBe('unfixed');
  });

  it('cannot decide when nothing observable happens on click or key', () => {
    const v = decideClickFix(probe({ native: false, click: false, enter: false, space: false }));
    expect(v.outcome).toBe('inconclusive');
    expect(v.checks.find((c) => c.id === 'space')?.passed).toBeNull();
  });

  it('does not expect Space to activate links', () => {
    const v = decideClickFix(probe({ role: 'link', space: false }));
    expect(v.outcome).toBe('recommended');
    expect(v.checks.some((c) => c.id === 'space')).toBe(false);
  });
});

describe('retestEngineFacts', () => {
  const f = createFinding({
    ruleId: 'widgets/tabs-arrow-keys',
    wcag: ['2.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-widgets',
    page: { url: 'http://localhost/tabs.html' },
    target: { selector: '#tabs' },
    message: 'Arrow keys do not move between tabs.',
  });
  const view = {
    url: 'http://localhost/tabs.html',
    state: 'default',
    viewport: 'desktop',
    engine: 'engine-widgets',
  };
  const ran = ['engine-static', 'engine-widgets'];
  // Nothing else stands in the way: the rule no longer fires and the element can't be looked up.
  const base = {
    stateReached: true,
    locatedBy: 'none' as const,
    relocationUnavailable: true,
    sameRule: [],
    otherRules: [],
  };

  it('ran when the engine ran and finished on the page view', () => {
    expect(retestEngineFacts(f, ran, { errors: [] })).toEqual({ engineRan: true });
    // A gap on another page view or for another engine does not count.
    const elsewhere = {
      ...view,
      url: 'http://localhost/other.html',
      reason: 'time-budget' as const,
    };
    const other = { ...view, engine: 'engine-at', reason: 'time-budget' as const };
    expect(retestEngineFacts(f, ran, { errors: [], incompletePages: [elsewhere, other] })).toEqual({
      engineRan: true,
    });
  });

  it('did not run when the engine was not part of the retest', () => {
    expect(retestEngineFacts(f, ['engine-static'], { errors: [] })).toEqual({ engineRan: false });
  });

  it('is not-verifiable, not fixed, when the engine failed on the page view', () => {
    const facts = retestEngineFacts(f, ran, { errors: [{ ...view, message: 'timed out' }] });
    expect(facts).toEqual({ engineRan: false, engineStopped: 'error' });
    const d = decideRetestStatus(f, { ...base, ...facts });
    expect(d.status).toBe('not-verifiable');
    expect(d.note).toMatch(/failed on this page/);
  });

  it('is not-verifiable, not fixed, when the engine ran out of its time budget there', () => {
    const facts = retestEngineFacts(f, ran, {
      errors: [],
      incompletePages: [{ ...view, reason: 'time-budget' }],
    });
    expect(facts).toEqual({ engineRan: false, engineStopped: 'time-budget' });
    const d = decideRetestStatus(f, { ...base, ...facts });
    expect(d.status).toBe('not-verifiable');
    expect(d.note).toMatch(/did not finish on this page/);
  });

  it.each([
    ['time-budget', /did not finish on this page in this retest \(it ran out/],
    ['cap', /stopped at its cap on this page in this retest, so /],
    ['incomplete', /did not finish on this page in this retest, so/],
  ] as const)('is not-verifiable when a %s entry covers the finding', (reason, note) => {
    const facts = retestEngineFacts(f, ran, { errors: [], incompletePages: [{ ...view, reason }] });
    expect(facts).toEqual({ engineRan: false, engineStopped: reason });
    const d = decideRetestStatus(f, { ...base, ...facts });
    expect(d.status).toBe('not-verifiable');
    expect(d.note).toMatch(note);
  });

  it('honors the rule id of a cap entry', () => {
    const capped = (ruleId: string) => ({ ...view, reason: 'cap' as const, ruleId });
    expect(
      retestEngineFacts(f, ran, { errors: [], incompletePages: [capped('widgets/menu-keys')] }),
    ).toEqual({ engineRan: true });
    expect(retestEngineFacts(f, ran, { errors: [], incompletePages: [capped(f.ruleId)] })).toEqual({
      engineRan: false,
      engineStopped: 'cap',
    });
  });

  it('counts an ai-judges error against an ai-<judge> finding', () => {
    const alt = createFinding({
      ruleId: 'ai/alt-text',
      wcag: ['1.1.1'],
      tier: 'likely',
      confidence: 0.8,
      engine: 'ai-alt-text',
      page: { url: view.url },
      target: { selector: '#hero img' },
      message: 'The alt text does not describe the image.',
    });
    const failed = { errors: [{ ...view, engine: 'ai-judges', message: 'request failed' }] };
    expect(retestEngineFacts(alt, ['ai-judges'], failed)).toEqual({
      engineRan: false,
      engineStopped: 'error',
    });
  });
});

describe('viewportByName', () => {
  it('resolves config names, presets and WIDTHxHEIGHT', () => {
    const custom = { name: 'tablet', width: 800, height: 1000 };
    expect(viewportByName('tablet', [custom])).toEqual(custom);
    expect(viewportByName('mobile', [])).toMatchObject({ width: 375 });
    expect(viewportByName('1024x768', [])).toEqual({ name: '1024x768', width: 1024, height: 768 });
    expect(viewportByName('watch', [])).toBeUndefined();
  });
});

describe('relocation helpers', () => {
  it('normalizes names and trusts only plain id selectors', () => {
    expect(normalizeName('  Save\n  ORDER ')).toBe('save order');
    expect(isIdSelector('#save')).toBe(true);
    expect(isIdSelector('#main > div')).toBe(false);
    expect(isIdSelector('body > div:nth-of-type(2)')).toBe(false);
  });
});

describe('manual findings', () => {
  const manual = (ruleId: string) =>
    createFinding({
      ruleId,
      wcag: ['2.1.1'],
      tier: 'likely',
      confidence: 1,
      engine: 'human',
      page: { url: 'http://localhost/' },
      target: { selector: '#x' },
      message: 'Logged by a tester.',
    });

  it('re-checks manual findings that name an automated rule, with that rule engine', () => {
    const { automated, manualOnly } = splitManual([
      manual('keyboard/click-not-focusable'),
      manual('static/image-alt'),
      manual('manual/unclear-copy'),
    ]);
    expect(automated.map((f) => f.engine)).toEqual(['engine-keyboard', 'engine-static']);
    expect(manualOnly.map((f) => f.ruleId)).toEqual(['manual/unclear-copy']);
  });

  it('reads the manual findings of a guided-review export and ignores the rest', () => {
    const text = JSON.stringify({
      format: 'clear-a11y-review-session',
      version: 1,
      verdicts: {},
      manual: [manual('manual/unclear-copy')],
    });
    expect(parseReviewExport(text)).toHaveLength(1);
    expect(parseReviewExport('{}')).toEqual([]);
    expect(() => parseReviewExport('nope')).toThrow(/not valid JSON/);
    expect(() => parseReviewExport('{"manual":[{"id":1}]}')).toThrow(/guided-review/);
  });
});

describe('pageViewsToReopen', () => {
  it('re-opens web pages, not repo files or PDFs (they are re-checked from linking pages)', () => {
    const pdf = createFinding({
      ruleId: 'pdf/figure-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-pdf',
      page: { url: 'https://example.org/guide.pdf', state: 'document', viewport: 'none' },
      target: { selector: 'document' },
      message: 'PDF figure without alternative text',
    });
    expect(
      pageViewsToReopen(
        [
          { url: 'https://example.org/', viewport: 'desktop' },
          { url: 'https://example.org/guide.pdf', viewport: 'none' },
          { url: 'repo:src/App.tsx', viewport: 'none' },
          { url: 'https://example.org/', viewport: 'mobile' },
        ],
        [pdf],
      ),
    ).toEqual({ urls: ['https://example.org/'], viewports: ['desktop', 'mobile'] });
  });
});

describe('previousUsedDarkScheme', () => {
  it('re-opens the dark colour scheme when the earlier report scanned it (#504)', () => {
    const at = (state: string) =>
      createFinding({
        ruleId: 'static/color-contrast',
        wcag: ['1.4.3'],
        tier: 'violation',
        confidence: 0.95,
        engine: 'engine-static',
        page: { url: 'https://example.org/', state, viewport: 'desktop' },
        target: { selector: '#note' },
        message: 'Low contrast',
      });
    expect(previousUsedDarkScheme([{ states: ['default', 'color-scheme:dark'] }], [])).toBe(true);
    expect(previousUsedDarkScheme([{ states: ['default'] }], [at('color-scheme:dark')])).toBe(true);
    expect(
      previousUsedDarkScheme([{ states: ['default', 'menu:open#nav'] }], [at('default')]),
    ).toBe(false);
  });
});

describe('app scan reports', () => {
  const appPage = { url: 'app://org.example.shop/home', state: 'default', viewport: 'Pixel 8' };

  it('recognizes a report by its app:// pages or finding pages, in any case', () => {
    expect(isAppScanResult({ pages: [appPage] as never, findings: [] })).toBe(true);
    expect(
      isAppScanResult({
        pages: [],
        findings: [{ page: { ...appPage, url: 'APP://org.example.shop/cart' } }] as never,
      }),
    ).toBe(true);
    expect(
      isAppScanResult({ pages: [{ url: 'https://example.com/' }] as never, findings: [] }),
    ).toBe(false);
    expect(isAppScanResult({ pages: [], findings: [] })).toBe(false);
  });

  it('refuses to retest an app scan without app scan settings, before opening anything', async () => {
    const options = {
      previous: { targets: ['app://org.example.shop'], pages: [appPage], findings: [] },
    } as unknown as RetestOptions;
    await expect(retest(options)).rejects.toThrow(APP_RETEST_MESSAGE);
  });
});
