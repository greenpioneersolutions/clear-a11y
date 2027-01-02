import type { PageKeyboardParity } from '@clear-a11y/runner';
import { keyboardParityLine, summarizeKeyboardParity } from './keyboard-parity.js';

const view = (over: Partial<PageKeyboardParity> = {}): PageKeyboardParity => ({
  url: 'http://127.0.0.1/keyboard/pointer-only-state-nested.html',
  viewport: 'desktop',
  state: 'default',
  mouseReachable: 2,
  checked: 2,
  reached: 1,
  pointerOnly: 1,
  unjudged: 0,
  multiStep: { mouseReachable: 1, checked: 1, reached: 0, pointerOnly: 1 },
  maxDepth: 2,
  complete: true,
  ...over,
});

describe('summarizeKeyboardParity', () => {
  it('sums the page views of every page', () => {
    const s = summarizeKeyboardParity(
      new Map([
        ['keyboard/pointer-only-state-nested.html', [view()]],
        [
          'keyboard/pointer-only-state-nested-ok.html',
          [
            view({
              reached: 2,
              pointerOnly: 0,
              multiStep: { mouseReachable: 1, checked: 1, reached: 1, pointerOnly: 0 },
              complete: false,
            }),
          ],
        ],
        ['static/empty.html', []],
      ]),
    );
    expect(s).toEqual({
      pages: 2,
      mouseReachable: 4,
      checked: 4,
      reached: 3,
      pointerOnly: 1,
      unjudged: 0,
      multiStep: { mouseReachable: 2, checked: 2, reached: 1, pointerOnly: 1 },
      incomplete: 1,
    });
  });
});

describe('keyboardParityLine', () => {
  it('prints N of M, the multi-step share and incomplete page views', () => {
    const line = keyboardParityLine(
      summarizeKeyboardParity(new Map([['a.html', [view({ complete: false })]]])),
    );
    expect(line).toBe(
      'Keyboard parity: 1 of 2 mouse-reachable states reached by keyboard on 1 page(s) (2 checked, 1 pointer-only, 0 unjudged) · multi-step: 0 of 1 (1 pointer-only) · 1 page view(s) incomplete (reporting only)',
    );
  });

  it('prints nothing when the step ran on no page', () => {
    expect(keyboardParityLine(summarizeKeyboardParity(new Map()))).toBeUndefined();
  });
});
