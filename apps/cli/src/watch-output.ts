import { diffToText } from '@clear-a11y/reporter';
import type { WatchEvent } from '@clear-a11y/runner';

export interface WatchOutputOptions {
  color?: boolean;
  /** Findings listed per section. Default 5: watch output should stay short. */
  max?: number;
  /** Clock, for tests. */
  now?: () => Date;
}

const pathOf = (url: string, base: string) => {
  try {
    const u = new URL(url);
    return u.origin === new URL(base).origin ? `${u.pathname}${u.search}` : url;
  } catch {
    return url;
  }
};

const list = (items: readonly string[], max = 3) =>
  items.length <= max
    ? items.join(', ')
    : `${items.slice(0, max).join(', ')} and ${items.length - max} more`;

/** One watch event as terminal text (empty string for events that print nothing). */
export function renderWatchEvent(
  event: WatchEvent,
  baseUrl: string,
  options: WatchOutputOptions = {},
): string {
  const time = (options.now ?? (() => new Date()))().toTimeString().slice(0, 8);
  const dim = (t: string) => (options.color ? `\u001b[2m${t}\u001b[0m` : t);
  const stamp = dim(`[${time}]`);
  switch (event.type) {
    case 'ready':
      return [
        `Watching ${event.watching.join(', ')} for changes. Scanning ${event.baseUrl}${event.booted ? ' (dev server started with --boot)' : ''}. Press Ctrl+C to stop.`,
        ...event.notes.map((n) => `Note: ${n}`),
        '',
      ].join('\n');
    case 'scanning': {
      const what = event.files.length ? `${list(event.files)} changed` : 'Initial scan';
      const where = list(event.urls.map((u) => pathOf(u, baseUrl)));
      return `${stamp} ${what} -> scanning ${where}\n`;
    }
    case 'skipped':
      return `${stamp} ${list(event.files)} changed; no route to scan. ${event.notes.join(' ')}\n`;
    case 'scanned': {
      const secs = (event.durationMs / 1000).toFixed(1);
      const where = list(event.urls.map((u) => pathOf(u, baseUrl)));
      const failed = event.result.pages.filter((p) => p.error);
      const lines = [
        `${stamp} Scanned ${where} in ${secs}s`,
        diffToText(event.diff, {
          color: options.color === true,
          maxPerList: options.max ?? 5,
        }).trimEnd(),
        ...failed.map(
          (p) => `! ${pathOf(p.url, baseUrl)} did not load: ${p.error}. Is the dev server running?`,
        ),
        ...(event.firstScan.length && event.files.length
          ? [dim(`First scan of ${list(event.firstScan.map((u) => pathOf(u, baseUrl)))}.`)]
          : []),
        '',
      ];
      return lines.join('\n') + '\n';
    }
    case 'error':
      return `${stamp} ! ${event.message}\n`;
  }
}
