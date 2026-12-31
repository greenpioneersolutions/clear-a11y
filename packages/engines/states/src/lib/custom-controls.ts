/**
 * Planning for the SC 3.2.2 input probe: which controls to change and how. Pure, so it unit-tests
 * without a browser. The in-page collector (`collectInputs` in inputs.ts) reads the DOM; this file
 * decides what to do with what it read.
 */

import type { NoticePart } from '../rules/context-change-on-input.js';

export type InputKind =
  'select' | 'checkbox' | 'radio' | 'text' | 'switch' | 'combobox' | 'listbox' | 'slider' | 'date';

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
  /**
   * Text around the control, by where it is: label, description, legend, group label, title, and
   * text before and after it in reading order (visually hidden text and icon names included).
   */
  notice: NoticePart[];
  /** The control with its label and nearby text, for the evidence crop. */
  around?: string;
  /**
   * select: the options after the selected one, in order (at most 20), as the collector read them.
   * `mergeCandidates` turns them into `arrow`.
   */
  following?: { value: string; text: string; disabled: boolean }[];
  /** select: the option Down Arrow lands on while the list is closed, when it is safe to press. */
  arrow?: { value: string; label: string };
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
  /**
   * A multi-select (`<select multiple>`, `aria-multiselectable="true"`): the change adds one option
   * to what is already chosen (or toggles one), it doesn't replace the choice.
   */
  multiple?: boolean;
  /** Native multi-select: every option value chosen after the change (the old ones plus `value`). */
  values?: string[];
  /**
   * Date and time field (`date`, `month`, `week`, `time`, `datetime-local`), as the collector read
   * it: its type and whether it is empty. `mergeCandidates` turns it into `keys`.
   */
  dateField?: { type: string; empty: boolean };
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
  notice: NoticePart[];
  /** The control with its label and nearby text, for the evidence crop, or null. */
  around: string | null;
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
 * How many parts the browser draws in a date or time field (month, day, year; hour, minute, AM or
 * PM). Generous: a locale with fewer parts (a 24-hour clock) only gets an extra key that changes
 * the last part again.
 */
const DATE_PARTS: Readonly<Record<string, number>> = {
  date: 3,
  month: 2,
  week: 2,
  time: 3,
  'datetime-local': 6,
};

/**
 * The keys that change a native date or time field the way a keyboard user does, whatever the
 * locale's order of parts: Up Arrow steps the part that has focus (the first one when the field is
 * focused). A field with a value needs one press to change it. An empty field only gets a value
 * once every part has one, so each part gets Up Arrow (which sets it to its first value, or this
 * year) and Right Arrow moves to the next part. Null for a type with no parts. Pure.
 */
export function dateKeys(type: string, empty: boolean): string[] | null {
  const key = type.toLowerCase();
  const parts = Object.hasOwn(DATE_PARTS, key) ? DATE_PARTS[key] : undefined;
  if (!parts) return null;
  if (!empty) return ['ArrowUp'];
  const keys = ['ArrowUp'];
  for (let i = 1; i < parts; i++) keys.push('ArrowRight', 'ArrowUp');
  return keys;
}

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
 * listbox gets one arrow key (or a click on an option when nothing in it takes focus); a
 * multi-select listbox gets the same arrow key, then Space to toggle the option it lands on. A
 * combobox with a listbox popup gets Down Arrow twice (open, move), then Enter when an option is
 * active, which the probe decides in the page. A combobox whose popup
 * is a dialog, grid, tree or menu is not opened, but its text field (when it has one) is typed
 * into. Options whose text looks destructive are never chosen. Pure.
 */
export function planCustomControl(
  raw: CustomControlRaw,
  destructive: { test(text: string): boolean },
): InputCandidate | null {
  const base = {
    selector: raw.selector,
    name: raw.name,
    notice: raw.notice,
    ...(raw.around ? { around: raw.around } : {}),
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
      const step = listboxStep(raw.options);
      const target = step ? raw.options[step.index] : undefined;
      if (!step || !target) return null;
      if (step.reaches.some((i) => destructive.test(raw.options[i]?.text ?? ''))) return null;
      const chosen = {
        value: target.text,
        valueLabel: target.text,
        ...(raw.multiselectable ? { multiple: true } : {}),
      };
      // A multi-select listbox (APG): the arrow key moves focus only, Space toggles the option.
      const keys = raw.multiselectable ? [step.key, 'Space'] : [step.key];
      return raw.focusSelector
        ? { ...base, ...chosen, kind: 'listbox', focusSelector: raw.focusSelector, keys }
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
 * The option Down Arrow selects on a closed native `<select>` (Chrome and Firefox on Windows and
 * Linux change the value with it; Safari and Chrome on macOS open the list instead): the first
 * enabled option after the selected one. Null when there is none, or its text or value looks
 * destructive. Pure.
 */
export function selectArrowTarget(
  following: readonly { value: string; text: string; disabled: boolean }[],
  destructive: { test(text: string): boolean },
): { value: string; label: string } | null {
  const next = following.find((o) => !o.disabled);
  if (!next || destructive.test(next.text) || destructive.test(next.value)) return null;
  return { value: next.value, label: next.text };
}

/**
 * Native candidates and planned custom controls together, in DOM order, at most `max`. Custom
 * controls the plan leaves alone don't use up a place. A select's `following` options become its
 * Down Arrow step (`arrow`); a date or time field's `dateField` becomes its `keys` (a type with
 * no parts is dropped). Pure.
 */
export function mergeCandidates(
  native: readonly (InputCandidate & { order: number })[],
  custom: readonly CustomControlRaw[],
  destructive: { test(text: string): boolean },
  max: number,
): InputCandidate[] {
  const planned: (InputCandidate & { order: number })[] = [];
  for (const { following, dateField, ...c } of native) {
    if (dateField) {
      const keys = dateKeys(dateField.type, dateField.empty);
      if (keys) planned.push({ ...c, keys });
      continue;
    }
    const arrow = following ? selectArrowTarget(following, destructive) : null;
    planned.push(arrow ? { ...c, arrow } : c);
  }
  for (const raw of custom) {
    const c = planCustomControl(raw, destructive);
    if (c) planned.push({ ...c, order: raw.order });
  }
  return planned
    .sort((a, b) => a.order - b.order)
    .slice(0, max)
    .map(({ order: _order, ...c }) => c);
}
