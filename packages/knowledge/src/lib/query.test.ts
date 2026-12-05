import { createFinding, getSuccessCriterion, WCAG } from '@clear-a11y/core';
import {
  NOT_CONFORMANCE,
  ariaPattern,
  explain,
  explainRule,
  findRule,
  fixGuidance,
  KNOWLEDGE,
  listPatterns,
  listRules,
  lookupWcag,
  renderFixGuidance,
  renderPattern,
  renderRuleExplanation,
  renderRuleList,
  renderWcagLookup,
  shellQuote,
  verifyPlan,
} from '../index.js';

/** True when `u` is a W3C WCAG 2.2 Understanding page (exact host, anchored path). */
const isUnderstandingUrl = (u: string | undefined): boolean => {
  if (!u) return false;
  try {
    const url = new URL(u);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'www.w3.org' &&
      /^\/WAI\/WCAG22\/Understanding\/[a-z0-9-]+\.html$/.test(url.pathname)
    );
  } catch {
    return false;
  }
};
/** True when rendered text links to at least one W3C Understanding page. */
const linksUnderstanding = (text: string): boolean =>
  (text.match(/https:\/\/[^\s)>\]]+/g) ?? []).some(isUnderstandingUrl);
/** Claims an answer must never make about a page. */
const CLAIM =
  /\b(the (page|site) (passes|conforms|is accessible|is compliant)|(passes|conforms to|compliant with|meets) (wcag|the success criterion|\d\.\d))/i;
/** Fails on a conformance claim, ignoring the disclaimer that says a clean result is not one. */
const expectNoClaim = (text: string, label = '') =>
  expect(text.split(NOT_CONFORMANCE).join(''), label).not.toMatch(CLAIM);

describe('findRule and listRules', () => {
  it('finds rules by full id, lint id without repo/, or a unique last segment', () => {
    expect(findRule('keyboard/focus-not-visible')?.source).toBe('engine');
    expect(findRule('static/image-alt')?.source).toBe('axe');
    expect(findRule('jsx-a11y/alt-text')?.id).toBe('repo/jsx-a11y/alt-text');
    expect(findRule('Focus-Not-Visible')?.id).toBe('keyboard/focus-not-visible');
    expect(findRule('alt-text')).toBeUndefined(); // ambiguous: ai, lint plugins
    expect(findRule('')).toBeUndefined();
  });

  it('filters by engine, layer, WCAG SC, tier, source and text', () => {
    const keyboard = listRules({ engine: 'keyboard' });
    expect(keyboard.length).toBeGreaterThan(5);
    expect(keyboard.every((r) => r.engine === 'engine-keyboard')).toBe(true);
    expect(listRules({ engine: 'engine-keyboard' })).toEqual(keyboard);
    expect(listRules({ wcag: '2.4.7' }).every((r) => r.wcag.includes('2.4.7'))).toBe(true);
    expect(listRules({ tier: 'needs-review' }).every((r) => r.tier === 'needs-review')).toBe(true);
    expect(listRules({ source: 'axe' }).every((r) => r.id.startsWith('static/'))).toBe(true);
    expect(listRules({ query: 'focus indicator' }).map((r) => r.id)).toContain(
      'keyboard/focus-not-visible',
    );
    expect(listRules({ engine: 'repo' }).every((r) => r.source === 'lint')).toBe(true);
  });
});

describe('explainRule', () => {
  it('explains what a rule checks, why, how to fix with code, and how to verify', () => {
    const e = explainRule('keyboard/focus-not-visible');
    expect(e).toBeDefined();
    expect(e?.wcag.map((c) => c.sc)).toEqual(['2.4.7']);
    expect(isUnderstandingUrl(e?.wcag[0]?.understanding)).toBe(true);
    expect(e?.whyItMatters).toMatch(/2\.4\.7 Focus Visible/);
    expect(e?.whoItAffects).toMatch(/keyboard/i);
    expect(e?.codeExamples[0]?.code).toContain(':focus-visible');
    expect(e?.correctPattern[0]?.path).toMatch(/-ok\.html$/);
    expect(e?.howToVerify.rescan).toEqual({
      tool: 'scan_url',
      args: { url: '<page url>', engines: ['keyboard'] },
    });
    expect(e?.howToVerify.cli).toBe("clear-a11y scan '<page url>' --engines keyboard");
    expect(e?.links[0]?.url).toBe(e?.docUrl);
  });

  it('explains axe, lint and AI rules from their family pages', () => {
    expect(
      explainRule('static/image-alt')?.links.some(
        (l) => new URL(l.url).hostname === 'dequeuniversity.com',
      ),
    ).toBe(true);
    const lint = explainRule('repo/jsx-a11y/alt-text');
    expect(lint?.howToVerify.rescan?.tool).toBe('scan_repo');
    const ai = explainRule('ai/alt-text');
    expect(ai?.howToVerify.rescan).toBeNull();
    expect(ai?.howToVerify.cli).toMatch(/--engines ai/);
    expect(ai?.tierNote).toMatch(/never violation/);
  });

  it('renders every rule with its SC links and without conformance claims', () => {
    for (const rule of KNOWLEDGE.rules) {
      const text = renderRuleExplanation(
        explainRule(rule.id) as NonNullable<ReturnType<typeof explainRule>>,
      );
      expect(linksUnderstanding(text), rule.id).toBe(true);
      expectNoClaim(text, rule.id);
      expect(text, rule.id).toContain(rule.doc.url);
    }
  });
});

