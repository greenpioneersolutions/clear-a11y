/**
 * One element of the markup the widget schema check reads, from the live page or from a
 * component snippet. Elements are listed in document order, so a parent always comes before its
 * children.
 */
export interface SchemaNode {
  /** Tag name, lowercase for HTML elements (JSX components keep their case). */
  tag: string;
  /** Index of the parent element in the list, or -1 at the top. */
  parent: number;
  /**
   * The attributes the check reads (lowercase names, see SCHEMA_ATTRIBUTES). An attribute whose
   * value is only known at runtime (a JSX expression) is left out.
   */
  attrs: Readonly<Record<string, string>>;
  /**
   * What the element renders isn't known: a custom element (its role may come from
   * ElementInternals, its content from a shadow root) or, in a snippet, a JSX component. The check
   * never reports a relationship whose proof would depend on such an element.
   */
  opaque?: boolean;
  /** The element has text of its own (a non-blank text node as a direct child). */
  text?: boolean;
  /** Where a finding points: a CSS selector on a live page, a short label in a snippet. */
  selector: string;
  /** 1-based line in the snippet (snippets only). */
  line?: number;
}

/** Attributes the schema check reads. Everything else is dropped while collecting. */
export const SCHEMA_ATTRIBUTES: readonly string[] = [
  'id',
  'role',
  'type',
  'href',
  'list',
  'multiple',
  'size',
  'aria-haspopup',
  'aria-controls',
  'aria-owns',
  'aria-activedescendant',
];

/** The kinds of broken relationship the check reports. */
export type SchemaProblemKind =
  | 'popup-role-mismatch'
  | 'combobox-popup-role'
  | 'popup-not-a-popup'
  | 'activedescendant-outside'
  | 'activedescendant-role'
  | 'tab-controls-not-tabpanel';

/**
 * One relationship a widget pattern's parts must have, as checked by widgets/widget-relationships:
 * which attribute, on which element, must point at what. Built from the same role tables the check
 * uses (roles.ts), and each one carries markup the check is tested against, so the rule list that
 * `aria_pattern` shows can't drift from what the engine reports.
 */
export interface RelationshipRequirement {
  /** The problem widgets/widget-relationships reports when this relationship is wrong. */
  kind: SchemaProblemKind;
  /** The attributes involved, the one that points first ("aria-controls"). */
  attributes: readonly string[];
  /** The element that carries them, in words ('role="tab"', 'a button with aria-haspopup="menu"'). */
  on: string;
  /** Roles the attribute must point at. Empty when the rule is about where, not which role. */
  pointsAt: readonly string[];
  /** What the relationship must point at, in our own words. */
  expect: string;
  /** Tier of the finding when the markup proves the relationship wrong. */
  tier: 'violation' | 'likely';
  /** Minimal markup with the relationship right: the check reports nothing. */
  example: string;
  /** Minimal markup with the relationship wrong: the check reports `kind` at `tier`. */
  counterexample: string;
}
