import { createFinding, findingId, type Finding } from '@clear-a11y/core';
import { applySharedSelectors } from './shared-selectors.js';

const make = (selector: string): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'Image has no alternative text.',
  });

describe('applySharedSelectors', () => {
  it('rewrites a mapped selector and keeps the axe selector as evidence', () => {
    const [out] = applySharedSelectors([make('img:nth-child(2)')], { 'img:nth-child(2)': '#hero' });
    expect(out?.target.selector).toBe('#hero');
    expect(out?.evidence.data?.axeSelector).toBe('img:nth-child(2)');
  });

  it('leaves findings whose selector is not in the map unchanged (same object)', () => {
    const f = make('img');
    const [out] = applySharedSelectors([f], { other: '#x' });
    expect(out).toBe(f);
  });

  it('leaves a finding unchanged when the shared selector equals the axe selector', () => {
    const f = make('#hero');
    expect(applySharedSelectors([f], { '#hero': '#hero' })[0]).toBe(f);
  });

  it('recomputes the id from the rule and the new selector', () => {
    const f = make('img:nth-child(2)');
    const [out] = applySharedSelectors([f], { 'img:nth-child(2)': '#hero' });
    expect(out?.id).toBe(findingId(make('#hero')));
    expect(out?.id).not.toBe(f.id);
  });

  it('rewrites a target inside a frame when the page mapped it', () => {
    const [out] = applySharedSelectors([make('iframe >>> img')], {
      'iframe >>> img': '#gallery-frame >>> #side-view',
    });
    expect(out?.target.selector).toBe('#gallery-frame >>> #side-view');
    expect(out?.evidence.data?.axeSelector).toBe('iframe >>> img');
  });

  it('keeps a shadow-root target the page did not map', () => {
    const f = make('my-el >>> img');
    expect(applySharedSelectors([f], { 'iframe >>> img': '#x >>> #y' })[0]).toBe(f);
  });

  it('returns an empty array for empty input', () => {
    expect(applySharedSelectors([], { a: 'b' })).toEqual([]);
  });
});
