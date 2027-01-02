import type { Page } from '@clear-a11y/browser';
import {
  guardWindowOpen,
  installNullOpen,
  isNativeCode,
  isNullStub,
  mayReplaceOpen,
  replaceWindowOpen,
  stubWindowOpen,
} from './window-open-guard.js';

describe('isNativeCode (window.open is stubbed only while it is the browser’s own)', () => {
  it("recognizes the browser's own window.open", () => {
    expect(isNativeCode('function open() { [native code] }')).toBe(true);
    expect(isNativeCode('function open() {\n    [native code]\n}')).toBe(true);
  });

  it("leaves a page's own global open alone (the APG menu button of widgets/menu-keyboard-ok)", () => {
    // The page's click and key handlers call open(0) and open(-1). Replacing it with a stub made
    // Enter, Space and Down Arrow look like they did nothing, a false keyboard/pointer-only-state.
    const pageOpen = `function open(index) {
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        items[(index + items.length) % items.length].focus();
      }`;
    expect(isNativeCode(pageOpen)).toBe(false);
    expect(isNativeCode('() => null')).toBe(false);
    expect(isNativeCode('')).toBe(false);
  });

  it('is not fooled by the words in a comment, and reads long sources quickly', () => {
    expect(isNativeCode('function open() { /* [native code] */ go(); }')).toBe(false);
    const long = `function open() {${' '.repeat(100_000)}[native code`;
    expect(isNativeCode(long)).toBe(false);
    expect(isNativeCode(`${'{'.repeat(50_000)} [native code] }`)).toBe(true);
  });
});

describe('isNullStub and mayReplaceOpen', () => {
  it('recognizes a stub that only answers null (the replay guard of a recorded flow)', () => {
    expect(isNullStub('() => null')).toBe(true);
    expect(isNullStub('()=>null')).toBe(true);
    expect(isNullStub('function open() { return null; }')).toBe(false);
    expect(isNullStub(`() => null${' '.repeat(100_000)}x`)).toBe(false);
  });

  it("replaces the browser's own and a check's stub, never a page's own open", () => {
    expect(mayReplaceOpen({ source: 'function open() { [native code] }', ours: false })).toBe(true);
    expect(mayReplaceOpen({ source: '() => { count++; return null; }', ours: true })).toBe(true);
    expect(mayReplaceOpen({ source: '() => null', ours: false })).toBe(true);
    expect(
      mayReplaceOpen({ source: 'function open() { menu.hidden = false; }', ours: false }),
    ).toBe(false);
    expect(mayReplaceOpen({ source: '', ours: false })).toBe(false);
  });
});

describe('stubWindowOpen on a loaded page (#583)', () => {
  // A stand-in for the page: `evaluate` runs the in-page function against a fake `window`.
  const globals = globalThis as { window?: { open: unknown } };
  const fakePage = { evaluate: async (fn: () => unknown) => fn() } as unknown as Page;
  let saved: { open: unknown } | undefined;
  beforeEach(() => {
    saved = globals.window;
  });
  afterEach(() => {
    if (saved) globals.window = saved;
    else delete globals.window;
  });

  it('leaves a page-defined global open in place, so the page’s own handlers keep working', async () => {
    let calls = 0;
    // The page's `function open(index)` from an APG menu button.
    function open(index: number) {
      calls += index + 1;
    }
    globals.window = { open };
    await stubWindowOpen(fakePage);
    expect(globals.window.open).toBe(open);
    (globals.window.open as typeof open)(0);
    expect(calls).toBe(1);
  });

  it("replaces the browser's own window.open with a marked stub that opens nothing", async () => {
    // Any built-in prints as native code, as the browser's window.open does.
    const native = Math.max;
    globals.window = { open: native };
    await stubWindowOpen(fakePage);
    const stub = globals.window.open as (() => unknown) & { __ca11yOpenStub?: boolean };
    expect(stub).not.toBe(native);
    expect(stub()).toBeNull();
    expect(stub.__ca11yOpenStub).toBe(true);
  });

  it("replaces a check's own earlier stub, so a counting stub can follow a null one", async () => {
    globals.window = { open: Math.max };
    installNullOpen();
    let counted = 0;
    const ran = await replaceWindowOpen(fakePage, () => {
      const stub = () => {
        counted++;
        return null;
      };
      Object.defineProperty(stub, '__ca11yOpenStub', { value: true });
      (globals.window as { open: unknown }).open = stub;
    });
    expect(ran).toBe(true);
    (globals.window.open as () => unknown)();
    expect(counted).toBe(1);
  });

  it('guardWindowOpen adds the init script and leaves a page-defined open alone', async () => {
    const scripts: unknown[] = [];
    const page = {
      evaluate: async (fn: () => unknown) => fn(),
      addInitScript: async (fn: unknown) => {
        scripts.push(fn);
      },
    } as unknown as Page;
    function open() {
      return 'page';
    }
    globals.window = { open };
    await guardWindowOpen(page);
    expect(scripts).toEqual([installNullOpen]);
    expect(globals.window.open).toBe(open);
  });
});
