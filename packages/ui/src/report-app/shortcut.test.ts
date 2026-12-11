import { isSearchShortcut, type ShortcutKey } from './shortcut.js';

const press = (over: Partial<ShortcutKey>): ShortcutKey => ({
  key: 'k',
  code: 'KeyK',
  metaKey: false,
  ctrlKey: true,
  altKey: false,
  shiftKey: false,
  ...over,
});

describe('isSearchShortcut', () => {
  it('takes ⌘K and Ctrl+K on a Latin layout', () => {
    expect(isSearchShortcut(press({}))).toBe(true);
    expect(isSearchShortcut(press({ ctrlKey: false, metaKey: true }))).toBe(true);
    expect(isSearchShortcut(press({ key: 'K' }))).toBe(true);
  });

  it('takes the physical K key when the layout types a non-Latin letter', () => {
    expect(isSearchShortcut(press({ key: 'л' }))).toBe(true); // Russian
    expect(isSearchShortcut(press({ key: 'κ' }))).toBe(true); // Greek
    expect(isSearchShortcut(press({ key: 'ㅏ' }))).toBe(true); // Korean
  });

  it('follows the letter, not the key, on Latin layouts like Dvorak', () => {
    // Dvorak: the physical K key types "t" (⌘T opens a tab), and "k" is on the physical V key.
    expect(isSearchShortcut(press({ key: 't', code: 'KeyK' }))).toBe(false);
    expect(isSearchShortcut(press({ key: 'k', code: 'KeyV' }))).toBe(true);
  });

  it('ignores other non-Latin keys', () => {
    expect(isSearchShortcut(press({ key: 'д', code: 'KeyL' }))).toBe(false);
  });

  it('needs ⌘ or Ctrl, and no Alt or Shift (WCAG 2.1.4)', () => {
    expect(isSearchShortcut(press({ ctrlKey: false }))).toBe(false);
    expect(isSearchShortcut(press({ key: 'л', ctrlKey: false }))).toBe(false);
    expect(isSearchShortcut(press({ altKey: true }))).toBe(false);
    expect(isSearchShortcut(press({ shiftKey: true }))).toBe(false);
  });
});
