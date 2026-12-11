import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { searchIndex, type SearchIndex, type SearchKind } from '../search/search.js';

const KIND_LABEL: Readonly<Record<SearchKind, string>> = {
  view: 'Section',
  problem: 'Problem',
  page: 'Page',
  wcag: 'WCAG',
  finding: 'Finding',
};
const LIMIT = 20;

export interface CommandPaletteProps {
  index: SearchIndex;
  open: boolean;
  onPick(href: string): void;
  /** `picked` is true when the dialog closed because a result was opened. */
  onClose(picked: boolean): void;
}

/**
 * ⌘K / Ctrl+K search: a modal <dialog> holding an ARIA 1.2 combobox with a listbox popup.
 * Focus stays in the input and arrows move aria-activedescendant. Pointer clicks on options are
 * handled by one listener on the palette body, which contains the focusable input, so no
 * clickable element lacks keyboard access (keyboard/click-not-focusable). The listbox never
 * scrolls itself; the dialog does (axe scrollable-region-focusable).
 */
export function CommandPalette({ index, open, onPick, onClose }: CommandPaletteProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picked = useRef(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  /** Set by the arrow keys only: typing must not scroll the field the user is typing in away. */
  const reveal = useRef(false);
  // One more than we show, so the status line knows whether the list was cut.
  const found = useMemo(() => searchIndex(index, query, LIMIT + 1), [index, query]);
  const hits = found.slice(0, LIMIT);
  const expanded = hits.length > 0;

  // A layout effect, so the dialog opens (and takes focus) in the same task as the ⌘K press;
  // a passive effect waits a frame, and keys typed before then would be lost.
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      picked.current = false;
      setQuery('');
      setActive(0);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return undefined;
    const closed = () => onClose(picked.current);
    d.addEventListener('close', closed);
    return () => d.removeEventListener('close', closed);
  }, [onClose]);

  // Only arrow keys reveal the active option. Revealing the first result on every keystroke scrolls
  // a short dialog (320 by 256 px) so far that the focused field and its label leave the view.
  useLayoutEffect(() => {
    if (!reveal.current) return;
    reveal.current = false;
    if (expanded) document.getElementById(`ca-opt-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, expanded]);

  const pick = (i: number) => {
    const hit = hits[i];
    if (!hit) return;
    picked.current = true;
    dialog.current?.close();
    onPick(hit.href);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Keys that confirm an IME composition (Enter, arrows) belong to the IME, not the listbox.
    if (e.isComposing || e.keyCode === 229) return;
    if (!hits.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      reveal.current = true;
      setActive((a) => (a + 1) % hits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      reveal.current = true;
      setActive((a) => (a - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  };

  const onClick = (e: MouseEvent) => {
    const option = (e.target as Element | null)?.closest('[role="option"]');
    if (option) pick(Number(option.getAttribute('data-index')));
  };

  const status =
    query.trim() === ''
      ? 'Type to search.'
      : hits.length
        ? `${hits.length} result${hits.length === 1 ? '' : 's'}${found.length > LIMIT ? ` (the first ${LIMIT})` : ''}.`
        : 'No matches.';

  return (
    <dialog ref={dialog} class="ca-palette" aria-labelledby="ca-palette-h">
      <h2 id="ca-palette-h">Search the report</h2>
      <div class="ca-palette-body" onClick={onClick}>
        <label for="ca-q">Problem, page, WCAG criterion or finding</label>
        <input
          id="ca-q"
          type="text"
          role="combobox"
          autocomplete="off"
          spellcheck={false}
          aria-autocomplete="list"
          aria-expanded={expanded ? 'true' : 'false'}
          aria-controls="ca-options"
          aria-activedescendant={expanded ? `ca-opt-${active}` : undefined}
          aria-describedby="ca-q-hint"
          value={query}
          onInput={(e) => {
            // Typing never reveals: drop an arrow press that didn't move the active option.
            reveal.current = false;
            setQuery((e.currentTarget as HTMLInputElement).value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <p id="ca-q-hint" class="ca-meta">
          Up and down arrows choose a result, Enter opens it, Escape closes.
        </p>
        <p class="ca-meta" role="status">
          {status}
        </p>
        <ul
          id="ca-options"
          class="ca-options"
          role="listbox"
          aria-label="Results"
          hidden={!expanded}
        >
          {hits.map((hit, i) => (
            <li
              key={hit.href}
              id={`ca-opt-${i}`}
              role="option"
              data-index={i}
              aria-selected={i === active ? 'true' : 'false'}
            >
              <span class="ca-kind">{KIND_LABEL[hit.kind]}</span>{' '}
              <span class="ca-opt-title">{hit.title}</span>
              <span class="ca-meta">{hit.subtitle}</span>
            </li>
          ))}
        </ul>
        <div class="ca-palette-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
