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
