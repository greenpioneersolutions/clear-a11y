import type { RuleMeta } from '@clear-a11y/core';

export const windowOpenedOnLoadRule: RuleMeta = {
  id: 'keyboard/window-opened-on-load',
  engine: 'engine-keyboard',
  wcag: ['3.2.1'],
  tier: 'likely',
  title: 'A new window opens when the page loads',
  description:
    'The page asks to open a new window (a popup or a new tab) by itself while it loads, before the user has done anything (failure F52). Screen reader and screen magnifier users may not notice that a new window took over, and the Back button no longer brings them back to where they were.',
  fix: 'Do not open windows when a page loads. Show the content in the page instead, or open it only when the user activates a link or button that says it opens a new window.',
};

/** What the page did while it loaded, before any user action. */
export interface WindowOpenedOnLoadInput {
  /** URLs passed to `window.open()` during the load (answered with `null`: no window opened). */
  opened: string[];
  /** Windows that really opened (Playwright `popup` event), closed at once. */
  popups: string[];
}

export interface WindowOpenedOnLoad {
  /** The windows asked for, in order, without repeats (`about:blank` when no URL was given). */
  windows: string[];
  /** How the page asked: `window.open()`, or a popup that opened another way. */
  via: ('window.open' | 'popup')[];
}

/** Most windows listed in one finding. */
const MAX_WINDOWS = 5;

/**
 * Pure analysis for keyboard/window-opened-on-load (F52, SC 3.2.1): any window the page asks for
 * while it loads. `likely`, not `violation`: a `window.open()` answered with `null` is a request,
 * and a real browser's popup blocker may stop it, so it is not proof that a user saw a window.
 */
export function detectWindowOpenedOnLoad(
  input: WindowOpenedOnLoadInput,
): WindowOpenedOnLoad | null {
  const windows: string[] = [];
  const via: WindowOpenedOnLoad['via'] = [];
  const add = (url: string, how: 'window.open' | 'popup') => {
    const target = url.trim() || 'about:blank';
    if (windows.includes(target) || windows.length >= MAX_WINDOWS) return;
    windows.push(target);
    if (!via.includes(how)) via.push(how);
  };
  for (const url of input.opened) add(url, 'window.open');
  for (const url of input.popups) add(url, 'popup');
  return windows.length ? { windows, via } : null;
}
