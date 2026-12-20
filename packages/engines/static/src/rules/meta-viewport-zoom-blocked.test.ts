import {
  maximumScaleOf,
  metaViewportZoomBlockedRule,
  numericPrefix,
  parseViewportContent,
  userScalableAllowsZoom,
  viewportBlocksZoom,
} from './meta-viewport-zoom-blocked.js';

describe('static/meta-viewport-zoom-blocked', () => {
  it('has rule metadata', () => {
    expect(metaViewportZoomBlockedRule.id).toBe('static/meta-viewport-zoom-blocked');
    expect(metaViewportZoomBlockedRule.wcag).toEqual(['1.4.4']);
    expect(metaViewportZoomBlockedRule.tier).toBe('violation');
  });

  describe('parseViewportContent', () => {
    it('reads pairs separated by commas, semicolons or spaces, case-insensitively', () => {
      expect(parseViewportContent('width=device-width, USER-SCALABLE = no')).toEqual({
        userScalable: 'no',
      });
      expect(parseViewportContent('initial-scale=1; maximum-scale=1.5')).toEqual({
        maximumScale: '1.5',
      });
      expect(parseViewportContent('width=device-width maximum-scale=3 user-scalable=yes')).toEqual({
        maximumScale: '3',
        userScalable: 'yes',
      });
    });

    it('lets a later key win and skips empty values', () => {
      expect(parseViewportContent('maximum-scale=1, maximum-scale=5')).toEqual({
        maximumScale: '5',
      });
      expect(parseViewportContent('user-scalable=')).toEqual({});
    });
  });

  it('reads numeric prefixes like strtod', () => {
    expect(numericPrefix('1.5x')).toBe(1.5);
    expect(numericPrefix('-1')).toBe(-1);
    expect(numericPrefix('.5')).toBe(0.5);
    expect(numericPrefix('invalid')).toBeNull();
  });

  it('maps user-scalable values like ACT b4f0c3 and Chromium', () => {
    for (const v of ['yes', 'device-width', 'DEVICE-HEIGHT', '1', '5', '-1', '-3'])
      expect(userScalableAllowsZoom(v)).toBe(true);
    for (const v of ['no', '0', '0.5', '-0.5', 'invalid', 'false'])
      expect(userScalableAllowsZoom(v)).toBe(false);
  });

  it('maps maximum-scale values like ACT b4f0c3 and Chromium', () => {
    expect(maximumScaleOf('device-width')).toBe(10);
    expect(maximumScaleOf('yes')).toBe(1);
    expect(maximumScaleOf('no')).toBe(0);
    expect(maximumScaleOf('invalid')).toBe(0);
    expect(maximumScaleOf('-1')).toBeNull();
    expect(maximumScaleOf('2.0')).toBe(2);
  });

  // Every ACT b4f0c3 passed and failed example (approved and proposed versions).
  it.each([
    'user-scalable=yes',
    'maximum-scale=2.0',
    'maximum-scale=-1',
    'user-scalable=5',
    'maximum-scale=device-width',
    'width=device-width, initial-scale=1',
    '',
  ])('passes "%s"', (content) => {
    expect(viewportBlocksZoom(content)).toBeNull();
  });

  it.each([
    ['user-scalable=no', 'user-scalable'],
    ['user-scalable=yes, initial-scale=0.8, maximum-scale=1.5', 'maximum-scale'],
    ['maximum-scale=1.0', 'maximum-scale'],
    ['maximum-scale=yes', 'maximum-scale'],
    ['user-scalable=0.5', 'user-scalable'],
    ['user-scalable=invalid', 'user-scalable'],
    ['maximum-scale=invalid', 'maximum-scale'],
  ])('fails "%s" on %s', (content, property) => {
    expect(viewportBlocksZoom(content)?.property).toBe(property);
  });
});
