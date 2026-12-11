/** The parts of a `KeyboardEvent` the search shortcut reads. */
export type ShortcutKey = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

const ASCII_LETTER = /^[a-z]$/;

/**
 * ⌘K / Ctrl+K, the report's only shortcut (WCAG 2.1.4: it needs a modifier). It follows the
 * letter typed, so on Dvorak it's the key that types "k", and the physical K key (which types
 * "t") keeps ⌘T. When the layout types no ASCII letter there (Cyrillic, Greek, Korean...), it
 * falls back to the physical K key.
 */
export function isSearchShortcut(e: ShortcutKey): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return false;
  const key = e.key.toLowerCase();
  return ASCII_LETTER.test(key) ? key === 'k' : e.code === 'KeyK';
}
