/**
 * The Svelte compiler's accessibility warning codes, and how Svelte 4 codes and messages are
 * normalized to Svelte 5's. Pure: no compiler needed.
 *
 * Svelte 5 writes codes with underscores (`a11y_missing_attribute`) and appends a link line to each
 * message; Svelte 4 writes them with hyphens (`a11y-missing-attribute`), prefixes messages with
 * "A11y: " and sometimes ends them with "See https://… for more details.". Both lists:
 * https://svelte.dev/docs/svelte/compiler-warnings and
 * https://v4.svelte.dev/docs/accessibility-warnings.
 */

/** Every accessibility warning code of the Svelte 5 compiler (5.63), in Svelte 5's spelling. */
export const SVELTE_A11Y_CODES = [
  'a11y_accesskey',
  'a11y_aria_activedescendant_has_tabindex',
  'a11y_aria_attributes',
  'a11y_autocomplete_valid',
  'a11y_autofocus',
  'a11y_autoplay',
  'a11y_click_events_have_key_events',
  'a11y_consider_explicit_label',
  'a11y_distracting_elements',
  'a11y_figcaption_index',
  'a11y_figcaption_parent',
  'a11y_hidden',
  'a11y_img_redundant_alt',
  'a11y_incorrect_aria_attribute_type',
  'a11y_incorrect_aria_attribute_type_boolean',
  'a11y_incorrect_aria_attribute_type_id',
  'a11y_incorrect_aria_attribute_type_idlist',
  'a11y_incorrect_aria_attribute_type_integer',
  'a11y_incorrect_aria_attribute_type_token',
  'a11y_incorrect_aria_attribute_type_tokenlist',
  'a11y_incorrect_aria_attribute_type_tristate',
  'a11y_interactive_supports_focus',
  'a11y_invalid_attribute',
  'a11y_label_has_associated_control',
  'a11y_media_has_caption',
  'a11y_misplaced_role',
  'a11y_misplaced_scope',
  'a11y_missing_attribute',
  'a11y_missing_content',
  'a11y_mouse_events_have_key_events',
  'a11y_no_abstract_role',
  'a11y_no_interactive_element_to_noninteractive_role',
  'a11y_no_noninteractive_element_interactions',
  'a11y_no_noninteractive_element_to_interactive_role',
  'a11y_no_noninteractive_tabindex',
  'a11y_no_redundant_roles',
  'a11y_no_static_element_interactions',
  'a11y_positive_tabindex',
  'a11y_role_has_required_aria_props',
  'a11y_role_supports_aria_props',
  'a11y_role_supports_aria_props_implicit',
  'a11y_unknown_aria_attribute',
  'a11y_unknown_role',
] as const;

/** Every accessibility warning code of the Svelte 4 compiler (4.2), in Svelte 4's spelling. */
export const SVELTE4_A11Y_CODES = [
  'a11y-accesskey',
  'a11y-aria-activedescendant-has-tabindex',
  'a11y-aria-attributes',
  'a11y-autocomplete-valid',
  'a11y-autofocus',
  'a11y-click-events-have-key-events',
  'a11y-distracting-elements',
  'a11y-hidden',
  'a11y-img-redundant-alt',
  'a11y-incorrect-aria-attribute-type',
  'a11y-interactive-supports-focus',
  'a11y-invalid-attribute',
  'a11y-label-has-associated-control',
  'a11y-media-has-caption',
  'a11y-misplaced-role',
  'a11y-misplaced-scope',
  'a11y-missing-attribute',
  'a11y-missing-content',
  'a11y-mouse-events-have-key-events',
  'a11y-no-abstract-role',
  'a11y-no-interactive-element-to-noninteractive-role',
  'a11y-no-noninteractive-element-interactions',
  'a11y-no-noninteractive-element-to-interactive-role',
  'a11y-no-noninteractive-tabindex',
  'a11y-no-redundant-roles',
  'a11y-no-static-element-interactions',
  'a11y-positive-tabindex',
  'a11y-role-has-required-aria-props',
  'a11y-role-supports-aria-props',
  'a11y-structure',
  'a11y-unknown-aria-attribute',
  'a11y-unknown-role',
] as const;

/** Prefix of our lint rule ids for Svelte warnings: `svelte/a11y_missing_attribute`. */
export const SVELTE_PLUGIN = 'svelte';

/**
 * The compiler's message without Svelte 4's "A11y: " prefix and "See https://…" tail, or Svelte 5's
 * link line. Hand-trimmed (no regex over the untrusted text).
 */
export function cleanSvelteMessage(message: string): string {
  let text = String(message);
  const newline = text.indexOf('\n');
  if (newline >= 0) text = text.slice(0, newline);
  const see = text.indexOf(' See https://');
  if (see >= 0) text = text.slice(0, see);
  text = text.trim();
  if (text.startsWith('A11y:')) text = text.slice('A11y:'.length).trim();
  return text;
}

/**
 * The Svelte 5 spelling of an accessibility warning code from Svelte 4 or 5, or undefined for any
 * other warning (unused CSS, deprecated syntax, ...). Svelte 4's `a11y-structure` is split the way
 * Svelte 5 splits it, by its message.
 */
export function normalizeSvelteCode(code: string, message = ''): string | undefined {
  if (typeof code !== 'string' || !code.startsWith('a11y')) return undefined;
  if (code === 'a11y-structure')
    return message.includes('first or last child')
      ? 'a11y_figcaption_index'
      : 'a11y_figcaption_parent';
  return code.split('-').join('_');
}

/** The lint rule id for a Svelte warning: `svelte/a11y_missing_attribute`. */
export const svelteRuleId = (normalizedCode: string): string =>
  `${SVELTE_PLUGIN}/${normalizedCode}`;

/**
 * The tag a Svelte message names first ("`<img>` element should have an alt attribute" -> "img",
 * "<input type=\"image\"> element ..." -> "input"), for when the element can't be located.
 */
export function tagInMessage(message: string): string | undefined {
  const open = message.indexOf('<');
  if (open < 0) return undefined;
  let end = open + 1;
  while (end < message.length && end - open <= 41) {
    const c = message.charAt(end);
    if (c === '>' || c === ' ' || c === '`') break;
    end++;
  }
  const tag = message.slice(open + 1, end);
  // A name longer than 40 characters is not a tag name: don't return a cut-off piece of it.
  return tag.length > 0 && tag.length <= 40 ? tag : undefined;
}
