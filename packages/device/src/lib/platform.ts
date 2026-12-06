import type { Platform } from '../types.js';

/** Platform from an app build's extension: .apk/.aab is Android; .app/.ipa is iOS. */
export function platformFromApp(app: string | undefined): Platform | undefined {
  if (!app) return undefined;
  const lower = app.toLowerCase().replace(/[/\\]+$/, '');
  if (lower.endsWith('.apk') || lower.endsWith('.aab')) return 'android';
  if (lower.endsWith('.app') || lower.endsWith('.ipa')) return 'ios';
  return undefined;
}
