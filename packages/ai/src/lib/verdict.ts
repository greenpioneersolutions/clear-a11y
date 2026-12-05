import { z } from 'zod';

/**
 * Prompt-injection hardening, part 2: the only thing taken from a model is this schema-validated
 * verdict. Extra fields (a "tier", a "violation" flag...) are dropped; anything else is invalid.
 */
const VerdictValue = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z
    .enum(['pass', 'fail', 'uncertain', 'unsure'])
    .transform((v) => (v === 'unsure' ? 'uncertain' : v)),
);

export const VerdictSchema = z.object({
  verdict: VerdictValue,
  confidence: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(2_000),
  suggestion: z.string().trim().max(2_000).optional(),
});
export type Verdict = {
  verdict: 'pass' | 'fail' | 'uncertain';
  confidence: number;
  reason: string;
  suggestion?: string;
};

/** Most members one set answer may describe (the judges send fewer). */
export const MAX_SET_ITEMS = 50;

/** One member's answer in a set verdict. `item` is the member's 1-based number in the request. */
export const SetVerdictItemSchema = z.object({
  item: z.number().int().min(1).max(MAX_SET_ITEMS),
  verdict: VerdictValue,
  confidence: z.number().min(0).max(1),
  /** Kind of problem, from the judge's list (unknown kinds are kept as "other"). */
  issue: z.string().trim().max(60).optional(),
  reason: z.string().trim().min(1).max(2_000),
  suggestion: z.string().trim().max(2_000).optional(),
});
export type SetVerdictItem = {
  item: number;
  verdict: 'pass' | 'fail' | 'uncertain';
  confidence: number;
  issue?: string;
  reason: string;
  suggestion?: string;
};

/**
 * A set judge's answer: an overall verdict on the set plus one item per member. Same hardening
 * as `VerdictSchema`: extra fields are dropped and anything else is invalid.
 */
export const SetVerdictSchema = VerdictSchema.extend({
  items: z.array(SetVerdictItemSchema).max(MAX_SET_ITEMS),
});
export type SetVerdict = Verdict & { items: SetVerdictItem[] };

/** JSON schema sent as the structured-output format (kept to the subset all providers accept). */
export const VERDICT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail', 'uncertain'] },
    confidence: { type: 'number' },
    reason: { type: 'string' },
    suggestion: { type: 'string' },
  },
  required: ['verdict', 'confidence', 'reason'],
  additionalProperties: false,
} as const;

/** Without `suggestion`: sent when `ai.recommend` is off, so the model writes none (ADR 0020). */
export const VERDICT_JSON_SCHEMA_NO_SUGGESTION = {
  ...VERDICT_JSON_SCHEMA,
  properties: {
    verdict: VERDICT_JSON_SCHEMA.properties.verdict,
    confidence: VERDICT_JSON_SCHEMA.properties.confidence,
    reason: VERDICT_JSON_SCHEMA.properties.reason,
  },
} as const;

/** Structured-output schema for set judges. */
export const SET_VERDICT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    ...VERDICT_JSON_SCHEMA.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          item: { type: 'integer' },
          verdict: { type: 'string', enum: ['pass', 'fail', 'uncertain'] },
          confidence: { type: 'number' },
          issue: { type: 'string' },
          reason: { type: 'string' },
          suggestion: { type: 'string' },
        },
        required: ['item', 'verdict', 'confidence', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['verdict', 'confidence', 'reason', 'items'],
  additionalProperties: false,
} as const;

/** Set-judge schema without per-item `suggestion` (`ai.recommend` off). */
export const SET_VERDICT_JSON_SCHEMA_NO_SUGGESTION = {
  ...SET_VERDICT_JSON_SCHEMA,
  properties: {
    ...VERDICT_JSON_SCHEMA_NO_SUGGESTION.properties,
    items: {
      ...SET_VERDICT_JSON_SCHEMA.properties.items,
      items: {
        ...SET_VERDICT_JSON_SCHEMA.properties.items.items,
        properties: {
          item: SET_VERDICT_JSON_SCHEMA.properties.items.items.properties.item,
          verdict: SET_VERDICT_JSON_SCHEMA.properties.items.items.properties.verdict,
          confidence: SET_VERDICT_JSON_SCHEMA.properties.items.items.properties.confidence,
          issue: SET_VERDICT_JSON_SCHEMA.properties.items.items.properties.issue,
          reason: SET_VERDICT_JSON_SCHEMA.properties.items.items.properties.reason,
        },
      },
    },
  },
} as const;

/**
 * The body of the first ``` fence, without an optional "json" tag, or undefined. A linear scan:
 * a /```(?:json)?\s*([\s\S]*?)```/ regex backtracks on long runs of whitespace in model output.
 */
export function fencedBody(text: string): string | undefined {
  const open = text.indexOf('```');
  if (open < 0) return undefined;
  let start = open + 3;
  if (text.slice(start, start + 4).toLowerCase() === 'json') start += 4;
  const close = text.indexOf('```', start);
  return close < 0 ? undefined : text.slice(start, close).trim();
}

function candidatesFrom(text: string): string[] {
  const trimmed = text.trim();
  const out = [trimmed];
  const fenced = fencedBody(trimmed);
  if (fenced !== undefined) out.push(fenced);
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) out.push(trimmed.slice(first, last + 1));
  return out;
}

export type ParsedVerdict = { ok: true; verdict: Verdict } | { ok: false; error: string };

/** Object keys whose value is null read as absent (strict OpenAI schemas send null for them). */
function dropNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropNulls);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, dropNulls(v)]),
    );
  return value;
}

/** Parses model text against a schema: plain JSON, fenced JSON, or JSON surrounded by prose. */
export function parseWith<T>(
  text: string,
  schema: z.ZodType,
): { ok: true; verdict: T } | { ok: false; error: string } {
  let lastError = 'no JSON object found';
  for (const candidate of candidatesFrom(text)) {
    let json: unknown;
    try {
      json = JSON.parse(candidate);
    } catch {
      continue;
    }
    const parsed = schema.safeParse(dropNulls(json));
    if (parsed.success) return { ok: true, verdict: parsed.data as T };
    lastError = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  }
  return { ok: false, error: lastError };
}

/** Parses model text into a verdict: plain JSON, fenced JSON, or JSON surrounded by prose. */
export function parseVerdict(text: string): ParsedVerdict {
  return parseWith<Verdict>(text, VerdictSchema);
}

export type ParsedSetVerdict = { ok: true; verdict: SetVerdict } | { ok: false; error: string };

/** Parses a set judge's answer. Items for the same member twice keep the first. */
export function parseSetVerdict(text: string): ParsedSetVerdict {
  const parsed = parseWith<SetVerdict>(text, SetVerdictSchema);
  if (!parsed.ok) return parsed;
  const seen = new Set<number>();
  const items = parsed.verdict.items.filter((i) => !seen.has(i.item) && seen.add(i.item));
  return { ok: true, verdict: { ...parsed.verdict, items } };
}
