import {
  characterKeyShortcutRule,
  detectCharacterKeyShortcut,
  continueTrial,
  isShortcutSettingsOpener,
  isShortcutToggle,
  MAX_KEYS_PER_TRIAL,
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
      // Actions on a shortcut, not its settings.
      expect(isShortcutSettingsOpener('Delete shortcut')).toBe(false);
      expect(isShortcutSettingsOpener('Add shortcut to Drive')).toBe(false);
      expect(isShortcutSettingsOpener('Create shortcut')).toBe(false);
    });

    it('tries only toggles whose name is about shortcuts, keys or modifiers', () => {
      expect(isShortcutToggle('Use single-key shortcuts')).toBe(true);
      expect(isShortcutToggle('Use "ctrl" key together with the "+" key')).toBe(true);
      expect(isShortcutToggle('Toggle single character keyboard shortcut')).toBe(true);
      expect(isShortcutToggle('Use the Alt key with + and -')).toBe(true);
      expect(isShortcutToggle('List view')).toBe(false);
      expect(isShortcutToggle('Email me replies')).toBe(false);
      expect(isShortcutToggle('Show room names')).toBe(false);
    });

    it('stops a trial once a control leaves the first two keys working', () => {
      expect(continueTrial({ pressed: 0, stopped: 0 })).toBe(true);
      expect(continueTrial({ pressed: 1, stopped: 0 })).toBe(true);
      expect(continueTrial({ pressed: 2, stopped: 0 })).toBe(false);
      // It stopped one key (a per-key remap): keep pressing the others.
      expect(continueTrial({ pressed: 3, stopped: 1 })).toBe(true);
      expect(continueTrial({ pressed: MAX_KEYS_PER_TRIAL, stopped: MAX_KEYS_PER_TRIAL })).toBe(
        false,
      );
    });
  });
});
