/**
 * Screens of the fixture app and the deep links that open them.
 *
 * Every screen opens with `clearfixture://screen/<name>`. The names match the files in
 * `fixtures/expected-native/` (one per screen, except `home`), so keep the two in step.
 */

export const URL_SCHEME = 'clearfixture';

export const SCREEN_NAMES = [
  'home',
  'missing-label',
  'label-in-name',
  'duplicate-label',
  'missing-role',
  'swipe-order',
  'target-size',
  'contrast',
  'text-scaling',
  'orientation-lock',
  'keyboard',
  'ok-controls',
  'ok-layout',
  'ok-keyboard',
] as const;

export type ScreenName = (typeof SCREEN_NAMES)[number];

/** Titles shown as each screen's heading and as the link text on the home screen. */
export const SCREEN_TITLES: Record<ScreenName, string> = {
  home: 'Clear A11Y fixture screens',
  'missing-label': 'Icon-only button without a label',
  'label-in-name': 'Visible text missing from the label',
  'duplicate-label': 'Buttons with the same label',
  'missing-role': 'Pressable without a role',
  'swipe-order': 'Reading order differs from visual order',
  'target-size': 'Small touch target',
  contrast: 'Low-contrast text',
  'text-scaling': 'Text that does not scale',
  'orientation-lock': 'Screen locked to portrait',
  keyboard: 'Keyboard focus problems',
  'ok-controls': 'Correct pattern: controls',
  'ok-layout': 'Correct pattern: layout',
  'ok-keyboard': 'Correct pattern: keyboard',
};

export function isScreenName(value: string): value is ScreenName {
  return (SCREEN_NAMES as readonly string[]).includes(value);
}

/** The deep link that opens a screen. */
export function screenUrl(name: ScreenName): string {
  return `${URL_SCHEME}://screen/${name}`;
}

/**
 * Pick the screen a URL points at. Accepts `clearfixture://screen/<name>` (also with three
 * slashes) and Expo development URLs that end in `/--/screen/<name>`. Anything else, including
 * an unknown screen name, opens the home screen.
 */
export function screenFromUrl(url: string | null | undefined): ScreenName {
  if (!url) return 'home';
  const match =
    new RegExp(`^${URL_SCHEME}:///?screen/([^/?#]+)`, 'i').exec(url) ??
    /\/--\/screen\/([^/?#]+)/.exec(url);
  const name = (match?.[1] ?? '').toLowerCase();
  return isScreenName(name) ? name : 'home';
}

/** Props every screen component receives. Only the home screen navigates. */
export interface ScreenProps {
  onNavigate: (screen: ScreenName) => void;
}
