import { z } from 'zod';

/**
 * The colour schemes a scan can run in (`prefers-color-scheme`, #504). Every scan runs in
 * `light`, the browser's default; `dark` adds a second pass of the checks where the scheme
 * changes what people see (contrast, non-text contrast, colour-only links, focus visible).
 */
export const COLOR_SCHEMES = ['light', 'dark'] as const;
export const ColorSchemeSchema = z.enum(COLOR_SCHEMES);
export type ColorScheme = z.infer<typeof ColorSchemeSchema>;

export const DEFAULT_COLOR_SCHEMES: ColorScheme[] = ['light'];

/**
 * The page state of findings from the dark pass: the page as it loads, with
 * `prefers-color-scheme: dark` emulated. Light findings keep their usual states (`default`, or the
 * id of a state the explorer opened), so the same element gets a different finding id in each
 * scheme (`findingId` hashes the state) and the Finding schema doesn't change.
 */
export const DARK_SCHEME_STATE = 'color-scheme:dark';

/** The scheme a finding's or page view's `state` was scanned in. */
export function colorSchemeOfState(state: string): ColorScheme {
  return state === DARK_SCHEME_STATE ? 'dark' : 'light';
}

/** True for a state that only a colour-scheme pass produces (`color-scheme:dark`). */
export function isColorSchemeState(state: string): boolean {
  return colorSchemeOfState(state) !== 'light';
}
