import { NEVER_PRESS_PHRASES } from '@clear-a11y/core';
import {
  durationMs,
  frequencyTrialValues,
  DESTRUCTIVE_CONTROL_NAME,
  isControlPanelOpenerName,
  isDestructiveControlName,
  isFrequencyApplyName,
  isFrequencyFieldName,
  isMovingContent,
  isPagePauseControlName,
  isPauseControlName,
  isRevealedPauseControlName,
  MAX_FALLBACK_TRIALS,
  motionVerdict,
  motionWithoutPauseRule,
  pickMoving,
  pickRevealedAction,
  planFallbackTrials,
  updateRateLowered,
  type FallbackControl,
  type MotionEntry,
} from './motion-without-pause.js';

const entry = (over: Partial<MotionEntry> = {}): MotionEntry => ({
  id: 0,
  ancestors: [],
  selector: '#ticker',
  source: 'animation',
  infinite: true,
  activeMs: null,
  bursts: 0,
  mutations: 0,
  spanMs: 0,
  inCarousel: false,
  width: 600,
  height: 40,
  progressLike: false,
  otherText: 400,
  ...over,
});

describe('visual/motion-without-pause', () => {
  it('has rule metadata', () => {
    expect(motionWithoutPauseRule.id).toBe('visual/motion-without-pause');
    expect(motionWithoutPauseRule.wcag).toEqual(['2.2.2']);
  });

  describe('isMovingContent', () => {
    it('detects the barrier: an endless or long animation', () => {
      expect(isMovingContent(entry(), 2000)).toBe(true);
      expect(isMovingContent(entry({ infinite: false, activeMs: 12_000 }), 2000)).toBe(true);
    });

    it('ignores animations of five seconds or less (the SC allows them)', () => {
      expect(isMovingContent(entry({ infinite: false, activeMs: 5000 }), 2000)).toBe(false);
    });

    it('detects repeated script changes, continuous changes, and a carousel turning once', () => {
      const m = { source: 'mutation' as const, infinite: false };
      expect(isMovingContent(entry({ ...m, bursts: 2, mutations: 2 }), 2000)).toBe(true);
      expect(isMovingContent(entry({ ...m, bursts: 1, mutations: 60, spanMs: 1900 }), 2000)).toBe(
        true,
      );
      expect(
        isMovingContent(entry({ ...m, bursts: 1, mutations: 2, inCarousel: true }), 5000),
      ).toBe(true);
      // One change outside a carousel (late rendering, a one-off update) is not motion.
      expect(isMovingContent(entry({ ...m, bursts: 1, mutations: 3, spanMs: 20 }), 2000)).toBe(
        false,
      );
    });

    it('exempts loading indicators, tiny dots and content shown on its own', () => {
      expect(isMovingContent(entry({ progressLike: true }), 2000)).toBe(false);
      expect(isMovingContent(entry({ width: 10, height: 10 }), 2000)).toBe(false);
      expect(isMovingContent(entry({ otherText: 0 }), 2000)).toBe(false);
    });
  });

  it('keeps only the innermost of nested moving elements', () => {
    const picked = pickMoving(
      [
        entry({ id: 0, selector: '#wrap', source: 'mutation', bursts: 3, infinite: false }),
        entry({ id: 1, selector: '#ticker', ancestors: [0] }),
        entry({ id: 2, selector: '#static', infinite: false, activeMs: 300 }),
      ],
      2000,
    );
    expect(picked.map((e) => e.selector)).toEqual(['#ticker']);
  });

  describe('motionVerdict', () => {
    it('is likely without a control or reduced-motion support', () => {
      expect(motionVerdict({ control: 'none', stopsWithReducedMotion: false })).toBe('likely');
    });

    it('asks for review when only reduced motion stops it, or the control may not work', () => {
      expect(motionVerdict({ control: 'none', stopsWithReducedMotion: true })).toBe('needs-review');
      expect(motionVerdict({ control: 'unverified', stopsWithReducedMotion: false })).toBe(
        'needs-review',
      );
    });

    it('does not flag the correct pattern: a control that really stops it', () => {
      expect(motionVerdict({ control: 'works', stopsWithReducedMotion: false })).toBeNull();
    });
  });

  it('recognises pause, stop and hide controls by name', () => {
    for (const name of ['Pause', 'Pause slideshow', 'Stop animation', 'Hide ticker', 'Close']) {
      expect(isPauseControlName(name)).toBe(true);
    }
    expect(isPauseControlName('Autoplay: on')).toBe(true);
    expect(isPauseControlName('Next slide')).toBe(false);
    expect(isPauseControlName('Read more')).toBe(false);
  });

  it('recognises page-wide pause controls, including the W3C ACT efbfc7 names', () => {
    for (const name of [
      'Pause changes',
      'Stop changes',
      'Hide changing content',
      'Pause updates',
      'Pause',
      'Stop all',
      'Pause all animations',
      'Stop the carousel',
    ]) {
      expect(isPagePauseControlName(name)).toBe(true);
    }
  });

  it('does not take unrelated buttons elsewhere on the page for a pause control', () => {
    for (const name of [
      'Close',
      'Hide details',
      'Hide password',
      'Dismiss',
      'Stop sharing',
      'Next slide',
    ]) {
      expect(isPagePauseControlName(name)).toBe(false);
    }
  });

  it('reads long names quickly and leaves them out', () => {
    const long = `pause ${'x '.repeat(5000)}animation`;
    const start = Date.now();
    expect(isPagePauseControlName(long)).toBe(false);
    expect(isPagePauseControlName(`pause${' '.repeat(190)}`)).toBe(true);
    expect(Date.now() - start).toBeLessThan(200);
  });

  describe('fallback controls: frequency settings and pause controls behind an opener', () => {
    const button = (name: string, over: Partial<FallbackControl> = {}): FallbackControl => ({
      selector: `#${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
      name,
      kind: 'button',
      distance: 1,
      expands: false,
      ...over,
    });
    const field = (name: string, over: Partial<FallbackControl> = {}): FallbackControl => ({
      selector: '#interval',
      name,
      kind: 'field',
      fieldType: 'text',
      value: '',
      min: null,
      max: null,
      nearButtons: [],
      distance: 1,
      expands: false,
      ...over,
    });

    it('recognises fields that set how often content updates', () => {
      for (const name of [
        'Content change frequency (seconds):',
        'Update every',
        'Refresh interval',
        'Slide delay',
        'Scroll speed',
        'How often should prices refresh?',
      ]) {
        expect(isFrequencyFieldName(name)).toBe(true);
      }
      for (const name of ['Email address', 'Search', 'Quantity', 'Every field is required']) {
        expect(isFrequencyFieldName(name)).toBe(false);
      }
    });

    it('recognises the button that applies a frequency setting, never a destructive one', () => {
      for (const name of ['Change frequency', 'Apply', 'Set', 'Update speed', 'Save']) {
        expect(isFrequencyApplyName(name)).toBe(true);
      }
      for (const name of ['Delete', 'Reset interval', 'Submit order', 'Next slide']) {
        expect(isFrequencyApplyName(name)).toBe(false);
      }
    });

    it('recognises same-page openers that may hold motion controls (ACT efbfc7 example 5)', () => {
      for (const name of [
        'Control changes',
        'Settings',
        'Live update settings',
        'Display options',
        'Playback',
        'Accessibility preferences',
      ]) {
        expect(isControlPanelOpenerName(name)).toBe(true);
      }
      // Pause-like names were tried already; destructive and unrelated names are never pressed.
      for (const name of [
        'Pause changes',
        'Clear settings',
        'Reset preferences',
        'Sign out',
        'Delete options',
        'Next slide',
        'Read more',
      ]) {
        expect(isControlPanelOpenerName(name)).toBe(false);
      }
    });

    it('flags destructive-looking controls, and treats an overlong name as unsafe', () => {
      for (const name of ['Delete account', 'Log out', 'Sign out', 'Buy now', 'Send', 'Clear']) {
        expect(isDestructiveControlName(name)).toBe(true);
      }
      expect(isDestructiveControlName('Settings')).toBe(false);
      expect(isDestructiveControlName('x'.repeat(201))).toBe(true);
    });

    it('keeps a pattern that reads any separator between words', () => {
      const re = new RegExp(DESTRUCTIVE_CONTROL_NAME.source, 'i');
      for (const name of [
        'Log\u00a0out',
        'close_my_account',
        'share-link',
        'Sign - out',
        'print\tpage',
      ]) {
        expect(re.test(name), name).toBe(true);
      }
      for (const name of ['Shared spaces', 'Reporting period', 'Settings'])
        expect(re.test(name), name).toBe(false);
    });

    it('refuses every phrase of the never-press list every engine shares (#119)', () => {
      for (const phrase of NEVER_PRESS_PHRASES) {
        expect(isDestructiveControlName(phrase), phrase).toBe(true);
      }
      // Words the shared list brought that this check's own list lacked before.
      for (const name of ['Wipe', 'Destroy', 'Close my account', 'Transfer', 'Donate']) {
        expect(isDestructiveControlName(name), name).toBe(true);
        expect(isControlPanelOpenerName(`${name} settings`), name).toBe(false);
      }
    });

    it('recognises pause and motion toggles that an opener revealed', () => {
      for (const name of ['Pause changes', 'Hide changes', 'Autoplay', 'Live updates off']) {
        expect(isRevealedPauseControlName(name)).toBe(true);
      }
      for (const name of ['Dismiss', 'Close', 'Stop sharing', 'Delete updates']) {
        expect(isRevealedPauseControlName(name)).toBe(false);
      }
    });

    it('reads durations from option labels', () => {
      expect(durationMs('1 second')).toBe(1_000);
      expect(durationMs('Every 30 seconds')).toBe(30_000);
      expect(durationMs('5 minutes')).toBe(300_000);
      expect(durationMs('500ms')).toBe(500);
      expect(durationMs('10s')).toBe(10_000);
      expect(durationMs('every second')).toBe(1_000);
      expect(durationMs('1 hour')).toBe(3_600_000);
      expect(durationMs('Slow')).toBeNull();
      expect(durationMs('10 items')).toBeNull();
    });

    it('reads long labels quickly and leaves them out', () => {
      const long = `${'9'.repeat(5000)} ${'every '.repeat(5000)}`;
      const start = Date.now();
      expect(durationMs(long)).toBeNull();
      expect(isFrequencyFieldName(`${'speed '.repeat(5000)}`)).toBe(false);
      expect(isControlPanelOpenerName(`settings ${'x'.repeat(5000)}`)).toBe(false);
      expect(isDestructiveControlName(`${'clear'.repeat(5000)}`)).toBe(true);
      expect(Date.now() - start).toBeLessThan(200);
    });

    it('tries the slowest option of a select: an "off" option first, then the longest', () => {
      const select = field('Update every', {
        fieldType: 'select',
        value: '1',
        options: [
          { value: '1', label: '1 second' },
          { value: '30', label: '30 seconds' },
          { value: '300', label: '5 minutes' },
        ],
      });
      expect(frequencyTrialValues(select)).toEqual(['300']);
      const withOff = field('Refresh', {
        fieldType: 'select',
        value: 'fast',
        options: [
          { value: 'fast', label: 'Fast' },
          { value: 'slow', label: 'Slow' },
          { value: 'never', label: 'Never' },
        ],
      });
      expect(frequencyTrialValues(withOff)).toEqual(['never', 'slow']);
    });

    it('tries a long interval, a low speed, or both when the name does not say', () => {
      // ACT efbfc7 passed example 4: seconds between updates, typed into a text field.
      expect(frequencyTrialValues(field('Content change frequency (seconds):'))).toEqual(['60']);
      expect(frequencyTrialValues(field('Refresh interval (ms)'))).toEqual(['60000']);
      expect(
        frequencyTrialValues(field('Delay in seconds', { fieldType: 'number', min: 1, max: 20 })),
      ).toEqual(['20']);
      expect(
        frequencyTrialValues(field('Scroll speed', { fieldType: 'range', min: 1, max: 10 })),
      ).toEqual(['1']);
      expect(frequencyTrialValues(field('Update frequency'))).toEqual(['60', '0']);
    });

    it('plans frequency fields first, then openers, closest first, capped', () => {
      const trials = planFallbackTrials([
        button('Settings', { distance: 3 }),
        button('Control changes', { distance: 1, expands: true }),
        button('Delete', { distance: 0 }),
        field('Content change frequency (seconds):', {
          nearButtons: [
            { selector: '#delete', name: 'Delete' },
            { selector: '#change', name: 'Change frequency' },
          ],
        }),
        field('Email address', { selector: '#email' }),
      ]);
      expect(trials).toEqual([
        {
          kind: 'frequency',
          field: '#interval',
          name: 'Content change frequency (seconds):',
          value: '60',
          apply: '#change',
        },
        { kind: 'opener', opener: '#control-changes', name: 'Control changes' },
        { kind: 'opener', opener: '#settings', name: 'Settings' },
      ]);
      expect(trials.length).toBeLessThanOrEqual(MAX_FALLBACK_TRIALS);
      expect(planFallbackTrials([button('Settings')], 0)).toEqual([]);
      // Nothing to try on ACT efbfc7 failed example 1: no controls at all.
      expect(planFallbackTrials([])).toEqual([]);
    });

    it('presses the revealed pause control (ACT efbfc7 example 5), else a revealed frequency field', () => {
      expect(
        pickRevealedAction([button('Dismiss'), button('Pause changes'), button('Hide changes')]),
      ).toEqual({ kind: 'pause', selector: '#pause-changes', name: 'Pause changes' });
      expect(
        pickRevealedAction([
          button('Done'),
          field('Update every', {
            fieldType: 'select',
            value: '5',
            options: [
              { value: '5', label: '5 seconds' },
              { value: '60', label: '1 minute' },
            ],
          }),
        ]),
      ).toEqual({
        kind: 'frequency',
        field: '#interval',
        name: 'Update every',
        value: '60',
        apply: null,
      });
      expect(pickRevealedAction([button('Dismiss'), button('Delete all')])).toBeNull();
    });

    it('counts an update rate that at least halved, measured over the windows', () => {
      expect(
        updateRateLowered({ bursts: 4, observeMs: 2100 }, { bursts: 0, observeMs: 2100 }),
      ).toBe(true);
      expect(
        updateRateLowered({ bursts: 4, observeMs: 2100 }, { bursts: 2, observeMs: 2100 }),
      ).toBe(true);
      expect(
        updateRateLowered({ bursts: 4, observeMs: 2100 }, { bursts: 3, observeMs: 2100 }),
      ).toBe(false);
      // One change before is no rate to compare with.
      expect(
        updateRateLowered({ bursts: 1, observeMs: 2100 }, { bursts: 0, observeMs: 2100 }),
      ).toBe(false);
    });
  });
});
