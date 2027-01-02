import { createFinding, getSuccessCriterion, WCAG } from '@clear-a11y/core';
import {
  NOT_CONFORMANCE,
  ariaPattern,
  explain,
  explainRule,
  findRule,
  fixGuidance,
  hasOwnPage,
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
import { platformOfViewport } from './fix.js';
import { appTargetOfUrl, isNativeRule } from './verify.js';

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

  it('lists what each relationship attribute must point at, for every pattern', () => {
    for (const { kind } of listPatterns()) {
      const p = ariaPattern(kind);
      if (!p) throw new Error(`no pattern ${kind}`);
      const text = renderPattern(p);
      expect(text).toContain('## What each relationship must point at');
      for (const r of p.relationships) {
        expect(text, kind).toContain(r.example);
        expect(text, kind).toContain(r.expect);
      }
      if (p.relationships.length)
        expect(p.rules.map((r) => r.id)).toContain('widgets/widget-relationships');
      else expect(text).toMatch(/checks no relationship attributes/);
    }
    const combobox = ariaPattern('combobox')!;
    expect(combobox.relationships.map((r) => [r.kind, r.tier])).toEqual([
      ['combobox-popup-role', 'violation'],
      ['popup-role-mismatch', 'violation'],
      ['activedescendant-outside', 'violation'],
      ['activedescendant-role', 'likely'],
    ]);
    expect(combobox.relationships[0]?.pointsAt).toEqual(['listbox', 'tree', 'grid', 'dialog']);
    const menu = ariaPattern('menu button')!;
    expect(menu.relationships[0]).toMatchObject({
      attributes: ['aria-haspopup', 'aria-controls'],
      pointsAt: ['menu'],
      tier: 'violation',
    });
    expect(renderPattern(menu)).toMatch(
      /`aria-haspopup` with `aria-controls` on a button with aria-haspopup="menu" \(or "true"\) \(`menu`\), `violation` when wrong/,
    );
    expect(ariaPattern('tabs')!.relationships.map((r) => r.pointsAt)).toEqual([
      ['tabpanel'],
      [],
      ['tab'],
    ]);
  });

  it('accepts common names for widgets', () => {
    expect(ariaPattern('Tab list')).toBeUndefined();
    expect(ariaPattern('tablist')?.kind).toBe('tabs');
    expect(ariaPattern('Menu')?.kind).toBe('menu-button');
    expect(ariaPattern('menu button')?.kind).toBe('menu-button');
    expect(ariaPattern('modal')?.kind).toBe('dialog');
    expect(ariaPattern('autocomplete')?.related).toEqual(['listbox']);
    expect(ariaPattern('Navigation menu')?.kind).toBe('nav-menu');
    expect(ariaPattern('dropdown navigation')?.related).toEqual(['disclosure', 'menubar']);
    expect(ariaPattern('photo viewer')?.kind).toBe('lightbox');
    expect(ariaPattern('modal')?.related).toEqual(['lightbox']);
    expect(ariaPattern('Cookie banner')?.kind).toBe('consent-banner');
    expect(ariaPattern('cookie wall')?.related).toEqual(['dialog']);
    expect(ariaPattern('Slideshow')?.kind).toBe('carousel');
    expect(ariaPattern('Tree grid')?.kind).toBe('treegrid');
    expect(ariaPattern('Infinite scroll')?.kind).toBe('feed');
    expect(ariaPattern('spinner wheel')).toBeUndefined();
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

  const appFinding = (over: Partial<Parameters<typeof createFinding>[0]> = {}) =>
    createFinding({
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-native',
      page: {
        url: 'app://org.cleara11y.fixture/missing-label',
        viewport: 'Pixel 8 (Android 15)',
      },
      target: { selector: 'id=cart_button', role: 'button' },
      message: 'The button has no accessibility label.',
      ...over,
    });

  it('points app findings at the screen and a scan_app re-scan on the same platform', () => {
    const g = fixGuidance(appFinding(), { scanKind: 'app' });
    expect(g.verify.rescan).toEqual({
      tool: 'scan_app',
      args: {
        appId: 'org.cleara11y.fixture',
        platform: 'android',
        screens: ['<deep link that opens missing-label>'],
      },
    });
    expect(g.verify.cli).toBe(
      "clear-a11y scan app://org.cleara11y.fixture --platform android --screen '<deep link that opens missing-label>'",
    );
    expect(g.verify.thenFilter).toEqual({
      tool: 'get_findings',
      args: { scanId: '<scanId from the re-scan>', ruleId: 'native/missing-label' },
    });
    expect(g.steps[0]).toMatch(
      /^Find the element in location\.selector on the missing-label screen of org\.cleara11y\.fixture/,
    );
    expect(g.steps[0]).toMatch(/testID/);
    // The selector is app data: it stays in location, never in the steps.
    expect(g.steps.join(' ')).not.toContain('cart_button');
    expect(g.steps.join(' ')).toMatch(/Rebuild the app/);
    expect(g.steps.join(' ')).toMatch(/TalkBack/);
    expect(g.steps.join(' ')).not.toMatch(/scan_url/);
  });

  it('maps app:// pages to an app re-scan whatever the scan kind (tickets pass url)', () => {
    const g = fixGuidance(appFinding(), { scanKind: 'url' });
    expect(g.verify.rescan?.tool).toBe('scan_app');
    const repo = fixGuidance(
      appFinding({ source: { file: 'src/Cart.tsx', line: 4, component: 'Cart' } }),
      { scanKind: 'repo', repoRoot: '/work/app' },
    );
    expect(repo.verify.rescan?.tool).toBe('scan_app');
    expect(repo.steps[0]).toMatch(/^Open \/work\/app\/src\/Cart\.tsx:4 \(component Cart\)/);
  });

  it('omits the deep link for the launch screen and the platform when the device does not say', () => {
    const g = fixGuidance(
      appFinding({ page: { url: 'app://com.example.shop/launch', viewport: 'Some device' } }),
      { scanKind: 'app' },
    );
    expect(g.verify.rescan).toEqual({ tool: 'scan_app', args: { appId: 'com.example.shop' } });
    expect(g.verify.cli).toBe('clear-a11y scan app://com.example.shop');
    expect(g.steps.join(' ')).toMatch(/same platform \("android" or "ios"/);
  });

  it('keeps keyboard and exploring for keyboard-walk findings on explored screens', () => {
    const g = fixGuidance(
      appFinding({
        ruleId: 'native/focus-visible',
        wcag: ['2.4.7'],
        tier: 'likely',
        confidence: 0.8,
        page: {
          url: 'app://org.cleara11y.fixture/keyboard',
          state: 'tap:id=open_menu',
          viewport: 'Pixel 8 (Android 15) · text 200%',
        },
      }),
      { scanKind: 'app' },
    );
    expect(g.verify.rescan?.args).toMatchObject({
      keyboard: true,
      explore: true,
      platform: 'android',
    });
    expect(g.verify.cli).toMatch(/ --keyboard --explore$/);
    expect(g.steps[0]).toMatch(/reached by tapping the control in location\.page\.state/);
    // The explored state names an app element: it is never quoted in the steps.
    expect(g.steps.join(' ')).not.toContain('open_menu');
  });

  it('gives app scans without an app URL a placeholder app id', () => {
    const g = fixGuidance(appFinding({ page: { url: 'about:blank' } }), { scanKind: 'app' });
    expect(g.verify.rescan?.args).toMatchObject({ appId: '<app id>' });
    expect(g.verify.cli).toMatch(/^clear-a11y scan 'app:\/\/<app id>'/);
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

  it('re-scans native rules with scan_app, with placeholders when there is no target', () => {
    for (const id of ['native/missing-label', 'native/contrast']) {
      const plan = verifyPlan(findRule(id), id);
      expect(plan.rescan, id).toEqual({
        tool: 'scan_app',
        args: { appId: '<app id>', screens: ['<deep link that opens the screen>'] },
      });
      expect(plan.cli, id).toBe(
        "clear-a11y scan 'app://<app id>' --screen '<deep link that opens the screen>'",
      );
      expect(plan.steps.join(' '), id).toMatch(/VoiceOver/);
      expect(plan.steps.join(' '), id).not.toMatch(/persona/);
    }
    // Without a knowledge entry the layer comes from the rule id.
    expect(verifyPlan(undefined, 'native/some-new-rule').rescan?.tool).toBe('scan_app');
    const keyboard = verifyPlan(undefined, 'native/keyboard-trap', {
      kind: 'app',
      appId: 'com.example.shop',
      screen: 'settings',
      platform: 'android',
    });
    expect(keyboard.rescan?.args).toEqual({
      appId: 'com.example.shop',
      platform: 'android',
      screens: ['<deep link that opens settings>'],
      keyboard: true,
    });
    expect(keyboard.steps.join(' ')).toMatch(/Android only/);
  });

  it('cannot re-run the native AI judge over MCP', () => {
    const plan = verifyPlan(findRule('ai/native-label-quality'), 'ai/native-label-quality', {
      kind: 'app',
      appId: 'com.example.shop',
      screen: 'cart',
      platform: 'ios',
    });
    expect(plan.rescan).toBeNull();
    expect(plan.thenFilter).toBeNull();
    expect(plan.cli).toBe(
      "clear-a11y scan app://com.example.shop --platform ios --screen '<deep link that opens cart>' --config clear-a11y.json",
    );
    const text = plan.steps.join(' ');
    expect(text).toMatch(/can't re-run AI judges/);
    expect(text).toMatch(/never violation/);
    expect(text).toMatch(/TalkBack/);
  });

  it('re-scans any rule on an app target with scan_app, but repo rules with scan_repo', () => {
    expect(
      verifyPlan(findRule('keyboard/focus-not-visible'), 'keyboard/focus-not-visible', {
        kind: 'app',
        appId: 'com.example.shop',
      }).rescan?.tool,
    ).toBe('scan_app');
    expect(verifyPlan(undefined, 'repo/react-native/pressable-role').rescan?.tool).toBe(
      'scan_repo',
    );
    // A web rule without a target still re-scans a page.
    expect(
      verifyPlan(findRule('keyboard/focus-not-visible'), 'keyboard/focus-not-visible').rescan?.tool,
    ).toBe('scan_url');
  });

  it('parses app:// page URLs, platforms and native rule ids', () => {
    expect(appTargetOfUrl('app://com.example.shop/settings')).toEqual({
      appId: 'com.example.shop',
      screen: 'settings',
    });
    expect(appTargetOfUrl('APP://com.example.shop/my%20cart?x=1#y')).toEqual({
      appId: 'com.example.shop',
      screen: 'my cart',
    });
    expect(appTargetOfUrl('app://com.example.shop/%E0%A4%A')).toEqual({
      appId: 'com.example.shop',
      screen: '%E0%A4%A',
    });
    expect(appTargetOfUrl('app://com.example.shop')).toEqual({ appId: 'com.example.shop' });
    expect(appTargetOfUrl('app://com.example.shop/')).toEqual({ appId: 'com.example.shop' });
    expect(appTargetOfUrl('app:///settings')).toBeUndefined();
    expect(appTargetOfUrl('https://example.com/app://x')).toBeUndefined();
    expect(platformOfViewport('Pixel 8 (Android 15) · text 200% · landscape')).toBe('android');
    expect(platformOfViewport('iPhone 16 (iOS 18.2)')).toBe('ios');
    expect(platformOfViewport('iOS device (iOS)')).toBe('ios');
    expect(platformOfViewport('desktop')).toBeUndefined();
    expect(platformOfViewport('Android phone')).toBeUndefined();
    expect(isNativeRule('native', 'native/contrast')).toBe(true);
    expect(isNativeRule('ai', 'ai/native-label-quality')).toBe(true);
    expect(isNativeRule('ai', 'ai/alt-text')).toBe(false);
    expect(isNativeRule('keyboard', 'keyboard/focus-not-visible')).toBe(false);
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

describe('axe rules: our page when we have one, the Deque link when we do not', () => {
  const axeFinding = (ruleId: string, over: Partial<Parameters<typeof createFinding>[0]> = {}) =>
    createFinding({
      ruleId,
      wcag: ['1.4.3'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-static',
      page: { url: 'http://127.0.0.1:4173/static/low-contrast.html' },
      target: { selector: '.fine-print' },
      message: 'Element has insufficient color contrast.',
      fix: 'Ensure the contrast between text and background is high enough. See https://dequeuniversity.com/rules/axe/4.14/color-contrast',
      ...over,
    });
  const isDeque = (url: string) => new URL(url).hostname === 'dequeuniversity.com';
  // An axe rule without a page of ours yet. Picked from the index, so new pages don't break it.
  const noPage = KNOWLEDGE.rules.find((r) => r.source === 'axe' && r.doc.shared);

  it('has at least one axe rule with no page of ours', () => {
    expect(noPage).toBeDefined();
  });

  it('explains color-contrast from our page: code, the correct pattern and how to retest', () => {
    const e = explainRule('static/color-contrast');
    expect(e).toMatchObject({
      source: 'axe',
      title: 'Text with too little contrast against its background',
      docUrl: expect.stringMatching(/reference\/rules\/static\/color-contrast\/$/),
      correctPattern: [{ path: 'fixtures/site/static/color-contrast-ok.html', kind: 'ok' }],
    });
    expect(e?.howToFix).toMatch(/Change the text color, the background color, or both/);
    expect(e?.codeExamples.some((c) => c.code.includes('.plan .note'))).toBe(true);
    expect(e?.correctPatternExample).toContain('.plan .note');
    expect(e?.retest).toContain('--engines static');
    expect(e?.links.some((l) => isDeque(l.url))).toBe(true);
    expect(e?.howToVerify.steps.join(' ')).toContain(`Read the rule page (${e?.docUrl})`);
    expect(e?.howToVerify.steps.join(' ')).not.toMatch(/Deque/);
    const text = renderRuleExplanation(e as NonNullable<typeof e>);
    expect(text).toContain('## Correct pattern (no findings)');
    expect(text).toContain('.plan .note');
    expect(text).toContain('## Further reading');
    expectNoClaim(text);
    const via = explain('color-contrast');
    expect(via.kind === 'rule' && via.rule.id).toBe('static/color-contrast');
  });

  it('explains an axe rule without a page from the static overview and the Deque link', () => {
    const e = explainRule(noPage?.id ?? '');
    expect(e?.docUrl).toMatch(/reference\/rules\/static\/$/);
    expect(e?.codeExamples).toEqual([]);
    expect(e?.correctPatternExample).toBeUndefined();
    expect(e?.links.some((l) => isDeque(l.url))).toBe(true);
    expect(e?.howToVerify.steps.join(' ')).toMatch(/axe-core rule page on Deque University/);
  });

  it('gives fix guidance for color-contrast from our page', () => {
    const g = fixGuidance(axeFinding('static/color-contrast'), { scanKind: 'url' });
    expect(g).toMatchObject({
      ruleKnown: true,
      ruleTitle: 'Text with too little contrast against its background',
      docUrl: expect.stringMatching(/reference\/rules\/static\/color-contrast\/$/),
      verify: { rescan: { tool: 'scan_url', args: { engines: ['static'] } } },
    });
    expect(g.guideRuleId).toBeUndefined();
    expect(g.howToFix).toMatch(/Change the text color/);
    expect(g.codeExamples.length).toBeGreaterThanOrEqual(2);
    expect(g.correctPattern[0]?.path).toBe('fixtures/site/static/color-contrast-ok.html');
    expect(g.correctPatternExample).toContain('.plan .note');
    expect(g.links.some((l) => isDeque(l.url))).toBe(true);
    const text = renderFixGuidance(g);
    expect(text).toContain('## Correct pattern (no findings)');
    expect(text).toContain('color-contrast-ok.html');
    expectNoClaim(text);
  });

  it('gives fix guidance for an axe rule without a page: the finding fix and the Deque link', () => {
    const id = noPage?.id ?? '';
    const g = fixGuidance(axeFinding(id, { fix: `Fix it. See ${noPage?.links[0]?.url}` }), {
      scanKind: 'url',
    });
    expect(g.ruleKnown).toBe(true);
    expect(g.docUrl).toMatch(/reference\/rules\/static\/$/);
    expect(g.codeExamples).toEqual([]);
    expect(g.correctPattern).toEqual([]);
    expect(g.correctPatternExample).toBeUndefined();
    expect(g.howToFix).toContain('dequeuniversity.com');
    expect(g.links.some((l) => isDeque(l.url))).toBe(true);
    expect(renderFixGuidance(g)).not.toContain('## Correct pattern');
  });

  it('shows our rule page first for a merged finding, and links the axe rule (ADR 0005)', () => {
    const merged = axeFinding('static/label-content-name-mismatch', {
      wcag: ['2.5.3'],
      target: { selector: '#search-button' },
      evidence: { data: { alsoReportedBy: ['at/label-in-name'] } },
    });
    const g = fixGuidance(merged, { scanKind: 'url' });
    const ours = explainRule('at/label-in-name');
    expect(g.ruleId).toBe('static/label-content-name-mismatch');
    expect(g.guideRuleId).toBe('at/label-in-name');
    expect(g.docUrl).toBe(ours?.docUrl);
    expect(g.howToFix).toBe(ours?.howToFix);
    // The finding's own axe rule is still linked: our page for it when the index has one, and
    // Deque University either way. Read from the index, so the test holds with or without a page.
    const mismatch = KNOWLEDGE.rules.find((r) => r.id === 'static/label-content-name-mismatch');
    expect(mismatch).toBeDefined();
    if (mismatch && hasOwnPage(mismatch)) {
      expect(g.links).toContainEqual({
        label: 'Clear A11Y rule page: static/label-content-name-mismatch',
        url: mismatch.doc.url,
      });
      // Our page for the axe rule is linked, but the guidance still comes from at/label-in-name.
      expect(g.docUrl).not.toBe(mismatch.doc.url);
    }
    expect(
      g.links.some((l) => isDeque(l.url) && l.url.endsWith('label-content-name-mismatch')),
    ).toBe(true);
    // The finding is still the axe one: re-scan the static layer and filter to its rule.
    expect(g.verify.rescan?.args).toMatchObject({ engines: ['static'] });
    expect(g.verify.thenFilter?.args).toMatchObject({
      ruleId: 'static/label-content-name-mismatch',
    });
    expect(renderFixGuidance(g)).toMatch(/`at\/label-in-name`, which found the same barrier/);
    // Unknown folded ids are ignored.
    const odd = fixGuidance(
      axeFinding('static/color-contrast', {
        evidence: { data: { alsoReportedBy: ['x/nope', 3] } },
      }),
      { scanKind: 'url' },
    );
    expect(odd.guideRuleId).toBeUndefined();
  });
});
