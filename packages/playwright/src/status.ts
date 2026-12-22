import type { Locator, Page } from '@playwright/test';
import type { Finding, Tier } from '@clear-a11y/core';
import type { HeardStatus } from '@clear-a11y/engine-at';

/** Options for one `a11y.status()` call. */
export interface A11yStatusOptions {
  /**
   * The control the action uses, such as the button it presses or the field it types into. Its own
   * label changing ("Copy" to "Copied") is then not taken as a message, and findings point at it.
   */
  trigger?: Locator;
  /**
   * How the action uses the control: `press` (a button or link), `input` (typing) or `change` (a
   * select, checkbox or radio). After typing or a change, only text that reads like a status
   * message counts. Default: from the control, or `press` without one.
   */
  action?: 'press' | 'input' | 'change';
  /** Name of the page's state in findings. Default "default". */
  state?: string;
  /** Lowest tier in `failing`. Default: the fixture's `failOn`. */
  failOn?: Tier | 'off';
  /**
   * After the page settles, keep listening this long (ms) while a timer the action started is
   * due, so a toast shown after a short delay is caught. Default 3000.
   */
  lateMs?: number;
  /** Check another page of the test (a popup) instead of the `page` fixture. */
  page?: Page;
}

/** What one `a11y.status()` call saw. */
export interface A11yStatusResult {
  url: string;
  state: string;
  /**
   * The action left the page (a new document loaded, or a client-side route changed the address).
   * Status messages are not judged then: scan the new page instead.
   */
  leftPage: boolean;
  /** What a screen reader would say after the action, in order (live regions and role="alert"). */
  announcements: HeardStatus[];
  /** Visible messages the action showed that nothing announced. */
  unannounced: string[];
  /** The 4.1.3 findings for the action, at every tier. */
  findings: Finding[];
  /** The findings that fail the test: at or above `failOn` and not in the baseline. */
  failing: Finding[];
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * True when what was announced says `expected`: a string is found in an announcement (case and
 * spacing ignored), a regular expression matches one. Without `expected`: something was announced
 * and no visible message went unannounced.
 */
export function announcedStatus(
  result: Pick<A11yStatusResult, 'leftPage' | 'announcements' | 'unannounced'>,
  expected?: string | RegExp,
): boolean {
  if (result.leftPage) return false;
  const said = result.announcements.map((a) => a.text);
  if (expected === undefined) return said.length > 0 && result.unannounced.length === 0;
  if (typeof expected === 'string') {
    const want = squash(expected);
    return said.some((t) => squash(t).includes(want));
  }
  return said.some((t) => {
    expected.lastIndex = 0;
    return expected.test(t);
  });
}

/** A readable account of what the action announced and showed, for matcher messages. */
export function describeStatus(
  result: Pick<A11yStatusResult, 'leftPage' | 'announcements' | 'unannounced'>,
): string {
  if (result.leftPage)
    return 'The action left the page (a new document or a changed address), so no status message was checked.';
  const heard = result.announcements.length
    ? result.announcements.map((a) => `  - ${a.politeness}: "${a.text}"`).join('\n')
    : '  (nothing)';
  const lines = [`Announced:\n${heard}`];
  if (result.unannounced.length)
    lines.push(
      `Shown on screen but not announced:\n${result.unannounced.map((t) => `  - "${t}"`).join('\n')}`,
    );
  return lines.join('\n');
}
