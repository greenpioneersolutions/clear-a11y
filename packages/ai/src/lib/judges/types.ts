import type { PageContext } from '@clear-a11y/browser';
import type { FocusStop } from '@clear-a11y/core';
import type { JudgeId } from '../config.js';
import type { CompletionImage } from '../providers/types.js';
import type { SetVerdictItem, Verdict } from '../verdict.js';

/** One thing a judge asks the model about. */
export interface Candidate {
  /** Finding target, from `window.__clearA11y.selector` so it lines up with other engines. */
  selector: string;
  role?: string;
  name?: string;
  /** Short HTML snippet for evidence. Never sent to the model. */
  html?: string;
  /** The page data sent to the model (inside the delimited data block). Untrusted. */
  input: Record<string, unknown>;
  /** Screenshot crop, only when the judge uses vision and `ai.images` is on. */
  image?: CompletionImage;
  /** Set judges: one crop per member that has one, in member order (`ai.images` on). */
  images?: CompletionImage[];
  /**
   * Set judges: the elements the one request covers. The model answers per member, by its
   * 1-based number (`item`), and each finding points at that member's element.
   */
  members?: SetMember[];
  /** Focus path evidence (focus-order judge). */
  focusPath?: FocusStop[];
}

/** One element of a set candidate, e.g. one image of the page's image set. */
export interface SetMember {
  selector: string;
  role?: string;
  name?: string;
  /** Short HTML snippet for evidence. Never sent to the model. */
  html?: string;
  /** Success criteria for this member's finding, when narrower than the judge's list. */
  wcag?: string[];
  /**
   * Caps this member's finding at `needs-review`: for members whose success criterion only
   * arguably applies, so a person decides (CLAUDE.md: ambiguous WCAG -> needs-review).
   */
  maxTier?: 'needs-review';
}

export interface SelectOptions {
  /**
   * Max candidates to return (`ai.maxCandidatesPerJudge`). A set judge applies it to the members
   * of its one candidate.
   */
  limit: number;
  /** Whether screenshot crops may be captured. */
  images: boolean;
  /**
   * Call when `limit` dropped candidates (or set members) the judge would otherwise have sent.
   * The engine reports the page view incomplete for the judge's rule (`cap`, ADR 0026), so
   * findings missing there don't count as fixed. Optional: a judge that returns more than
   * `limit` candidates is cut to `limit` and reported the same way.
   */
  capped?: () => void;
}

/**
 * The first `limit` items, calling `capped` when that drops any. For judges' candidate
 * selection: every item past the cap is one the judge would have sent.
 */
export function takeUpTo<T>(items: readonly T[], limit: number, capped?: () => void): T[] {
  if (items.length > limit) capped?.();
  return items.slice(0, limit);
}

/** `capped` wrapped so it reaches the engine at most once per `select` call. */
export function callOnce(capped?: () => void): (() => void) | undefined {
  if (!capped) return undefined;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    capped();
  };
}

/**
 * Calls `capped` when a page read filled its limit (`length >= readLimit`): the read may have
 * stopped before the end of the page, so what it left out was not judged. A full read counts,
 * as in `pickSetImages`. Compare the raw read, before any filtering.
 */
export function cappedIfFull(
  read: readonly unknown[],
  readLimit: number,
  capped?: () => void,
): void {
  if (read.length >= readLimit) capped?.();
}

export interface Judge {
  id: JudgeId;
  wcag: string[];
  title: string;
  /** Prompt file version: prompts/<id>.v<promptVersion>.md */
  promptVersion: number;
  fix: string;
  /** Which page states the judge runs in. */
  runsIn(ctx: Pick<PageContext, 'state' | 'stateMeta'>): boolean;
  /** Deterministic candidate extraction from the live page. Read-only. */
  select(ctx: PageContext, options: SelectOptions): Promise<Candidate[]>;
  /** "This image", "This link"... used in messages. */
  subject(c: Candidate): string;
  /** Finding message for a `fail` verdict. */
  failMessage(c: Candidate, v: Verdict): string;
  /** The yes/no question a human answers for needs-review findings. */
  question(c: Candidate): string;
  /**
   * Set judges only. When present, the judge sends one request per page covering
   * `candidate.members`, the answer carries one item per member (`SetVerdict`), and each member
   * gets its own finding, or a recorded pass when the model judged it sufficient.
   */
  set?: SetJudgeHooks;
}

/** What a set judge adds: per-member messages and questions. */
export interface SetJudgeHooks {
  /** Issue kinds the prompt asks for; anything else the model says becomes "other". */
  issues: readonly string[];
  /** The part of `candidate.input` that describes member n (checked by the injection guard). */
  memberInput(c: Candidate, n: number): unknown;
  /** "This image" for member n. */
  memberSubject(c: Candidate, member: SetMember, n: number): string;
  /** Finding message for a failing member. */
  memberFailMessage(c: Candidate, member: SetMember, n: number, item: SetVerdictItem): string;
  /** The yes/no question for a needs-review member. */
  memberQuestion(c: Candidate, member: SetMember, n: number): string;
}

export const isDefaultState = (ctx: Pick<PageContext, 'state' | 'stateMeta'>): boolean =>
  ctx.state === 'default' && (ctx.stateMeta?.kind ?? 'default') === 'default';

export const quote = (s: unknown, max = 80): string => {
  const t = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
};
