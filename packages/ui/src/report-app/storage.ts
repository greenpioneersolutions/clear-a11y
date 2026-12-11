import type { GroupBy } from '../types.js';

/** Per browser, not per report (RFC 0003: "remembered per browser"). */
const KEY = 'clear-a11y:report-group';

export function loadGroup(): GroupBy {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === 'page' || value === 'wcag' ? value : 'problem';
  } catch {
    return 'problem';
  }
}

export function saveGroup(group: GroupBy): void {
  try {
    window.localStorage.setItem(KEY, group);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}
