/**
 * Colors used across the fixture app. Every pairing passes WCAG 1.4.3 (4.5:1 for body text)
 * except `lowContrastText`, which only the `contrast` screen uses as its seeded barrier.
 */
export const colors = {
  background: '#FFFFFF',
  /** 17.4:1 on white. */
  text: '#1A1A1A',
  /** 7.0:1 on white: the correct-pattern muted text on the ok-layout screen. */
  mutedText: '#595959',
  /** 2.32:1 on white: the seeded contrast barrier. */
  lowContrastText: '#AAAAAA',
  /** Button fill; white text on it is 6.7:1. */
  button: '#1A4FD6',
  buttonPressed: '#123A9E',
  buttonText: '#FFFFFF',
  /** Focused button fill (white text on it is 13.2:1) with a black ring. */
  buttonFocused: '#0A2A73',
  focusRing: '#000000',
  /** Decorative separator lines only (never text). */
  divider: '#D0D0D0',
} as const;
