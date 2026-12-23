import type { RuleMeta } from '@clear-a11y/core';
import { leftoverText, type LeftoverKind, type LeftoverPlace } from '../lib/spoken.js';

export const templateTextLeftRule: RuleMeta = {
  id: 'at/template-text-left',
  engine: 'engine-at',
  wcag: ['2.4.6', '4.1.2'],
  tier: 'likely',
  title: 'Label, name or heading is leftover template text',
  description:
    'A heading, a field label or the name of a button, link or other control is text left over from a template or a component library: stand-in words ("Label", "Field label", "Button", "Heading 2", "Lorem ipsum"), a template variable the page never filled in ("{{label}}", "${title}") or what code prints for a missing value ("undefined", "null", "NaN", "[object Object]"). Screen reader users hear those words instead of what the heading or control is about, and voice control users have nothing meaningful to say. Only the whole text counts, so "Title deeds" or "Label printer settings" are not reported. Headings cite 2.4.6; field labels and control names cite 2.4.6 and 4.1.2.',
  fix: 'Replace the leftover text with words that say what the section is about, what to enter or what the control does. If the text comes from a variable, make sure the variable is set before the page renders, and give the component a real default instead of a placeholder.',
};

/** Field roles: their name is the label people read to know what to enter. */
const FIELD_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'spinbutton',
  'slider',
  'checkbox',
  'radio',
  'switch',
]);

/** Other controls whose name says what they do. */
const CONTROL_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'tab',
  'treeitem',
  'menubutton',
  'popupbutton',
  'togglebutton',
]);

/** Where an element with this accessibility role is read, or undefined when the rule doesn't read it. */
export function leftoverPlaceOf(role: string): LeftoverPlace | undefined {
  if (role === 'heading') return 'heading';
  if (FIELD_ROLES.has(role)) return 'field';
  if (CONTROL_ROLES.has(role)) return 'control';
  return undefined;
}

export interface TemplateTextLeftInput {
  /** The accessibility role (from the browser's accessibility tree). */
  role: string;
  /** The accessible name: a heading's text, a field's label, a control's name. */
  name: string;
}

export interface TemplateTextLeft {
  kind: LeftoverKind;
  place: LeftoverPlace;
  /** 2.4.6 for headings; 2.4.6 and 4.1.2 when the text is a control's accessible name. */
  wcag: string[];
}

/**
 * Pure analysis for at/template-text-left: the element's whole accessible name is template text
 * (`leftoverText`). Headings, form fields and other controls each have their own word list, so a
 * field labelled "Title" or a button named "Label" is not reported.
 */
export function detectTemplateTextLeft(input: TemplateTextLeftInput): TemplateTextLeft | undefined {
  const place = leftoverPlaceOf(input.role);
  if (!place || !input.name) return undefined;
  const kind = leftoverText(input.name, place);
  if (!kind) return undefined;
  return { kind, place, wcag: place === 'heading' ? ['2.4.6'] : ['2.4.6', '4.1.2'] };
}
