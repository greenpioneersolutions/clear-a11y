import { isNativeCode } from './state-parity.js';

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
