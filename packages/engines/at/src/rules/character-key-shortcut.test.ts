import {
  characterKeyShortcutRule,
  detectCharacterKeyShortcut,
  isShortcutSettingsOpener,
  shortcutsLeftOn,
  SHORTCUT_KEYS,
  type KeyPressEffect,
} from './character-key-shortcut.js';

const press = (key: string, over: Partial<KeyPressEffect> = {}): KeyPressEffect => ({
  key,
  focusMoved: false,
  domChanged: false,
  scrolled: false,
  navigated: false,
  ...over,
});

describe('at/character-key-shortcut', () => {
  it('has rule metadata', () => {
    expect(characterKeyShortcutRule.id).toBe('at/character-key-shortcut');
    expect(characterKeyShortcutRule.wcag).toEqual(['2.1.4']);
    expect(characterKeyShortcutRule.tier).toBe('needs-review');
    expect(SHORTCUT_KEYS).toContain('s');
    expect(SHORTCUT_KEYS).not.toContain(' ');
  });

  it('presses the punctuation keys sites bind for zoom and lists', () => {
    expect(SHORTCUT_KEYS).toEqual(expect.arrayContaining(['+', '-', '=', '[', ']']));
  });

  it('detects keys that move focus, change the page, scroll or navigate', () => {
    const hits = detectCharacterKeyShortcut({
      baselineChanges: false,
      presses: [
        press('a'),
        press('s', { focusMoved: true }),
        press('j', { domChanged: true }),
        press('g', { scrolled: true }),
      ],
    });
    expect(hits.map((h) => h.key)).toEqual(['s', 'j', 'g']);
  });

  it('ignores DOM changes on a page that changes by itself', () => {
    const hits = detectCharacterKeyShortcut({
      baselineChanges: true,
      presses: [press('j', { domChanged: true }), press('s', { focusMoved: true })],
    });
    expect(hits.map((h) => h.key)).toEqual(['s']);
  });

  it('does not flag the correct pattern', () => {
    expect(
      detectCharacterKeyShortcut({ baselineChanges: false, presses: [press('a'), press('/')] }),
    ).toEqual([]);
  });

  describe('a control on the page that turns shortcuts off or remaps them', () => {
    it('reports every key when no control was tried', () => {
      expect(shortcutsLeftOn(['+', 'a'], [])).toEqual(['+', 'a']);
    });

    it('drops the keys a control stopped, and keeps the rest', () => {
      const trials = [
        { control: 'Newsletter', stopped: [] },
        { control: 'Use Ctrl with +', stopped: ['+'] },
      ];
      expect(shortcutsLeftOn(['+', 'a'], trials)).toEqual(['a']);
    });

    it('accepts a different control for each key', () => {
      const trials = [
        { control: 'Use Ctrl with +', stopped: ['+'] },
        { control: 'Use Ctrl with a', stopped: ['a'] },
      ];
      expect(shortcutsLeftOn(['+', 'a'], trials)).toEqual([]);
    });

    it('opens only buttons that say they are about shortcuts', () => {
      expect(isShortcutSettingsOpener('Control shortcuts')).toBe(true);
      expect(isShortcutSettingsOpener('Keyboard shortcuts')).toBe(true);
      expect(isShortcutSettingsOpener('Shortcut settings')).toBe(true);
      expect(isShortcutSettingsOpener('Hotkeys')).toBe(true);
      expect(isShortcutSettingsOpener('Key bindings')).toBe(true);
      expect(isShortcutSettingsOpener('Open modal')).toBe(false);
      expect(isShortcutSettingsOpener('Submit')).toBe(false);
      expect(isShortcutSettingsOpener('Keyboard')).toBe(false);
    });
  });
});
