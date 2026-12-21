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
