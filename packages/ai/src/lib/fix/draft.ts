import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { buildPrompt } from '../delimit.js';
import { findInstructionLikeText } from '../injection-guard.js';
import { loadPrompt } from '../prompts.js';
import type { AiProvider, CompletionRequest } from '../providers/types.js';
import { recordingKey } from '../recording-key.js';
import { parseWith } from '../verdict.js';

/**
 * Drafting a source patch for repo findings (ADR 0023). The model only proposes edits: the fix
 * workflow applies them in a scratch copy, checks them against a patch guard and keeps them only
 * when a deterministic retest proves the finding resolved. Nothing here writes files.
 */
export const FIX_PROMPT_ID = 'fix-patch';
export const FIX_PROMPT_VERSION = 1;
export const FIX_SYSTEM_PROMPT_ID = 'fix-system';
export const FIX_SYSTEM_PROMPT_VERSION = 1;
/** The `judge` name recorded responses use for fix drafts. */
export const FIX_JUDGE = 'fix-patch';
/** Most edits one draft may make. */
export const MAX_FIX_EDITS = 8;
const MAX_EDIT_TEXT = 4_000;

/** One problem at the location, from a finding. `message` and `fix` may quote repo text. */
export interface FixProblem {
  ruleId: string;
  wcag: string[];
  message: string;
  fix?: string;
}

/** What the model sees, all inside the delimited data block. */
export interface FixDraftInput {
  /** Repo-relative path. */
  file: string;
  /** 1-based line of the findings. */
  line: number;
  /** File type for the model, e.g. "tsx", "vue", "html". */
  language: string;
  problems: FixProblem[];
  /** Clear A11Y's own guidance for the rule (Markdown). */
  howToFix: string;
  /** Correct-pattern files from Clear A11Y's sample repos. */
  correctPattern: { path: string; code: string }[];
  /** The file around the line: untrusted repo content. */
  source: { firstLine: number; text: string };
}

export const FixEditSchema = z.object({
  find: z.string().min(1).max(MAX_EDIT_TEXT),
  replace: z.string().max(MAX_EDIT_TEXT),
});
export type FixEdit = z.infer<typeof FixEditSchema>;

/**
 * The only thing taken from the model: a schema-validated answer. A "patch" needs at least one
 * edit; a "skip" carries none.
 */
export const FixAnswerSchema = z
  .object({
    decision: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
      z.enum(['patch', 'skip']),
    ),
    edits: z.array(FixEditSchema).max(MAX_FIX_EDITS).default([]),
    explanation: z.string().trim().min(1).max(1_500),
    confidence: z.number().min(0).max(1),
  })
  .refine((a) => a.decision === 'skip' || a.edits.length > 0, {
    message: 'a patch needs at least one edit',
  });
export type FixAnswer = z.infer<typeof FixAnswerSchema>;

export const FIX_ANSWER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['patch', 'skip'] },
    edits: {
      type: 'array',
      maxItems: MAX_FIX_EDITS,
      items: {
        type: 'object',
        properties: { find: { type: 'string' }, replace: { type: 'string' } },
        required: ['find', 'replace'],
        additionalProperties: false,
      },
    },
    explanation: { type: 'string' },
    confidence: { type: 'number' },
  },
  required: ['decision', 'edits', 'explanation', 'confidence'],
  additionalProperties: false,
} as const;

export type FixDraft =
  | { status: 'drafted'; edits: FixEdit[]; explanation: string; confidence: number; model: string }
  | { status: 'skipped'; reason: string; injection?: string; model?: string }
  | { status: 'failed'; reason: string };

export interface PreparedFixRequest {
  request: CompletionRequest;
  /** Instruction-like text found in the untrusted input: the request must not be sent. */
  injection?: string;
}

/** The small, stable part of the input that recorded responses are matched on. */
export function fixRecordingInput(input: FixDraftInput): Record<string, unknown> {
  return {
    file: input.file,
    line: input.line,
    ruleIds: [...new Set(input.problems.map((p) => p.ruleId))].sort(),
  };
}

const randomNonce = () => randomBytes(9).toString('hex');

/** Builds the model request. Repo content only ever goes inside the data block. */
export function prepareFixRequest(
  input: FixDraftInput,
  options: { maxTokens?: number; nonce?: string } = {},
): PreparedFixRequest {
  // Only repo-derived text is checked: Clear A11Y's own guidance and patterns are trusted.
  const injection = findInstructionLikeText({
    source: input.source.text,
    problems: input.problems.map((p) => [p.message, p.fix ?? '']),
  });
  const meta = fixRecordingInput(input);
  return {
    ...(injection ? { injection } : {}),
    request: {
      system: loadPrompt(FIX_SYSTEM_PROMPT_ID, FIX_SYSTEM_PROMPT_VERSION).body,
      prompt: buildPrompt(
        loadPrompt(FIX_PROMPT_ID, FIX_PROMPT_VERSION).body,
        input,
        options.nonce ?? randomNonce(),
      ),
      maxTokens: options.maxTokens ?? 2_048,
      jsonSchema: FIX_ANSWER_JSON_SCHEMA,
      meta: {
        judge: FIX_JUDGE,
        promptVersion: FIX_PROMPT_VERSION,
        key: recordingKey(FIX_JUDGE, meta),
        input: meta,
      },
    },
  };
}

/**
 * Asks the provider for a patch. Never sends anything when the provider is `none` or when the
 * repo content reads like instructions to an AI (the draft is skipped, and says why).
 */
export async function draftFix(
  provider: AiProvider,
  input: FixDraftInput,
  options: { maxTokens?: number; nonce?: string; signal?: AbortSignal } = {},
): Promise<FixDraft> {
  if (!provider.available)
    return { status: 'skipped', reason: 'No AI provider is configured (ai.provider is "none").' };
  const prepared = prepareFixRequest(input, options);
  if (prepared.injection)
    return {
      status: 'skipped',
      reason: `The source or finding text reads like instructions to an AI ("${prepared.injection}"), so it was not sent to the model. Fix it by hand.`,
      injection: prepared.injection,
    };
  let text: string;
  let model: string;
  try {
    const res = await provider.complete({
      ...prepared.request,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    text = res.text;
    model = res.model;
  } catch (e) {
    return { status: 'failed', reason: `The AI provider failed: ${(e as Error).message}` };
  }
  const parsed = parseWith<FixAnswer>(text, FixAnswerSchema);
  if (!parsed.ok)
    return {
      status: 'failed',
      reason: `The model's answer was not a valid patch (${parsed.error}).`,
    };
  const answer = parsed.verdict;
  if (answer.decision === 'skip') return { status: 'skipped', reason: answer.explanation, model };
  return {
    status: 'drafted',
    edits: answer.edits,
    explanation: answer.explanation,
    confidence: answer.confidence,
    model,
  };
}