describe('lookupWcag', () => {
  it('finds a criterion by number with its rules and benchmark coverage', () => {
    const l = lookupWcag('2.4.7');
    expect(l.matches).toHaveLength(1);
    const m = l.matches[0];
    expect(m).toMatchObject({
      sc: '2.4.7',
      title: 'Focus Visible',
      level: 'AA',
      principle: 'Operable',
    });
    expect(isUnderstandingUrl(m?.understanding)).toBe(true);
    expect(m?.rules.map((r) => r.id)).toContain('keyboard/focus-not-visible');
    expect(m?.coverage.automated).toBe(true);
    expect(m?.coverage.rules.engine).toBeGreaterThan(0);
    expect(m?.coverage.benchmark?.web?.expected).toBeGreaterThan(0);
    expect(m?.coverage.summary).toMatch(/only part of a criterion/);
  });

  it('finds criteria by guideline prefix and by title words', () => {
    expect(lookupWcag('2.4', { limit: 50 }).matches.map((m) => m.sc)).toContain('2.4.13');
    expect(lookupWcag('focus visible').matches.map((m) => m.sc)).toEqual(['2.4.7']);
    expect(lookupWcag('WCAG 1.4.3').matches.map((m) => m.sc)).toEqual(['1.4.3']);
    expect(lookupWcag('contrast').matches.map((m) => m.sc)).toEqual(['1.4.3', '1.4.6', '1.4.11']);
    const l = lookupWcag('1', { limit: 3 });
    expect(l.matches).toHaveLength(3);
    expect(l.more).toBeGreaterThan(0);
    expect(lookupWcag('no such words').matches).toEqual([]);
  });

  it('says when a criterion has no automated coverage', () => {
    const uncovered =
      Object.keys(WCAG).find((sc) => !KNOWLEDGE.rules.some((r) => r.wcag.includes(sc))) ?? '';
    const m = lookupWcag(uncovered).matches[0];
    expect(m?.coverage).toMatchObject({ automated: false, benchmark: null });
    expect(m?.coverage.summary).toMatch(/check it by hand/);
  });

  it('renders every criterion with its Understanding link and without conformance claims', () => {
    for (const sc of Object.keys(WCAG)) {
      const text = renderWcagLookup(lookupWcag(sc));
      expect(text, sc).toContain(getSuccessCriterion(sc)?.understanding);
      expectNoClaim(text, sc);
    }
    expect(renderWcagLookup(lookupWcag('zzz'))).toMatch(/No WCAG 2\.2 success criterion matches/);
  });
});

