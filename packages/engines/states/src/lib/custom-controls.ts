/**
 * Planning for the SC 3.2.2 input probe: which controls to change and how. Pure, so it unit-tests
 * without a browser. The in-page collector (`collectInputs` in inputs.ts) reads the DOM; this file
 * decides what to do with what it read.
 */

export type InputKind =
  'select' | 'checkbox' | 'radio' | 'text' | 'switch' | 'combobox' | 'listbox' | 'slider';

/** A control whose value the explorer changes (SC 3.2.2). */
export interface InputCandidate {
  /** The control the finding is about (for an ARIA 1.1 combobox, the wrapper with the role). */
  selector: string;
  kind: InputKind;
  /** Label text (or another approximate accessible name). */
  name: string;
  /** select: the option value to choose; text: the characters to type; listbox: the option text. */
  value: string;
  /** select and listbox: the chosen option's text, for the message. */
  valueLabel: string;
  /** Visible text around the control: label, hint, legend and its form or container. */
  context: string;
  /** Where focus and keys go when it isn't `selector` (the input inside a combobox, a roving option). */
  focusSelector?: string;
  /** Click this instead of pressing keys: an option in a listbox where nothing takes focus. */
  clickSelector?: string;
  /** Keys pressed, in order, after focusing (for a combobox: the keys before Enter). */
  keys?: string[];
  /** combobox: a text field people type into, not a select-only combobox. */
  editable?: boolean;
  /** Built with ARIA roles rather than a native form control. */
  aria?: boolean;
}

export type CustomRole = 'combobox' | 'listbox' | 'checkbox' | 'switch' | 'radio' | 'slider';

/** What the collector read about a custom (ARIA) control, or a native range input. */
export interface CustomControlRaw {
  /** Position in DOM order among all collected controls. */
  order: number;
  selector: string;
  role: CustomRole;
  /** A native control handled here (`<input type="range">`, `<input role="combobox">`). */
  native: boolean;
  /** The element that takes focus, or null when nothing in the control can take focus. */
  focusSelector: string | null;
  name: string;
  context: string;
  /** combobox: the focus target is a text field. */
  editable: boolean;
  /** `aria-haspopup` as written, or null. */
  hasPopup: string | null;
  /** listbox: `aria-multiselectable="true"`. */
  multiselectable: boolean;
  /** radio, checkbox, switch: `aria-checked` as written, or null. */
  checked: string | null;
  /** slider: current, smallest and largest value, or null when not given. */
  valueNow: number | null;
  valueMin: number | null;
  valueMax: number | null;
  /** listbox: its visible options, in order. */
  options: { selector: string; text: string; selected: boolean; disabled: boolean }[];
}

/**
 * Combobox popups the probe opens. A combobox's popup is a listbox unless `aria-haspopup` says
 * otherwise; a dialog popup (a date picker) or a grid or tree is a different interaction.
 */
const LISTBOX_POPUP = new Set(['listbox', 'false', '']);

/** Keys the probe presses in a combobox before it reads the active option: open, then move once. */
export const COMBOBOX_KEYS = ['ArrowDown', 'ArrowDown'] as const;

/**
 * The arrow key that moves a slider one step: Right Arrow (increase), or Left Arrow when it is
 * already at its maximum. Missing values use the ARIA defaults (0 to 100, `valuenow` halfway).
 * Null when the slider has no range. Pure.
 */
export function sliderKey(
  now: number | null,
  min: number | null,
  max: number | null,
): 'ArrowRight' | 'ArrowLeft' | null {
  const lo = min ?? 0;
  const hi = max ?? 100;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
  const value = now !== null && Number.isFinite(now) ? now : (lo + hi) / 2;
  return value < hi ? 'ArrowRight' : 'ArrowLeft';
}

/**
 * The arrow key that moves a single-select listbox to another option, the option it lands on, and
 * every option the press may select (checked against destructive names). Down Arrow from the
 * selected option, or Up Arrow from the last one. With nothing selected, focusing the listbox may
 * activate the first option, so Down Arrow can land on the first or the second. Null when there is
 * nothing to move to. Pure.
 */
