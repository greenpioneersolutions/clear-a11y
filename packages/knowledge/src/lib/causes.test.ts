import { createFinding, type Finding } from '@clear-a11y/core';
import { fixGuidance } from '../index.js';
import { fixCause, looksLikeSkipLink } from './causes.js';

const finding = (
  ruleId: string,
  data: Record<string, unknown>,
  target: { selector: string; role?: string; name?: string } = { selector: '#skip' },
): Finding =>
  createFinding({
    ruleId,
    wcag: ruleId === 'keyboard/focus-not-visible' ? ['2.4.7'] : ['2.4.1'],
    tier: ruleId === 'keyboard/skip-link-missing' ? 'needs-review' : 'violation',
    confidence: 0.9,
    engine: 'engine-keyboard',
    page: { url: 'https://shop.test/' },
    target,
    message: 'Test finding.',
    question: 'Can keyboard users skip this repeated navigation block some other way?',
    evidence: { data },
  });

describe('looksLikeSkipLink', () => {
  it('recognizes skip links in the languages the keyboard engine reads', () => {
    for (const name of [
      'Skip to main content',
      'Jump to content',
      'Aller au contenu',
      'Zum Inhalt springen',
      'Saltar al contenido',
      'Vai al contenuto',
      'Naar de inhoud',
      'Ir para o conteúdo',
      '本文へスキップ',
    ])
      expect(looksLikeSkipLink(name), name).toBe(true);
  });

  it('leaves other names alone', () => {
    expect(looksLikeSkipLink('Shoes')).toBe(false);
    expect(looksLikeSkipLink(undefined)).toBe(false);
    // Only the start of a long name is read.
    expect(looksLikeSkipLink(`${'a'.repeat(200)} skip`)).toBe(false);
  });
});

describe('fixCause', () => {
  it('names a skip link aimed at an id that is not on the page', () => {
    const f = finding('keyboard/skip-link-broken', { href: '#main', targetExists: false });
    expect(fixCause(f)?.id).toBe('missing-target');
    expect(fixCause(f)?.fix).toMatch(/`id` that is not on the page/);
  });

  it('names a target that focus does not move to', () => {
    const f = finding('keyboard/skip-link-broken', {
      href: '#main',
      targetExists: true,
      landedAfterTarget: false,
    });
    expect(fixCause(f)?.id).toBe('focus-not-moved');
    expect(fixCause(f)?.fix).toMatch(/tabindex="-1"/);
  });

  it('names a skip link that stays hidden when it has focus', () => {
    const hidden = finding(
      'keyboard/focus-not-visible',
      { hidden: 'off-screen' },
      { selector: '#skip', role: 'link', name: 'Skip to main content' },
    );
    expect(fixCause(hidden)?.id).toBe('skip-link-hidden-on-focus');
    // Another control hidden when focused, or a skip link with a faint outline, keeps the rule's fix.
    const other = finding(
      'keyboard/focus-not-visible',
      { hidden: 'clipped' },
      { selector: '#buy', role: 'button', name: 'Buy' },
    );
    expect(fixCause(other)).toBeUndefined();
    const faint = finding(
      'keyboard/focus-not-visible',
      { strongPixels: 3 },
      { selector: '#skip', role: 'link', name: 'Skip to main content' },
    );
    expect(fixCause(faint)).toBeUndefined();
  });

  it('names an unmarked item inside a widget by how focus moves (#192)', () => {
    const roving = finding(
      'keyboard/focus-not-visible',
      { composite: 'roving', key: 'ArrowRight' },
      { selector: '#tab-team', name: 'Team' },
    );
    expect(fixCause(roving)?.id).toBe('roving-focus-unmarked');
    expect(fixCause(roving)?.fix).toContain(':focus-visible');
    const active = finding(
      'keyboard/focus-not-visible',
      { composite: 'activedescendant', key: 'ArrowDown' },
      { selector: '#size-42', name: 'EU 42' },
    );
    expect(fixCause(active)?.id).toBe('active-descendant-unmarked');
    expect(fixCause(active)?.fix).toContain('aria-activedescendant');
  });

  it('names a skip link that lands before another block, and a main that holds the menu', () => {
    const lands = finding('keyboard/skip-link-missing', { skipLinksFollowed: ['#wrapper'] });
    expect(fixCause(lands)?.id).toBe('skip-lands-before-block');
    const wraps = finding('keyboard/skip-link-missing', {
      skipLinksFollowed: [],
      hasMainLandmark: true,
      hasMainLandmarkAfterBlock: false,
    });
    expect(fixCause(wraps)?.id).toBe('main-wraps-block');
    const none = finding('keyboard/skip-link-missing', {
      skipLinksFollowed: [],
      hasMainLandmark: false,
      hasMainLandmarkAfterBlock: false,
    });
    expect(fixCause(none)).toBeUndefined();
  });

  it('names a skip link behind the block it skips', () => {
    expect(fixCause(finding('keyboard/skip-link-late', { stopsBefore: 8 }))?.id).toBe(
      'skip-link-late',
    );
  });

  it('names what draws a control away from its place in the Tab order (#196)', () => {
    const cases: [string, RegExp][] = [
      ['positive-tabindex', /F44/],
      ['css-order', /CSS `order`/],
      ['flex-reverse', /row-reverse/],
      ['grid-placement', /grid-area/],
      ['absolute-position', /position: absolute/],
      ['float', /float/i],
    ];
    for (const [cause, text] of cases) {
      const f = finding('keyboard/focus-order-backward', { cause, causeSelector: '.row' });
      expect(fixCause(f)?.id, cause).toBe(cause);
      expect(fixCause(f)?.fix, cause).toMatch(text);
    }
    // No cause found, or one the knowledge doesn't know: the rule's fix applies.
    expect(fixCause(finding('keyboard/focus-order-backward', {}))).toBeUndefined();
    expect(
      fixCause(finding('keyboard/focus-order-backward', { cause: 'toString' })),
    ).toBeUndefined();
  });

  it('has nothing to add for other rules', () => {
    expect(fixCause(finding('static/bypass', {}, { selector: 'html' }))).toBeUndefined();
  });
});

describe('fixGuidance with a cause', () => {
  it('leads with the fix for the cause the evidence names', () => {
    const f = finding('keyboard/skip-link-broken', { href: '#main', targetExists: false });
    const g = fixGuidance(f, { scanKind: 'url' });
    expect(g.cause).toBe('missing-target');
    expect(g.steps.find((s) => s.startsWith('Fix:'))).toMatch(/`id` that is not on the page/);
  });

  it('keeps the rule fix when the evidence names no cause', () => {
    const f = finding('keyboard/skip-link-missing', { skipLinksFollowed: [] });
    const g = fixGuidance(f, { scanKind: 'url' });
    expect(g.cause).toBeUndefined();
    expect(g.steps.find((s) => s.startsWith('Fix:'))).toMatch(/Add a skip link/);
  });
});
