import type { Finding } from '@clear-a11y/core';

const NO_AUTOPLAY_AUDIO = 'static/no-autoplay-audio';

/** What the page offers to stop one autoplaying `<audio>` or `<video>`, read in the page. */
export interface AutoplayControlsRead {
  /** The element shows the browser's own controls (`controls`), which can pause it and mute it. */
  nativeControls: boolean;
  /**
   * Accessible names (`aria-label`, `aria-labelledby`, text, `value`, `title`) of the visible,
   * enabled buttons, switches and checkboxes on the page that may control it (the first 200).
   */
  names: string[];
  /** One of those controls names the element in `aria-controls`. */
  controlsIt: boolean;
}

/**
 * Pure: a control name that pauses, stops or mutes sound, or sets its volume. "Play" alone is not
 * enough: 1.4.2 asks for a way to pause or stop the audio, or to control its volume.
 */
export function isStopControlName(name: string): boolean {
  return /\b(?:pause|stop|mute|unmute|volume)\b/i.test(name.slice(0, 200));
}

/**
 * Selectors of axe's `no-autoplay-audio` questions (`needs-review`: axe couldn't read how long the
 * media plays). Violations are left alone. Targets in shadow roots or frames are left alone.
 */
export function autoplayQuestionSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === NO_AUTOPLAY_AUDIO &&
            f.tier === 'needs-review' &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ];
}

/**
 * Pure: the page gives a way to stop the sound (SC 1.4.2, ACT 80f0bf): the browser's own controls,
 * a control that names the media in `aria-controls`, or a visible button named pause, stop, mute,
 * unmute or volume.
 */
export function hasStopControl(read: AutoplayControlsRead | null | undefined): boolean {
  if (!read) return false;
  return read.nativeControls || read.controlsIt || read.names.some(isStopControlName);
}

/**
 * Drops axe's `no-autoplay-audio` question when the page gives a way to stop the sound (ACT
 * 80f0bf, Passed Example 3: custom Play and Mute buttons). Media with no such control keeps the
 * question, and so does media the page couldn't be read for.
 */
export function settleAutoplayQuestions(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, AutoplayControlsRead | null>,
): Finding[] {
  return findings.filter(
    (f) =>
      f.ruleId !== NO_AUTOPLAY_AUDIO ||
      f.tier !== 'needs-review' ||
      !hasStopControl(reads.get(f.target.selector)),
  );
}

/**
 * Runs in the page: for each selector naming an `<audio>` or `<video>`, whether it shows its own
 * controls, and the names of the visible, enabled buttons, switches and checkboxes on the page
 * (see `AutoplayControlsRead`). Null for anything else. Self-contained (serialized into the
 * page); needs the page helpers.
 */
export function collectAutoplayControls(
  selectors: readonly string[],
): Array<AutoplayControlsRead | null> {
  const h = window.__clearA11y;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const textOfIds = (ids: string | null) =>
    clean(
      (ids ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
  const nameOf = (el: Element) =>
    clean(
      [
        el.getAttribute('aria-label'),
        textOfIds(el.getAttribute('aria-labelledby')),
        el instanceof HTMLElement ? el.innerText : el.textContent,
        el instanceof HTMLInputElement ? el.value : '',
        el.getAttribute('title'),
      ].join(' '),
    ).slice(0, 200);
  const controls = Array.from(
    document.querySelectorAll(
      'button, [role="button"], [role="switch"], input[type="button"], input[type="checkbox"]',
    ),
  )
    .filter(
      (el) =>
        !(el as HTMLButtonElement).disabled &&
        el.getAttribute('aria-disabled') !== 'true' &&
        !el.closest('[aria-hidden="true"], [inert]') &&
        (h ? h.isVisible(el) : true),
    )
    .slice(0, 200);
  return selectors.map((sel): AutoplayControlsRead | null => {
    const media = h ? h.query(sel) : null;
    if (!(media instanceof HTMLMediaElement)) return null;
    const id = media.id;
    return {
      nativeControls: media.controls,
      controlsIt:
        !!id &&
        controls.some((c) => clean(c.getAttribute('aria-controls')).split(' ').includes(id)),
      names: controls.map(nameOf).filter(Boolean),
    };
  });
}
