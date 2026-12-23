import type { RuleMeta, Tier } from '@clear-a11y/core';
import { normalizeLabel, words } from '../lib/input-purpose-words.js';
import { AUTOFILL_FIELDS } from './autocomplete-missing.js';

export const autocompleteConflictRule: RuleMeta = {
  id: 'at/autocomplete-conflict',
  engine: 'engine-at',
  wcag: ['1.3.5'],
  tier: 'likely',
  title: 'Autocomplete tokens contradict each other',
  description:
    'Fields in one form or group have autocomplete tokens that cannot all be right: one address group mixes "shipping" and "billing", a split field has one part but not the other (cc-exp-month with no cc-exp-year), or a whole token sits next to its own parts. One of the tokens names the wrong purpose (failure F107), so autofill puts data in the wrong place and people who rely on it must find and fix it by hand.',
  fix: 'Give every field in a group the same "shipping" or "billing" token, and give each part of a split field its own part token (cc-exp-month and cc-exp-year; bday-day, bday-month and bday-year).',
};

/** One field's parsed autocomplete value (HTML autofill detail tokens). */
export interface AutofillDetail {
  /** `section-*` token, if any. */
  section?: string;
  /** "shipping" or "billing", if any. */
  mode?: 'shipping' | 'billing';
  /** "home", "work", "mobile", "fax" or "pager", if any. */
  contact?: string;
  /** The autofill field name ("email", "cc-exp-month"...). */
  field: string;
}

const CONTACT = new Set(['home', 'work', 'mobile', 'fax', 'pager']);

/**
 * Parses an autocomplete value in the order the HTML standard gives: optional `section-*`, optional
 * `shipping`/`billing`, optional contact token, the field name, optional `webauthn`. Returns
 * undefined when the last token is not an autofill field name (empty, on, off or invalid).
 */
export function parseAutofill(value: string | null): AutofillDetail | undefined {
  const tokens = (value ?? '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((t) => t && t !== 'webauthn');
  const field = tokens.pop();
  if (field === undefined || !AUTOFILL_FIELDS.has(field)) return undefined;
  const detail: AutofillDetail = { field };
  for (const t of tokens) {
    if (t.startsWith('section-')) detail.section = t;
    else if (t === 'shipping' || t === 'billing') detail.mode = t;
    else if (CONTACT.has(t)) detail.contact = t;
  }
  return detail;
}

/** What the engine collects for one field. */
export interface TokenField {
  selector: string;
  /** The field's label text, as read for at/autocomplete-missing. */
  label: string;
  /** The field's own autocomplete value (or its form's), or null. */
  autocomplete: string | null;
  /** Identifies the field's form; '' when it is in no form. */
  form: string;
  /** Identifies the field's group (fieldset or role=group); '' when it is in no group. */
  group: string;
  /** The group's question (its legend or name), for messages and for "Delivery address" groups. */
  groupName?: string;
  /** The token another 1.3.5 check already reported this field should have, if any. */
  expected?: string;
}

export type ConflictKind = 'mixed-sections' | 'duplicate-purpose' | 'split-part-missing';

export interface TokenConflict {
  kind: ConflictKind;
  /** The field the finding is about. */
  selector: string;
  tier: Tier;
  /** The token the field (or its missing partner) should have, when one follows. */
  expected?: string;
  /** The token the field has. */
  found: string;
  /** The other fields involved. */
  related: string[];
  /** `split-part-missing` on a field that has the whole token (cc-exp) next to its parts. */
  whole?: true;
}

/**
 * Group questions in English, German, French, Spanish, Italian and Portuguese (normalized: no
 * accents, lower case).
 */
const SHIPPING_WORDS = words(
  'shipping',
  'delivery',
  'deliver',
  'liefer\\p{L}*',
  'livraison',
  'envio',
  'spedizione',
  'consegna',
  'entrega',
);
const BILLING_WORDS = words(
  'billing',
  'invoice',
  'payment',
  'rechnung\\p{L}*',
  'facturation',
  'facturacion',
  'fatturazione',
  'pagamento',
  'cobranca',
  'faturacao',
);

/** Labels of fields that repeat another field on purpose ("Confirm email", "Repeat password"). */
const CONFIRM_WORDS = words(
  'confirm',
  'confirmation',
  'repeat',
  're-?enter',
  're-?type',
  'again',
  'verify',
  'bestatigen',
  'bestatigung',
  'wiederholen',
  'confirmer',
  'confirmez',
  'repeter',
  'confirmar',
  'repetir',
  'conferma',
  'ripeti',
  'confirme',
  'repita',
);

/** Field names a form may legitimately carry twice (a new password and its confirmation). */
const REPEATABLE = new Set(['new-password']);

/**
 * Split fields: each whole and the parts that make it up. A form that has one part needs the
 * others; a form that has the whole and a part has given one field the wrong token.
 */
const SPLITS: ReadonlyArray<{ whole: string; parts: readonly string[] }> = [
  { whole: 'cc-exp', parts: ['cc-exp-month', 'cc-exp-year'] },
  { whole: 'bday', parts: ['bday-day', 'bday-month', 'bday-year'] },
  { whole: 'tel-local', parts: ['tel-local-prefix', 'tel-local-suffix'] },
];

/** The parts a split field needs, given the parts it has. A month and year of birth may stand alone. */
function neededParts(whole: string, parts: readonly string[], present: Set<string>): string[] {
  if (whole === 'bday' && !present.has('bday-day'))
    return ['bday-month', 'bday-year'].filter((p) => !present.has(p));
  return parts.filter((p) => !present.has(p));
}

interface Parsed extends TokenField {
  detail: AutofillDetail;
}

/** Fields of one section and mode (a "shipping" and a "billing" postcode are not the same field). */
const sectionKey = (d: AutofillDetail) => `${d.section ?? ''}|${d.mode ?? ''}`;

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    out.set(k, [...(out.get(k) ?? []), item]);
  }
  return out;
}

