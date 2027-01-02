import type { Tier } from '@clear-a11y/core';
import type { DragGroup } from '../rules/drag-keyboard.js';
import type { RelationshipRequirement } from './schema/types.js';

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
  'treegrid',
  'feed',
  'custom-control',
  'unmarked-tabs',
  'unmarked-accordion',
  'unmarked-menu',
  'drag',
  'nav-menu',
  'lightbox',
  'carousel',
  'consent-banner',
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
  /**
   * Related element: popup of a menu button or combobox, region of a disclosure, dialog of a
   * trigger, submenu of a navigation menu.
   */
  related?: string;
  /** For dialogs and lightboxes: the control that opens it. */
  trigger?: string;
  /** For custom controls: the explicit role (absent when the element has none). */
  role?: string;
  /** For custom controls: an `<a href>` given a widget role, so Enter already follows the link. */
  link?: boolean;
  /**
   * For unmarked widgets (found by structure, not by ARIA): each control and the content a click
   * on it should show. `selector` is the group (tab strip, accordion) or the menu's trigger.
   */
  pairs?: RevealPair[];
  /** For drag groups: the dragged items, their handle and what a keyboard user has near them. */
  drag?: DragGroup;
  /** For carousels: the slides, the next control and the slide pickers (in slide order). */
  carousel?: { slides: string[]; next: string | null; pickers: string[] };
  /** For consent banners: it blocks the page (a backdrop, aria-modal or a modal dialog). */
  blocking?: boolean;
}

/** One control of an unmarked widget and the content it shows. */
export interface RevealPair {
  /** What a mouse user clicks (a tab, an accordion heading, a menu's trigger). */
  trigger: string;
  /** The content the click shows (tab panel, accordion panel, menu list). */
  region: string;
  /** What the keyboard can focus to operate it: the trigger, or a focusable element inside it. */
  focus: string | null;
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
  /**
   * What each relationship attribute of the widget's parts must point at, as
   * widgets/widget-relationships checks it (set in KEYBOARD_CONTRACTS from
   * RELATIONSHIP_REQUIREMENTS; empty when the widget's parts point at nothing).
   */
  relationships?: readonly RelationshipRequirement[];
}
