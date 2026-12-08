/** One screen of an app scan: a deep link to open, or the launch screen when `link` is absent. */
export interface AppScreen {
  /** Short name used in the page URL (`app://<appId>/<name>`) and recording folders. */
  name: string;
  link?: string;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** A decoded path segment or host that is safe as a folder name ('' when there is nothing usable). */
function cleanSegment(segment: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }
  const name = decoded.replace(/[/\\]+/g, '-').trim();
  return name === '.' || name === '..' ? '' : name;
}

/**
 * The screen name of a deep link: its last non-empty path segment, else its host, else
 * `screen-<n>` (n = position, 1-based). Query and fragment are ignored.
 * "clearfixture://screen/missing-label" is "missing-label"; "myapp://settings" is "settings".
 */
export function screenName(link: string, index: number): string {
  let rest = link
    .trim()
    .replace(/[?#].*$/s, '')
    .replace(SCHEME, '');
  let host = '';
  if (rest.startsWith('//')) {
    const slash = rest.indexOf('/', 2);
    const authority = slash === -1 ? rest.slice(2) : rest.slice(2, slash);
    rest = slash === -1 ? '' : rest.slice(slash);
    host = authority.replace(/^.*@/, '').replace(/:\d*$/, '');
  }
  const segments = rest.split('/').map(cleanSegment).filter(Boolean);
  return segments.at(-1) ?? (cleanSegment(host) || `screen-${index + 1}`);
}

/**
 * The name of the screen shown after launch (no deep link opens it). Reserved: the knowledge
 * package (`verify.ts`) reads a finding on a screen with this name as one on the launch screen.
 */
export const LAUNCH_SCREEN = 'launch';

/**
 * The screens an app scan visits: one per deep link in `native.screens` (names de-duplicated
 * with -2, -3, ...), or the launch screen when there are none. A deep link never gets the launch
 * screen's name: "myapp://launch" is "launch-2".
 */
export function screensFromConfig(native: { screens: readonly string[] }): AppScreen[] {
  if (!native.screens.length) return [{ name: LAUNCH_SCREEN }];
  const taken = new Set<string>([LAUNCH_SCREEN]);
  return native.screens.map((link, i) => {
    const base = screenName(link, i);
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
    taken.add(name);
    return { name, link };
  });
}