export function listboxStep(
  options: readonly { selected: boolean; disabled: boolean }[],
): { key: 'ArrowDown' | 'ArrowUp'; index: number; reaches: number[] } | null {
  if (options.length < 2) return null;
  const selected = options.findIndex((o) => o.selected);
  const step =
    selected < 0
      ? { key: 'ArrowDown' as const, index: 1, reaches: [0, 1] }
      : selected < options.length - 1
        ? { key: 'ArrowDown' as const, index: selected + 1, reaches: [selected + 1] }
        : { key: 'ArrowUp' as const, index: selected - 1, reaches: [selected - 1] };
  if (step.reaches.some((i) => options[i]?.disabled)) return null;
  return step;
}

/**
 * How to change a custom control, or null to leave it alone. Checkboxes, switches and radio
 * buttons are clicked (an unchecked radio only). A slider gets one arrow key. A single-select
 * listbox gets one arrow key (or a click on an option when nothing in it takes focus). A combobox
 * with a listbox popup gets Down Arrow twice (open, move), then Enter when an option is active,
 * which the probe decides in the page. Multi-select listboxes are skipped; a combobox whose popup
 * is a dialog, grid, tree or menu is not opened, but its text field (when it has one) is typed
 * into. Options whose text looks destructive are never chosen. Pure.
 */
export function planCustomControl(
  raw: CustomControlRaw,
  destructive: RegExp,
): InputCandidate | null {
  const base = {
    selector: raw.selector,
    name: raw.name,
    context: raw.context,
    value: '',
    valueLabel: '',
    ...(raw.native ? {} : { aria: true }),
  };
  switch (raw.role) {
    case 'checkbox':
    case 'switch':
      return { ...base, kind: raw.role };
    case 'radio':
      return raw.checked === 'true' ? null : { ...base, kind: 'radio' };
    case 'slider': {
      const key = sliderKey(raw.valueNow, raw.valueMin, raw.valueMax);
      if (!key || !raw.focusSelector) return null;
      return { ...base, kind: 'slider', focusSelector: raw.focusSelector, keys: [key], value: key };
    }
    case 'listbox': {
      if (raw.multiselectable) return null;
      const step = listboxStep(raw.options);
      const target = step ? raw.options[step.index] : undefined;
      if (!step || !target) return null;
      if (step.reaches.some((i) => destructive.test(raw.options[i]?.text ?? ''))) return null;
      const chosen = { value: target.text, valueLabel: target.text };
      return raw.focusSelector
        ? {
            ...base,
            ...chosen,
            kind: 'listbox',
            focusSelector: raw.focusSelector,
            keys: [step.key],
          }
        : { ...base, ...chosen, kind: 'listbox', clickSelector: target.selector };
    }
    case 'combobox': {
      if (!raw.focusSelector) return null;
      if (!LISTBOX_POPUP.has((raw.hasPopup ?? '').trim().toLowerCase())) {
        // A dialog, grid, tree or menu popup is a different interaction and is not opened. A text
        // field is still typed into, as any text field is (a date field with a picker, a search
        // field whose suggestions are a grid).
        return raw.editable
          ? {
              ...base,
              kind: 'text',
              focusSelector: raw.focusSelector,
              value: 'test',
              valueLabel: 'test',
            }
          : null;
      }
      return {
        ...base,
        kind: 'combobox',
        focusSelector: raw.focusSelector,
        keys: [...COMBOBOX_KEYS],
        editable: raw.editable,
      };
    }
  }
}

/**
 * Native candidates and planned custom controls together, in DOM order, at most `max`. Custom
 * controls the plan leaves alone don't use up a place. Pure.
 */
export function mergeCandidates(
  native: readonly (InputCandidate & { order: number })[],
  custom: readonly CustomControlRaw[],
  destructive: RegExp,
  max: number,
): InputCandidate[] {
  const planned: (InputCandidate & { order: number })[] = [...native];
  for (const raw of custom) {
    const c = planCustomControl(raw, destructive);
    if (c) planned.push({ ...c, order: raw.order });
  }
  return planned
    .sort((a, b) => a.order - b.order)
    .slice(0, max)
    .map(({ order: _order, ...c }) => c);
}
