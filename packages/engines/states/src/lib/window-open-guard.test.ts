import type { Page } from '@clear-a11y/browser';
import {
  isNativeCode,
  isNullStub,
  mayReplaceOpen,
  openIsReplaceable,
} from './window-open-guard.js';

describe('window-open-guard (a page-defined global open stays, #583)', () => {
  it("recognizes the browser's own window.open and a check's stub", () => {
    expect(isNativeCode('function open() {\n    [native code]\n}')).toBe(true);
    expect(isNullStub('() => null')).toBe(true);
    expect(mayReplaceOpen({ source: 'function open() { [native code] }', ours: false })).toBe(true);
    expect(mayReplaceOpen({ source: '() => { n++; return null; }', ours: true })).toBe(true);
  });

  it("never replaces a page's own global open", () => {
    const pageOpen = 'function open(index) { menu.hidden = false; items[index].focus(); }';
    expect(mayReplaceOpen({ source: pageOpen, ours: false })).toBe(false);
    expect(isNativeCode('function open() { /* [native code] */ go(); }')).toBe(false);
    expect(mayReplaceOpen({ source: '', ours: false })).toBe(false);
  });

  it('reads long sources quickly', () => {
    expect(isNativeCode(`function open() {${' '.repeat(100_000)}[native code`)).toBe(false);
    expect(isNullStub(`() => null${' '.repeat(100_000)}x`)).toBe(false);
  });

  it('reads window.open on the page', async () => {
    const globals = globalThis as { window?: { open: unknown } };
    const saved = globals.window;
    const page = { evaluate: async (fn: () => unknown) => fn() } as unknown as Page;
    try {
      globals.window = { open: Math.max };
      expect(await openIsReplaceable(page)).toBe(true);
      globals.window = {
        open: function open() {
          return 'page';
        },
      };
      expect(await openIsReplaceable(page)).toBe(false);
    } finally {
      if (saved) globals.window = saved;
      else delete globals.window;
    }
  });
});
