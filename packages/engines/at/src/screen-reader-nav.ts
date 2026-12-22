/**
 * Screen reader navigation from the top of the page ("next heading", "next main landmark") with
 * the virtual screen reader, for callers that judge where it lands (the runner's bypass check,
 * #206). Import from `@clear-a11y/engine-at/screen-reader-nav`.
 */
export {
  DEFAULT_HEADING_PRESSES,
  jumpsInPage,
  readNavigationJumps,
  type NavigationJump,
  type NavigationJumpOptions,
  type NavigationJumps,
} from './lib/navigation-jumps.js';