describe('ariaPattern', () => {
  it('returns the keyboard contract, rules, SCs and APG link for each widget kind', () => {
    expect(listPatterns().map((p) => p.kind)).toEqual(KNOWLEDGE.patterns.map((p) => p.kind));
    for (const { kind } of listPatterns()) {
      const p = ariaPattern(kind);
      if (!p) throw new Error(`no pattern ${kind}`);
      expect(p.apg).toMatch(/^https:\/\/www\.w3\.org\/WAI\/ARIA\/apg\/patterns\//);
      expect(p.rules.length).toBeGreaterThan(0);
      expect(p.wcag.length).toBeGreaterThan(0);
      const text = renderPattern(p);
      expect(linksUnderstanding(text)).toBe(true);
      expect(text).toContain(p.apg);
      expectNoClaim(text);
    }
  });

  it('accepts common names for widgets', () => {
    expect(ariaPattern('Tab list')).toBeUndefined();
    expect(ariaPattern('tablist')?.kind).toBe('tabs');
    expect(ariaPattern('Menu')?.kind).toBe('menu-button');
    expect(ariaPattern('menu button')?.kind).toBe('menu-button');
    expect(ariaPattern('modal')?.kind).toBe('dialog');
    expect(ariaPattern('autocomplete')?.related).toEqual(['listbox']);
    expect(ariaPattern('carousel')).toBeUndefined();
  });
});

describe('fixGuidance', () => {
  const urlFinding = createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-keyboard',
    page: {
      url: 'http://127.0.0.1:4173/keyboard/focus-not-visible.html',
      viewport: 'mobile',
      state: 'menu-open',
    },
    target: { selector: '#buy', role: 'button', name: 'Buy' },
    message: 'Nothing changes when #buy receives focus.',
  });

  it('joins a page finding with fix guidance, location and a re-scan that keeps viewport and state', () => {
    const g = fixGuidance(urlFinding, { scanKind: 'url' });
    expect(g).toMatchObject({
      ruleKnown: true,
      ruleTitle: 'Focus indicator not visible',
      location: {
        selector: '#buy',
        role: 'button',
        page: { viewport: 'mobile', state: 'menu-open' },
      },
    });
    expect(isUnderstandingUrl(g.wcag[0]?.understanding)).toBe(true);
    expect(g.codeExamples.length).toBeGreaterThan(0);
    expect(g.correctPattern.length).toBeGreaterThan(0);
    expect(g.verify.rescan).toEqual({
      tool: 'scan_url',
      args: { url: urlFinding.page.url, engines: ['keyboard'], viewports: ['mobile'] },
    });
    expect(g.verify.cli).toBe(
      `clear-a11y scan ${urlFinding.page.url} --engines keyboard --viewport mobile`,
    );
    expect(g.steps.join(' ')).toMatch(/"menu-open" state/);
    const text = renderFixGuidance(g, { quote: (t) => `<q>${t}</q>` });
    expect(text).toContain('<q>Element: #buy (role button)\nMessage: Nothing changes');
    expect(text.split('<q>')[0]).not.toContain('#buy');
    expect(linksUnderstanding(text)).toBe(true);
    expectNoClaim(text);
  });

  it('points repo findings at the source file and a repo re-scan', () => {
    const f = createFinding({
      ruleId: 'repo/jsx-a11y/alt-text',
      wcag: ['1.1.1'],
      tier: 'likely',
      confidence: 0.7,
      engine: 'repo-eslint',
      page: { url: 'file:///repo/src/Hero.tsx' },
      target: { selector: 'img' },
      message: 'img has no alt.',
      source: { file: 'src/Hero.tsx', line: 12, column: 5, component: 'Hero' },
    });
    const g = fixGuidance(f, { scanKind: 'repo', repoRoot: '/work/app' });
    expect(g.location.source).toEqual({
      file: 'src/Hero.tsx',
      line: 12,
      column: 5,
      component: 'Hero',
      path: '/work/app/src/Hero.tsx',
    });
    expect(g.steps[0]).toMatch(/^Open \/work\/app\/src\/Hero\.tsx:12:5 \(component Hero\)/);
    expect(g.steps.join(' ')).not.toContain('img');
    expect(g.verify.rescan).toEqual({ tool: 'scan_repo', args: { path: '/work/app' } });
    expect(g.steps.join(' ')).toMatch(/confirm it against the evidence/i);
  });

  it('gives generic guidance with SC links for an unknown rule', () => {
    const f = createFinding({
      ruleId: 'repo/jsx-a11y/some-new-rule',
      wcag: ['4.1.2'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'repo-eslint',
      page: { url: 'file:///x' },
      target: { selector: 'div' },
      message: 'Check it.',
      question: 'Is this a button?',
    });
    const g = fixGuidance(f, { scanKind: 'repo' });
    expect(g.ruleKnown).toBe(false);
    expect(isUnderstandingUrl(g.links[0]?.url)).toBe(true);
    expect(g.question).toBe('Is this a button?');
    expect(g.steps.join(' ')).toMatch(/answer the yes\/no question/);
  });
});

describe('verifyPlan and explain', () => {
  it('quotes shell arguments that need it', () => {
    expect(shellQuote('http://a/b?x=1&y=2')).toBe("'http://a/b?x=1&y=2'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(shellQuote('http://a/b.html')).toBe('http://a/b.html');
  });

  it('cannot re-run persona agents over MCP', () => {
    const plan = verifyPlan(findRule('persona/task-blocked'), 'persona/task-blocked', {
      kind: 'url',
      url: 'http://x/',
    });
    expect(plan.rescan).toBeNull();
    expect(plan.cli).toMatch(/--engines personas/);
  });

  it('routes a query to a rule, a criterion, or suggestions', () => {
    expect(explain('2.4.7').kind).toBe('wcag');
    expect(explain('2.4').kind).toBe('wcag');
    expect(explain('keyboard/keyboard-trap').kind).toBe('rule');
    expect(explain('reflow').kind).toBe('wcag');
    const none = explain('keyboard focus thing');
    expect(none.kind).toBe('none');
    if (none.kind === 'none') expect(none.suggestions.length).toBeGreaterThan(0);
  });

  it('renders rule lists with links', () => {
    const rules = listRules({ wcag: '2.4.7' });
    const text = renderRuleList(rules, { total: rules.length, offset: 0 });
    expect(text).toContain('keyboard/focus-not-visible');
    expect(text).toContain('https://');
    expect(renderRuleList([], { total: 0, offset: 0 })).toMatch(/No rules match/);
  });
});
