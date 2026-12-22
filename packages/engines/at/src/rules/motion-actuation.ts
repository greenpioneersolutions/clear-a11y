import type { RuleMeta } from '@clear-a11y/core';

export const motionActuationRule: RuleMeta = {
  id: 'at/motion-actuation',
  engine: 'engine-at',
  wcag: ['2.5.4'],
  tier: 'needs-review',
  title: 'Feature operated by device motion',
  description:
    'The page listens to device motion or orientation (devicemotion/deviceorientation) as soon as it loads, and simulated movement changes the page. Features triggered by shaking or tilting are unusable for people whose device is mounted on a wheelchair, and are triggered by accident by people with tremors. WCAG requires a normal control for the same function and a way to turn motion off; the engine tries the controls on the page, and a human confirms what it could not find.',
  fix: 'Offer a button for every motion-triggered action, and only start listening to motion after the user turns the feature on (keep it off by default, with a setting to disable it).',
};

/** Listener types on window (and document). */
export interface MotionInput {
  windowListeners: string[];
}

const MOTION = ['devicemotion', 'deviceorientation', 'deviceorientationabsolute'];

/** Pure analysis for at/motion-actuation: the motion events the page listens to on load. */
export function detectMotionActuation(input: MotionInput): string[] {
  return [...new Set(input.windowListeners.filter((t) => MOTION.includes(t)))];
}

/**
 * Names of controls the probe tries as a motion setting ("Disable motion actuation", "Tilt to
 * scroll", "Shake to undo"). Flipping one is still measured: motion must stop changing the page.
 */
export const MOTION_CONTROL_NAME =
  /\b(motion|tilt|tilting|shake|shaking|orientation|movement|gyroscope|accelerometer|sensors?|rotate|rotation)\b/i;

export function isMotionControl(name: string): boolean {
  return MOTION_CONTROL_NAME.test(name);
}

/**
 * Pure: true when a click changed some of the same content that simulated motion changed
 * (elements are compared by selector; changes the page makes by itself are left out before).
 */
export function changesSameContent(
  motionChanged: readonly string[],
  clickChanged: readonly string[],
): boolean {
  const set = new Set(motionChanged);
  return clickChanged.some((s) => set.has(s));
}

/** What the motion probe found on one page. */
export interface MotionProbe {
  /** The motion events the page listens to on load. */
  listeners: string[];
  /**
   * Elements simulated motion events changed (empty: motion changed nothing on the page);
   * undefined when the probe could not run.
   */
  changed?: string[];
  /** A control (or an enabled slider among the changed elements) that changes the same content. */
  alternative?: string;
  /** A control after which motion no longer changes the page. */
  disable?: string;
}

export interface MotionOutcome {
  message: string;
  question: string;
  /** The halves of 2.5.4 the probe could not find. */
  missing: Array<'control' | 'disable'>;
}

/**
 * Pure analysis for at/motion-actuation after the probe. 2.5.4 asks for both a user interface
 * alternative and a way to turn the motion response off:
 * - motion changed nothing on the page (a counter, analytics): nothing to report (ACT rules
 *   7677a9 and c249d5 pass a listener that causes no change to the content);
 * - both an alternative control and a working off setting were found: nothing to report;
 * - otherwise a question that names what was not found.
 */
export function motionActuationOutcome(p: MotionProbe): MotionOutcome | undefined {
  if (!p.listeners.length || p.changed?.length === 0) return undefined;
  if (p.alternative && p.disable) return undefined;
  const missing: MotionOutcome['missing'] = [];
  if (!p.alternative) missing.push('control');
  if (!p.disable) missing.push('disable');
  const listens = `The page listens to ${p.listeners.join(' and ')} as soon as it loads${p.changed ? `, and simulated device movement changed the page (${p.changed.slice(0, 3).join(', ')})` : ', so something on it reacts to shaking or tilting the device'}.`;
  const found = [
    p.alternative ? `"${p.alternative}" changes the same content` : '',
    p.disable ? `"${p.disable}" turns the motion response off` : '',
  ].filter(Boolean);
  const notFound = [
    p.alternative ? '' : 'a control that does the same thing',
    p.disable ? '' : 'a setting that turns the motion response off',
  ].filter(Boolean);
  const message = `${listens}${found.length ? ` ${found.join('; ')}.` : ''} The engine found no ${notFound.join(' and no ')}. People with a mounted device or tremors cannot use or avoid what motion does without both.`;
  const question =
    missing.length === 2
      ? 'Can everything that responds to moving the device also be done with a normal control, and can the motion response be turned off?'
      : missing[0] === 'disable'
        ? `${p.alternative ? `"${p.alternative}" changes the same content as moving the device. ` : ''}Can the motion response be turned off (a setting, or motion that stays off until the user turns it on), and does a control cover everything motion does?`
        : `${p.disable ? `"${p.disable}" turns the motion response off. ` : ''}Can everything that responds to moving the device also be done with a normal control?`;
  return { message, question, missing };
}
