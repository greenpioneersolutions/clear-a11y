import type { Tier } from '@clear-a11y/core';

export const WIDGET_KINDS = [
  'tabs',
  'menu-button',
  'menubar',
  'combobox',
  'listbox',
  'dialog',
  'disclosure',
  'grid',
  'slider',
  'radiogroup',
  'tree',
] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

/** A widget found on the page, addressed by stable selectors so it survives a reload. */
export interface Widget {
  kind: WidgetKind;
  /**
   * The widget root (tablist, menu button, combobox, listbox, grid, disclosure button, dialog,
   * slider, radio group, tree).
   */
  selector: string;
  /** Related element: popup of a menu button or combobox, region of a disclosure, dialog of a trigger. */
  related?: string;
  /** For dialogs: the control that opens it. */
  trigger?: string;
}

/** One key press in a keyboard script and where focus ended up afterwards. */
export interface Step {
  /** Playwright key name ("ArrowRight", "Enter", " "...), or "start" for the initial focus. */
  key: string;
  /** Selector of the focused element after the key, or null when focus is on <body>. */
  focused: string | null;
}

/**
 * A problem a contract evaluator found. The engine groups problems by rule and target and turns
 * each group into one Finding (the most severe tier wins).
 */
export interface Problem {
  ruleId: string;
  wcag: string[];
  tier: Tier;
  confidence: number;
  selector: string;
  message: string;
  /** Required when tier is needs-review: the yes/no question a human answers. */
  question?: string;
  data?: Record<string, unknown>;
}

/** One thing a keyboard contract checks: the keys Clear A11Y presses and what it expects. */
export interface ContractCheck {
  /** Playwright key names, plus "Tab" (reaching the widget) and "click" (pointer activation). */
  keys: readonly string[];
  /** What Clear A11Y expects to happen, in our own words. */
  expect: string;
}

/**
 * Plain-data summary of a widget keyboard contract: what the widgets engine tests. Lives next to
 * the code that drives each widget and reuses its key lists, so the summary can't drift from the
 * keys the engine actually presses.
 */
export interface KeyboardContract {
  kind: WidgetKind;
  title: string;
  /** ARIA roles (or elements) that make Clear A11Y treat an element as this widget. */
  roles: readonly string[];
  /** The ARIA Authoring Practices pattern page (linked, never quoted). */
  apg: string;
  /** Rules that report problems found by this contract. */
  ruleIds: readonly string[];
  checks: readonly ContractCheck[];
}
