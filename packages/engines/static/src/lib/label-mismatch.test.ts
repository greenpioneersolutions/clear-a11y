import type { LabelPiece } from '@clear-a11y/browser/page-helpers';
import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  labelMismatchSelectors,
  refineLabelMismatch,
  refineLabelMismatches,
} from './label-mismatch.js';

const finding = (tier: Tier, ruleId = 'static/label-content-name-mismatch'): Finding =>
  createFinding({
    ruleId,
    wcag: ['2.5.3'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
    target: { selector: 'body > button' },
    message: 'Elements must have their visible text as part of their accessible name',
    evidence: { data: { axeRule: 'label-content-name-mismatch' } },
    ...(tier === 'needs-review' ? { question: 'Does the accessible name contain the label?' } : {}),
  });

const text = (t: string, fontFamily = 'system-ui, sans-serif'): LabelPiece => ({
  kind: 'text',
  from: 'node',
  text: t,
  width: t.length * 8,
  height: 20,
  fontSize: 16,
  fontFamily,
  clips: [],
});

describe('refineLabelMismatch', () => {
  it('drops a result about a word drawn in an icon font (ACT 2ee8b8, Passed Example 6)', () => {
    expect(refineLabelMismatch(finding('violation'), [text('search', '"Material Icons"')])).toBe(
      undefined,
    );
  });

  it('drops a result about one letter used as a symbol (ACT 2ee8b8, Passed Example 5)', () => {
    expect(refineLabelMismatch(finding('needs-review'), [text('X')])).toBe(undefined);
  });

  it('keeps a result about a lone digit, which people say (ACT 2ee8b8, Failed Example 15)', () => {
    const v = finding('violation');
    expect(refineLabelMismatch(v, [text('1')])).toBe(v);
  });

  it('lowers a violation to needs-review when part of the text is an icon', () => {
    const r = refineLabelMismatch(finding('violation'), [
      text('search', '"Material Icons"'),
      text(' Find items'),
    ]);
    expect(r?.tier).toBe('needs-review');
    expect(r?.question).toContain('icon font');
    expect(r?.evidence.data).toMatchObject({ iconFont: true });
  });

  it("keeps axe's result for ordinary text, and when the text could not be read", () => {
    const v = finding('violation');
    expect(refineLabelMismatch(v, [text('ACT rules')])).toBe(v);
    expect(refineLabelMismatch(v, undefined)).toBe(v);
    expect(refineLabelMismatch(v, [])).toBe(v);
  });

  it('leaves other rules alone', () => {
    const other = finding('violation', 'static/button-name');
    expect(refineLabelMismatch(other, [text('X')])).toBe(other);
  });

  it('refines a list by selector', () => {
    const list = [finding('violation'), finding('violation', 'static/button-name')];
    expect(labelMismatchSelectors(list)).toEqual(['body > button']);
    const out = refineLabelMismatches(list, new Map([['body > button', [text('X')]]]));
    expect(out.map((f) => f.ruleId)).toEqual(['static/button-name']);
  });
});

describe('label mismatches in scripts written without spaces (#205)', () => {
  const v = finding('violation');

  it("drops axe's result when the Thai, Japanese or Chinese label is a word of the name", () => {
    expect(refineLabelMismatch(v, [text('ค้นหา')], { name: 'ค้นหาสินค้า', lang: 'th' })).toBe(
      undefined,
    );
    expect(refineLabelMismatch(v, [text('検索')], { name: '商品を検索', lang: 'ja' })).toBe(
      undefined,
    );
    expect(refineLabelMismatch(v, [text('搜索')], { name: '搜索商品', lang: 'zh' })).toBe(
      undefined,
    );
  });

  it('keeps a real mismatch, and space-separated labels, as axe reported them', () => {
    expect(refineLabelMismatch(v, [text('ค้นหา')], { name: 'ไปที่หน้าแรก', lang: 'th' })).toBe(v);
    // Not an unspaced script: axe's word comparison stands.
    expect(refineLabelMismatch(v, [text('Search')], { name: 'Find Search', lang: 'en' })).toBe(v);
    expect(refineLabelMismatch(v, [text('ค้นหา')], { name: '', lang: 'th' })).toBe(v);
    expect(refineLabelMismatch(v, [text('ค้นหา')], null)).toBe(v);
  });

  it('passes the context read for each selector', () => {
    const out = refineLabelMismatches(
      [v],
      new Map([['body > button', [text('ค้นหา')]]]),
      new Map([['body > button', { name: 'ค้นหาสินค้า', lang: 'th' }]]),
    );
    expect(out).toEqual([]);
  });
});
