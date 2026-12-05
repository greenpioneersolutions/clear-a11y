import { duplicateLandmarks, parseLandmark } from '../lib/spoken.js';
import { landmarkNavigationRule } from './landmark-navigation.js';

describe('at/landmark-navigation', () => {
  it('has rule metadata', () => {
    expect(landmarkNavigationRule.id).toBe('at/landmark-navigation');
    expect(landmarkNavigationRule.wcag).toEqual(['1.3.1']);
    expect(landmarkNavigationRule.tier).toBe('needs-review');
  });

  it('parses landmark announcements', () => {
    expect(parseLandmark('navigation, Main')).toEqual({ role: 'navigation', name: 'Main' });
    expect(parseLandmark('banner')).toEqual({ role: 'banner', name: '' });
    expect(parseLandmark('heading, Shop, level 1')).toBeUndefined();
  });

  it('finds landmarks of one kind that share a name, or have none', () => {
    const nav1 = { role: 'navigation', name: '' };
    const nav2 = { role: 'navigation', name: '' };
    expect(duplicateLandmarks([{ role: 'banner', name: '' }, nav1, nav2])).toEqual([
      { landmark: nav2, same: [nav1] },
    ]);
  });

  it('ignores unnamed forms and regions: without a name they are not landmarks', () => {
    // HTML-AAM and WAI-ARIA: a form or region is a landmark only when it has an accessible name.
    // The virtual screen reader still says "form", but real screen readers don't list it.
    expect(
      duplicateLandmarks([
        { role: 'form', name: '' },
        { role: 'form', name: '' },
        { role: 'region', name: '' },
        { role: 'region', name: '' },
      ]),
    ).toEqual([]);
    const a = { role: 'form', name: 'Search' };
    const b = { role: 'form', name: 'Search' };
    expect(duplicateLandmarks([a, b])).toEqual([{ landmark: b, same: [a] }]);
  });

  it('accepts repeated landmarks with distinct names', () => {
    expect(
      duplicateLandmarks([
        { role: 'navigation', name: 'Main' },
        { role: 'navigation', name: 'Footer' },
        { role: 'main', name: '' },
      ]),
    ).toEqual([]);
  });
});