/** "shipping" or "billing" from a group's question ("Delivery address", "Billing details"). */
function groupMode(name: string | undefined): 'shipping' | 'billing' | undefined {
  const n = normalizeLabel(name ?? '');
  const shipping = SHIPPING_WORDS.test(n);
  const billing = BILLING_WORDS.test(n);
  return shipping === billing ? undefined : shipping ? 'shipping' : 'billing';
}

/** One group mixes "shipping" and "billing": the fields that disagree with the group. */
function mixedSections(fields: readonly Parsed[]): TokenConflict[] {
  const out: TokenConflict[] = [];
  for (const [group, members] of groupBy(fields, (f) => f.group)) {
    if (!group) continue;
    const withMode = members.filter((f) => f.detail.mode);
    const shipping = withMode.filter((f) => f.detail.mode === 'shipping');
    const billing = withMode.filter((f) => f.detail.mode === 'billing');
    if (!shipping.length || !billing.length) continue;
    const named = groupMode(members[0]?.groupName);
    const keep =
      named ??
      (shipping.length === billing.length
        ? withMode[0]!.detail.mode!
        : shipping.length > billing.length
          ? 'shipping'
          : 'billing');
    const odd = keep === 'shipping' ? billing : shipping;
    for (const f of odd) {
      out.push({
        kind: 'mixed-sections',
        selector: f.selector,
        tier: 'likely',
        expected: (f.autocomplete ?? '')
          .toLowerCase()
          .trim()
          .replace(/\b(?:shipping|billing)\b/g, keep),
        found: f.autocomplete ?? '',
        related: (keep === 'shipping' ? shipping : billing).map((r) => r.selector),
      });
    }
  }
  return out;
}

/** Fields in one form (or, outside forms, one group) that claim exactly the same purpose. */
function duplicates(fields: readonly Parsed[]): TokenConflict[] {
  const out: TokenConflict[] = [];
  const scoped = fields.filter((f) => f.form || f.group);
  const key = (f: Parsed) =>
    [
      f.form || `group:${f.group}`,
      sectionKey(f.detail),
      f.detail.contact ?? '',
      f.detail.field,
    ].join('|');
  for (const members of groupBy(scoped, key).values()) {
    if (members.length < 2 || REPEATABLE.has(members[0]!.detail.field)) continue;
    const real = members.filter((f) => !CONFIRM_WORDS.test(normalizeLabel(f.label)));
    if (real.length < 2) continue;
    const [first, ...rest] = real;
    for (const f of rest) {
      // Another check already says what this field should be.
      if (f.expected) continue;
      out.push({
        kind: 'duplicate-purpose',
        selector: f.selector,
        tier: 'needs-review',
        found: f.autocomplete ?? '',
        related: [first!.selector],
      });
    }
  }
  return out;
}

