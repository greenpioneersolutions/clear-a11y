import { installVisualProbe } from './probe.js';
import { TEXT_SPACING_CSS } from './text-spacing-style.js';

describe('TEXT_SPACING_CSS', () => {
  it('is the style sheet the in-page probe adds for its text spacing checks', () => {
    // The runner injects TEXT_SPACING_CSS into replays of a recorded flow (ADR 0035, Amendment
    // 6); the probe runs in the page with its own copy. Both must apply the same spacing.
    expect(installVisualProbe.toString()).toContain(TEXT_SPACING_CSS);
  });

  it('sets the four WCAG 1.4.12 metrics with !important', () => {
    for (const rule of [
      'line-height:1.5!important',
      'letter-spacing:0.12em!important',
      'word-spacing:0.16em!important',
      'p{margin-bottom:2em!important}',
    ])
      expect(TEXT_SPACING_CSS).toContain(rule);
    expect(TEXT_SPACING_CSS.startsWith('*,*::before,*::after{')).toBe(true);
  });
});
