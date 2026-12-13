import { createFinding } from '@clear-a11y/core';
import { hasOwnPage, KNOWLEDGE } from '@clear-a11y/knowledge';
import { reportData } from '../test/report-data.js';
import { sampleResult } from '../test/sample.js';
import { fixGuideFor } from './guide.js';
import { escapeHtml } from './html/escape.js';
import { toHtml } from './html/to-html.js';
import { collectRules } from './rules.js';

const axeFinding = (ruleId: string, over: Partial<Parameters<typeof createFinding>[0]> = {}) =>
  createFinding({
    ruleId,
    wcag: ['1.4.3'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1:4173/static/low-contrast.html' },
    target: { selector: '.fine-print' },
    message: 'Element has insufficient color contrast',
    fix: 'Ensure the contrast between text and background is high enough. See https://dequeuniversity.com/rules/axe/4.14/color-contrast',
    ...over,
  });

const contrast = KNOWLEDGE.rules.find((r) => r.id === 'static/color-contrast');
// An axe rule with no page of ours yet, picked from the index so new pages don't break the test.
const noPage = KNOWLEDGE.rules.find((r) => r.source === 'axe' && r.doc.shared);
const noPageDeque = noPage?.links[0]?.url ?? '';
// The axe rule of the ADR 0005 overlap group. It may get a page of ours later, so its expected
// link is read from the index.
const mismatch = KNOWLEDGE.rules.find((r) => r.id === 'static/label-content-name-mismatch');
const mismatchOurs = mismatch ? hasOwnPage(mismatch) : false;
const mismatchLink = mismatchOurs
  ? { label: mismatch?.title ?? '', url: mismatch?.doc.url ?? '' }
  : {
      label: 'axe-core rule label-content-name-mismatch',
      url:
        mismatch?.links.find((l) => new URL(l.url).hostname === 'dequeuniversity.com')?.url ?? '',
    };

describe('fixGuideFor', () => {
  it('uses our page and its fix summary for an axe rule we wrote a page for', () => {
    expect(fixGuideFor(axeFinding('static/color-contrast'))).toEqual({
      ruleId: 'static/color-contrast',
      link: { label: contrast?.title, url: contrast?.doc.url },
      ours: true,
      fix: contrast?.fix,
    });
    expect(contrast?.doc.url).toMatch(/reference\/rules\/static\/color-contrast\/$/);
  });

  it('falls back to the Deque page for an axe rule without one', () => {
    expect(noPage).toBeDefined();
    expect(fixGuideFor(axeFinding(noPage?.id ?? ''))).toEqual({
      ruleId: noPage?.id,
      link: { label: `axe-core rule ${noPage?.id.slice('static/'.length)}`, url: noPageDeque },
      ours: false,
    });
    expect(new URL(noPageDeque).hostname).toBe('dequeuniversity.com');
  });

  it('links our own rule page for engine findings, but keeps their own fix text', () => {
    const g = fixGuideFor({ ruleId: 'keyboard/focus-not-visible', evidence: {} });
    expect(g).toMatchObject({ ours: true, ruleId: 'keyboard/focus-not-visible' });
    expect(g?.fix).toBeUndefined();
    expect(fixGuideFor({ ruleId: 'repo/jsx-a11y/alt-text', evidence: {} })).toBeUndefined();
    expect(fixGuideFor({ ruleId: 'nope/unknown', evidence: {} })).toBeUndefined();
  });

  it('shows our rule page first for a merged finding, then its axe rule (ADR 0005)', () => {
    const g = fixGuideFor(
      axeFinding('static/label-content-name-mismatch', {
        wcag: ['2.5.3'],
        evidence: { data: { alsoReportedBy: ['at/label-in-name'] } },
      }),
    );
    const ours = KNOWLEDGE.rules.find((r) => r.id === 'at/label-in-name');
    expect(g).toMatchObject({
      ruleId: 'at/label-in-name',
      ours: true,
      link: { url: ours?.doc.url },
      fix: ours?.fix,
      merged: {
        ruleId: 'static/label-content-name-mismatch',
        ours: mismatchOurs,
        link: mismatchLink,
      },
    });
    expect(mismatchLink.url).toMatch(/^https:\/\//);
  });

  it("still names a merged finding's own rule when the index doesn't know it", () => {
    const g = fixGuideFor({
      ruleId: 'static/not-a-rule',
      evidence: { data: { alsoReportedBy: ['at/label-in-name'] } },
    });
    expect(g).toMatchObject({
      ruleId: 'at/label-in-name',
      merged: { ruleId: 'static/not-a-rule', ours: false },
    });
    expect(g?.merged?.link).toBeUndefined();
  });
});

describe('the HTML report', () => {
  const html = toHtml(
    sampleResult([
      axeFinding('static/color-contrast'),
      axeFinding(noPage?.id ?? '', {
        target: { selector: '#other' },
        fix: `Fix it. See ${noPageDeque}`,
      }),
      axeFinding('static/label-content-name-mismatch', {
        wcag: ['2.5.3'],
        target: { selector: '#search' },
        fix: 'Label and name differ. See https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch',
        evidence: { data: { alsoReportedBy: ['at/label-in-name'] } },
      }),
    ]),
  );

  it("shows our page's fix and links our page for an axe rule we wrote one for", () => {
    expect(html).toContain(`<dt>How to fix</dt><dd>${escapeHtml(contrast?.fix)}</dd>`);
    expect(html).not.toContain('Ensure the contrast between text and background is high enough');
    expect(html).toContain(
      `<dt>Fix guide</dt><dd><a href="${escapeHtml(contrast?.doc.url)}">${escapeHtml(contrast?.title)}</a> (Clear A11Y rule page)</dd>`,
    );
  });

  it('keeps the finding fix and links Deque for an axe rule without a page', () => {
    expect(html).toContain(`<dt>How to fix</dt><dd>Fix it. See ${noPageDeque}</dd>`);
    expect(html).toContain(
      `<a href="${noPageDeque}">axe-core rule ${noPage?.id.slice('static/'.length)}</a> on Deque University`,
    );
  });

  it("shows a merged finding's guide from our rule, then its own axe rule", () => {
    expect(html).toContain(
      `<code>at/label-in-name</code> found the same barrier.<br>This finding's rule: <a href="${escapeHtml(mismatchLink.url)}">${escapeHtml(mismatchLink.label)}</a>${mismatchOurs ? ' (Clear A11Y rule page)' : ' on Deque University'}`,
    );
  });

  it("gives the report app our page's fix too", () => {
    const fixes = reportData(html).findings.map((f) => f.fix);
    expect(fixes).toContain(contrast?.fix);
    expect(fixes).toContain(`Fix it. See ${noPageDeque}`);
  });

  it('points SARIF help at our page for an axe rule we wrote one for', () => {
    const rules = collectRules([
      axeFinding('static/color-contrast'),
      axeFinding(noPage?.id ?? '', { fix: `Fix it. See ${noPageDeque}` }),
    ]);
    expect(rules.find((r) => r.id === 'static/color-contrast')?.helpUri).toBe(contrast?.doc.url);
    expect(rules.find((r) => r.id === noPage?.id)?.helpUri).toBe(noPageDeque);
  });
});