/** A split field with a part missing, or with the whole token on one of its parts. */
function splitParts(all: readonly TokenField[], fields: readonly Parsed[]): TokenConflict[] {
  const out: TokenConflict[] = [];
  const scopeOf = (f: TokenField) => f.form || (f.group ? `group:${f.group}` : '');
  for (const [scope, members] of groupBy(fields, (f) => `${scopeOf(f)}#${sectionKey(f.detail)}`)) {
    if (scope.startsWith('#')) continue;
    for (const { whole, parts } of SPLITS) {
      const withPart = members.filter((f) => parts.includes(f.detail.field));
      if (!withPart.length) continue;
      const present = new Set(withPart.map((f) => f.detail.field));
      const missing = neededParts(whole, parts, present);
      if (!missing.length) continue;
      const anchor = withPart[0]!;
      const related = withPart.map((f) => f.selector);
      // A field with the whole token where a part should be: the browser fills "MM/YY" into "Year".
      const wholes = members.filter((f) => f.detail.field === whole);
      if (wholes.length) {
        for (const f of wholes) {
          out.push({
            kind: 'split-part-missing',
            selector: f.selector,
            tier: 'likely',
            ...(missing.length === 1 ? { expected: missing[0] } : {}),
            found: f.autocomplete ?? '',
            related,
            whole: true,
          });
        }
        continue;
      }
      // Fields next to the part with no token: one of them is probably the missing part.
      const sameScope = all.filter(
        (f) =>
          scopeOf(f) === scopeOf(anchor) &&
          !parseAutofill(f.autocomplete) &&
          !related.includes(f.selector),
      );
      // Another check already reports the missing part's field with the right token.
      if (sameScope.some((f) => f.expected && missing.includes(f.expected))) continue;
      const inGroup = anchor.group ? sameScope.filter((f) => f.group === anchor.group) : [];
      if (!sameScope.length) continue;
      out.push({
        kind: 'split-part-missing',
        selector: anchor.selector,
        tier: inGroup.length ? 'likely' : 'needs-review',
        ...(missing.length === 1 ? { expected: missing[0] } : {}),
        found: anchor.autocomplete ?? '',
        related: (inGroup.length ? inGroup : sameScope).map((f) => f.selector),
      });
    }
  }
  return out;
}

/**
 * Pure analysis for at/autocomplete-conflict: tokens in one form or group that contradict each
 * other (WCAG failure F107 for one of them).
 * - `mixed-sections` (`likely`): one fieldset or group mixes "shipping" and "billing". The group's
 *   question ("Delivery address") or else most of its fields decide which is right.
 * - `split-part-missing`: a split field has a part but not the rest (cc-exp-month with no
 *   cc-exp-year), or the whole token sits on another field next to its parts. `likely` when an
 *   untokened field in the same group is probably the missing part, or a field holds the whole;
 *   `needs-review` when the only candidates are elsewhere in the form. Nothing when the form has
 *   no field that could be the missing part.
 * - `duplicate-purpose` (`needs-review`): two fields of one form claim exactly the same purpose,
 *   section and contact. Confirmation fields and new-password pairs are skipped; two phone fields
 *   can both be phones, so a person decides.
 */
export function detectTokenConflicts(fields: readonly TokenField[]): TokenConflict[] {
  const parsed = fields.flatMap((f) => {
    const detail = parseAutofill(f.autocomplete);
    return detail ? [{ ...f, detail }] : [];
  });
  const out = [...mixedSections(parsed), ...splitParts(fields, parsed), ...duplicates(parsed)];
  // One finding per field: the first (most specific) conflict wins.
  const seen = new Set<string>();
  return out.filter((c) => !seen.has(c.selector) && seen.add(c.selector));
}
