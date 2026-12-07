import type { Platform } from '../types.js';

/** Drops trailing "/" and "\\" characters (a loop, not a regex, so long inputs stay linear). */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && (value[end - 1] === '/' || value[end - 1] === '\\')) end--;
  return value.slice(0, end);
}

/** Platform from an app build's extension: .apk/.aab is Android; .app/.ipa is iOS. */
export function platformFromApp(app: string | undefined): Platform | undefined {
  if (!app) return undefined;
  const lower = trimTrailingSlashes(app.toLowerCase());
  if (lower.endsWith('.apk') || lower.endsWith('.aab')) return 'android';
  if (lower.endsWith('.app') || lower.endsWith('.ipa')) return 'ios';
  return undefined;
}
