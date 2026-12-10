/**
 * Colour tokens shared by the HTML report and Atlas. Checked for WCAG AA in light and dark
 * (text >= 4.5:1, non-text >= 3:1; see colors.test.ts). Change colours here, never inline.
 */
export const COLORS = {
  light: {
    bg: '#ffffff',
    surface: '#f4f5f7',
    text: '#1b1c20',
    muted: '#4b4f58',
    border: '#767b85',
    link: '#0b57d0',
    focus: '#0b57d0',
    violationBg: '#a4161a',
    violationFg: '#ffffff',
    likelyBg: '#8a4300',
    likelyFg: '#ffffff',
    reviewBg: '#3b3fa6',
    reviewFg: '#ffffff',
    stop: '#0b57d0',
    stopText: '#ffffff',
    back: '#b3261e',
    line: '#4b4f58',
  },
  dark: {
    bg: '#15161a',
    surface: '#202228',
    text: '#ececf1',
    muted: '#b9bcc6',
    border: '#8b909a',
    link: '#9ec1ff',
    focus: '#9ec1ff',
    violationBg: '#ffb4ab',
    violationFg: '#3b0907',
    likelyBg: '#ffc58a',
    likelyFg: '#2b1700',
    reviewBg: '#c8c6ff',
    reviewFg: '#17165c',
    stop: '#9ec1ff',
    stopText: '#0d1b33',
    back: '#ff8f85',
    line: '#b9bcc6',
  },
} as const;

export type Palette = (typeof COLORS)['light'] | (typeof COLORS)['dark'];
