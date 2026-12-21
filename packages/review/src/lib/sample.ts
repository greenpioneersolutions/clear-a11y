import type { Finding, ScanResult } from '@clear-a11y/core';
import { COMMON_PAGE_KINDS, normalizeUrl, type CommonPageKind } from '@clear-a11y/crawler';
import { z } from 'zod';
import type { OverlayPageStop, OverlaySampleRow } from './overlay/types.js';
import type { QueueItem, ReviewSession } from './schema.js';

/**
 * A WCAG-EM page sample in guided review (#183 item 4). `clear-a11y sample` proposes the pages an
 * audit looks at (WCAG-EM step 3: common pages, essential flows, one or two pages of each template
 * and a few random pages). A review started with that sample walks the sampled pages in the
 * sample's order: on each page the tester judges its findings, then checks the rest of the page by
 * hand and marks the page reviewed. The audit report states the sample and how much of it was
 * reviewed.
 *
 * Marking a page reviewed is the tester's record of what they looked at. It never creates, changes
 * or clears a finding, and a reviewed page is not a claim that the page has no barriers.
 */

/** Why a page is in the sample (`SampleReason` in @clear-a11y/crawler). */
export const SAMPLE_REASONS = ['common', 'essential', 'template', 'random'] as const;
export type SampleReasonName = (typeof SAMPLE_REASONS)[number];

/** What the tester did at a sampled page. `skipped`: they moved on without reviewing it. */
export const SAMPLE_PAGE_STATUSES = ['reviewed', 'skipped'] as const;
export type SamplePageStatus = (typeof SAMPLE_PAGE_STATUSES)[number];

export const SamplePageReviewSchema = z.object({
  status: z.enum(SAMPLE_PAGE_STATUSES),
  /** ISO time of the latest mark. */
  at: z.string(),
  note: z.string().optional(),
  /** Time the page stop was on screen before each mark, summed over visits (milliseconds). */
  timeSpentMs: z.number().int().nonnegative(),
});
export type SamplePageReview = z.infer<typeof SamplePageReviewSchema>;

export const ReviewSamplePageSchema = z.object({
  /** The page URL, as the scan report spells it when the scan has the page. */
  url: z.string().min(1),
  /** The id of the page's template in the sample (`t1`, `t2`, ...). */
  template: z.string().min(1),
  /** Why the page is in the sample, first reason first. */
  reasons: z.array(z.enum(SAMPLE_REASONS)).min(1),
  /** The kind of common page, when `reasons` includes `common`. */
  kind: z.enum(COMMON_PAGE_KINDS).optional(),
  /** False when the scan being reviewed did not load this page: it has no findings to judge. */
  scanned: z.boolean().optional(),
  /** Set once the tester marked the page reviewed, or moved on without reviewing it. */
  review: SamplePageReviewSchema.optional(),
});
export type ReviewSamplePage = z.infer<typeof ReviewSamplePageSchema>;

export const ReviewSampleTemplateSchema = z.object({
  id: z.string().min(1),
  /** The URL patterns of its pages, most common first. */
  patterns: z.array(z.string()),
  /** How many of the pages found belong to it. */
  pages: z.number().int().nonnegative(),
});
export type ReviewSampleTemplate = z.infer<typeof ReviewSampleTemplateSchema>;

/** The sample a session walks, from `sample.json`, with what the tester did at each page. */
export const ReviewSampleSchema = z.object({
  /** The sample file as the user gave it (never made absolute). */
  file: z.string().optional(),
  site: z.string(),
  /** The seed of the random pages: the same pages and seed give the same sample. */
  seed: z.string(),
  perTemplate: z.number().int().min(1).max(2),
  randomShare: z.number().min(0).max(1),
  /** How many pages the sample was chosen from. */
  pagesFound: z.number().int().nonnegative(),
  templates: z.array(ReviewSampleTemplateSchema),
  /** The sampled pages in review order: the sample's own order. */
  pages: z.array(ReviewSamplePageSchema).min(1),
});
export type ReviewSample = z.infer<typeof ReviewSampleSchema>;

/** The parts of `sample.json` (written by `clear-a11y sample`) a review reads. */
const SampleFileSchema = z.object({
  site: z.string().min(1),
  seed: z.string(),
  perTemplate: z.number().int().min(1).max(2),
  randomShare: z.number().min(0).max(1),
  pages: z.number().int().nonnegative(),
  templates: z.array(
    z.object({
      id: z.string().min(1),
      patterns: z.array(z.string()).default([]),
      members: z.array(z.object({ url: z.string() })),
    }),
  ),
  sample: z
    .array(
      z.object({
        url: z.string().min(1),
        template: z.string().min(1),
        reasons: z.array(z.enum(SAMPLE_REASONS)).min(1),
        kind: z.enum(COMMON_PAGE_KINDS).optional(),
      }),
    )
    .min(1),
});

/**
 * Reads a `sample.json` from `clear-a11y sample` (already parsed from JSON) into the sample a
 * review walks. Throws a readable error when it isn't one, when a page is not an http(s) URL, or
 * when a page names a template the file doesn't have. Pages listed twice are kept once. Pure.
 */
export function parseSampleFile(data: unknown, file?: string): ReviewSample {
  const name = file ?? 'the sample file';
  const parsed = SampleFileSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new Error(
      `${name} is not a sample.json from clear-a11y sample (${where}${issue?.message ?? 'invalid'})`,
    );
  }
  const s = parsed.data;
  const templateIds = new Set(s.templates.map((t) => t.id));
  const seen = new Set<string>();
  const pages: ReviewSamplePage[] = [];
  for (const p of s.sample) {
    const url = normalizeUrl(p.url);
    if (!url) throw new Error(`${name}: ${p.url} is not an http(s) URL`);
    if (!templateIds.has(p.template))
      throw new Error(
        `${name}: ${p.url} names template ${p.template}, which the file doesn't list`,
      );
    if (seen.has(url)) continue;
    seen.add(url);
    pages.push({
      url,
      template: p.template,
      reasons: [...new Set(p.reasons)],
      ...(p.kind ? { kind: p.kind } : {}),
    });
  }
  return {
    ...(file ? { file } : {}),
    site: s.site,
    seed: s.seed,
    perTemplate: s.perTemplate,
    randomShare: s.randomShare,
    pagesFound: s.pages,
    templates: s.templates.map((t) => ({
      id: t.id,
      patterns: t.patterns,
      pages: t.members.length,
    })),
    pages,
  };
}

/**
 * The form two URLs of the same page share: http(s), no fragment, and no trailing slash on a path
 * other than `/`. So `https://a.test/shop/` in a sample matches `https://a.test/shop` in a report.
 */
export function samePageKey(url: string): string | undefined {
  const n = normalizeUrl(url);
  if (!n) return undefined;
  const u = new URL(n);
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
  return u.href;
}

/**
 * The sample with each page spelled as the scan spells it (so findings match it), and `scanned`
 * set from the pages the scan loaded. Pure.
 */
export function alignSample(
  sample: ReviewSample,
  result: Pick<ScanResult, 'pages' | 'targets' | 'findings'>,
): ReviewSample {
  const byKey = new Map<string, string>();
  const scannedKeys = new Set<string>();
  const remember = (url: string, scanned: boolean) => {
    const key = samePageKey(url);
    if (!key) return;
    if (!byKey.has(key)) byKey.set(key, url);
    if (scanned) scannedKeys.add(key);
  };
  // Findings first: their spelling is the one the queue matches against.
  for (const f of result.findings) remember(f.page.url, true);
  for (const p of result.pages) remember(p.url, !p.error);
  for (const t of result.targets) remember(t, false);
  const seen = new Set<string>();
  const pages: ReviewSamplePage[] = [];
  for (const p of sample.pages) {
    const key = samePageKey(p.url);
    const url = (key && byKey.get(key)) || p.url;
    if (seen.has(url)) continue;
    seen.add(url);
    pages.push({ ...p, url, scanned: !!key && scannedKeys.has(key) });
  }
  return { ...sample, pages };
}

/** The sampled pages in review order, or undefined for a session without a sample. */
export function samplePageOrder(session: Pick<ReviewSession, 'sample'>): string[] | undefined {
  return session.sample?.pages.map((p) => p.url);
}

export interface SamplePageInput {
  url: string;
  status: SamplePageStatus;
  note?: string;
  /** Time on screen for this visit; added to earlier visits. */
  timeSpentMs?: number;
  now?: Date;
}

/**
 * Records what the tester did at a sampled page and returns the updated session (the input is not
 * changed). Marking again replaces the status and adds the time. Findings are never touched.
 */
export function markSamplePage(session: ReviewSession, input: SamplePageInput): ReviewSession {
  const sample = session.sample;
  const at = sample?.pages.findIndex((p) => p.url === input.url) ?? -1;
  if (!sample || at === -1) throw new Error(`${input.url} is not a page of this review's sample`);
  const now = (input.now ?? new Date()).toISOString();
  const page = sample.pages[at] as ReviewSamplePage;
  const note = input.note?.trim();
  const review: SamplePageReview = {
    status: input.status,
    at: now,
    ...(note ? { note } : {}),
    timeSpentMs: Math.max(
      0,
      Math.round((page.review?.timeSpentMs ?? 0) + (input.timeSpentMs ?? 0)),
    ),
  };
  const pages = sample.pages.map((p, i) => (i === at ? { ...p, review } : p));
  return { ...session, updatedAt: now, sample: { ...sample, pages } };
}

/** The cursor of a page stop (finding ids are hashes, so they never look like this). */
export function pageCursor(url: string): string {
  return `page:${url}`;
}

/**
 * One stop of the review walk: a queued finding, or (in a session with a sample) a sampled page,
 * after its findings, where the tester checks the rest of the page and marks it reviewed.
 */
export type ReviewStep =
  | { kind: 'finding'; id: string; item: QueueItem }
  | {
      kind: 'page';
      id: string;
      page: ReviewSamplePage;
      /** 1-based position in the sample. */
      n: number;
      of: number;
    };

/**
 * The review walk (pure). Without a sample it is the queue. With one, it goes through the sampled
 * pages in the sample's order: each page's queued findings, then the page itself. Findings on pages
 * outside the sample (none, unless the session was edited) come last.
 */
export function buildSteps(
  session: Pick<ReviewSession, 'sample'>,
  queue: readonly QueueItem[],
): ReviewStep[] {
  const findingStep = (item: QueueItem): ReviewStep => ({
    kind: 'finding',
    id: item.finding.id,
    item,
  });
  const pages = session.sample?.pages;
  if (!pages?.length) return queue.map(findingStep);
  const onPage = new Map<string, QueueItem[]>();
  for (const item of queue) {
    const list = onPage.get(item.finding.page.url) ?? [];
    list.push(item);
    onPage.set(item.finding.page.url, list);
  }
  const steps: ReviewStep[] = [];
  pages.forEach((page, i) => {
    for (const item of onPage.get(page.url) ?? []) steps.push(findingStep(item));
    onPage.delete(page.url);
    steps.push({ kind: 'page', id: pageCursor(page.url), page, n: i + 1, of: pages.length });
  });
  for (const rest of onPage.values()) for (const item of rest) steps.push(findingStep(item));
  return steps;
}

/** True while a step waits for the tester: a finding without a verdict, a page not marked. */
export function isPendingStep(step: ReviewStep): boolean {
  return step.kind === 'finding' ? !step.item.verdict : !step.page.review;
}

/** Index of the first pending step at or after `from` (wrapping), or -1. */
export function nextPendingStep(steps: readonly ReviewStep[], from = 0): number {
  for (let n = 0; n < steps.length; n++) {
    const i = (from + n) % steps.length;
    const step = steps[i];
    if (step && isPendingStep(step)) return i;
  }
  return -1;
}

/** Where a walk starts: the cursor's step if it is still pending, otherwise the next pending one. */
export function startStep(session: Pick<ReviewSession, 'cursor'>, steps: readonly ReviewStep[]) {
  const at = session.cursor ? steps.findIndex((s) => s.id === session.cursor) : -1;
  return nextPendingStep(steps, Math.max(0, at));
}

/**
 * Where to go after the step `decidedId` was decided (`nextIndex` in queue.ts, over the walk).
 * After a group decision with spot-checks, the spot-checks open next; after the last one, the walk
 * goes on after the representative. Otherwise it is the next pending step (wrapping): in a sample,
 * the page stop that follows the page's last finding. -1 when nothing is pending.
 */
export function nextStep(steps: readonly ReviewStep[], decidedId: string): number {
  const at = steps.findIndex((s) => s.id === decidedId);
  const step = steps[at];
  const decision = step?.kind === 'finding' ? step.item.group?.decision : undefined;
  if (decision?.mode === 'spot-check') {
    const check = steps.findIndex(
      (s) => s.kind === 'finding' && decision.spotChecks.includes(s.id) && !s.item.verdict,
    );
    if (check !== -1) return check;
    const rep = steps.findIndex((s) => s.id === decision.representative);
    return nextPendingStep(steps, (rep === -1 ? at : rep) + 1);
  }
  return nextPendingStep(steps, at + 1);
}

/** How much of the sample was reviewed. */
export interface SampleCoverage {
  sampled: number;
  /** Pages the tester marked reviewed. */
  reviewed: number;
  /** Pages the tester moved on from without reviewing. */
  skipped: number;
  /** Pages not reached yet. */
  open: number;
  templates: number;
  /** Templates with at least one reviewed page. */
  templatesReviewed: number;
  /** Pages the sample was chosen from. */
  pagesFound: number;
  /** Pages found that belong to a template with a reviewed page ("covered by representative"). */
  pagesRepresented: number;
}

/** How much of a session's sample was reviewed, or undefined without a sample. Pure. */
export function sampleCoverage(session: Pick<ReviewSession, 'sample'>): SampleCoverage | undefined {
  const s = session.sample;
  if (!s) return undefined;
  const reviewed = s.pages.filter((p) => p.review?.status === 'reviewed');
  const skipped = s.pages.filter((p) => p.review?.status === 'skipped').length;
  const reviewedTemplates = new Set(reviewed.map((p) => p.template));
  return {
    sampled: s.pages.length,
    reviewed: reviewed.length,
    skipped,
    open: s.pages.length - reviewed.length - skipped,
    templates: s.templates.length,
    templatesReviewed: s.templates.filter((t) => reviewedTemplates.has(t.id)).length,
    pagesFound: s.pagesFound,
    pagesRepresented: s.templates
      .filter((t) => reviewedTemplates.has(t.id))
      .reduce((sum, t) => sum + t.pages, 0),
  };
}

const KIND_TEXT: Record<CommonPageKind, string> = {
  home: 'the home page',
  contact: 'the contact page',
  help: 'the help page',
  legal: 'a legal page',
  accessibility: 'the accessibility statement',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Why a page is in the sample, in words: "a common page (the home page) and a random pick". */
export function describeReasons(page: Pick<ReviewSamplePage, 'reasons' | 'kind'>): string {
  const words = page.reasons.map((r) =>
    r === 'common'
      ? `a common page${page.kind ? ` (${KIND_TEXT[page.kind]})` : ''}`
      : r === 'essential'
        ? 'a page of an essential flow'
        : r === 'template'
          ? 'the example of its template'
          : 'a random pick',
  );
  return words.length > 1
    ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
    : (words[0] ?? '');
}

/** The page's path and query when it is on the sample's site, else the whole URL. */
export function displayPage(url: string, site: string): string {
  try {
    const u = new URL(url);
    if (u.origin !== new URL(site).origin) return url;
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

/** A sampled page with what was decided on it. */
export interface SamplePageSummary {
  page: ReviewSamplePage;
  /** 1-based position in the sample. */
  n: number;
  /** Pages found that share its template. */
  templatePages: number;
  /** In-scope findings on the page (instances decided with their group included). */
  findings: number;
  /** Of those, the ones with a verdict (confirmed, rejected or skipped). */
  decided: number;
  /** Issues the tester logged on the page. */
  manual: number;
}

/** Every sampled page with its findings and decisions, in review order. Pure. */
export function samplePages(
  session: Pick<ReviewSession, 'sample' | 'findings' | 'verdicts' | 'manual' | 'scope'>,
): SamplePageSummary[] {
  const s = session.sample;
  if (!s) return [];
  const inScopePages = new Set(session.scope.pages);
  const count = (
    list: readonly Finding[],
    url: string,
    keep: (f: Finding) => boolean = () => true,
  ) => list.filter((f) => f.page.url === url && keep(f)).length;
  const templatePages = new Map(s.templates.map((t) => [t.id, t.pages]));
  return s.pages.map((page, i) => {
    const mine = inScopePages.has(page.url) ? session.findings : [];
    return {
      page,
      n: i + 1,
      templatePages: templatePages.get(page.template) ?? 0,
      findings: count(mine, page.url),
      decided: count(mine, page.url, (f) => !!session.verdicts[f.id]),
      manual: count(session.manual, page.url),
    };
  });
}

/** Sample rows shown in the overlay; the audit report lists them all. */
export const OVERLAY_SAMPLE_ROWS = 30;

/** The status word of a sampled page. */
export function samplePageStatusText(page: Pick<ReviewSamplePage, 'review'>): string {
  return page.review?.status === 'reviewed'
    ? 'Reviewed'
    : page.review?.status === 'skipped'
      ? 'Not reviewed (moved on)'
      : 'Not reviewed yet';
}

/**
 * What the overlay shows at a page stop: the page, why it is in the sample, its template, what was
 * decided on it, and the sample around it (up to `OVERLAY_SAMPLE_ROWS` rows, the current page
 * included). Pure.
 */
export function toOverlayPage(
  session: Pick<ReviewSession, 'sample' | 'findings' | 'verdicts' | 'manual' | 'scope'>,
  step: Extract<ReviewStep, { kind: 'page' }>,
  position: number,
  total: number,
  pending: number,
  extras: { stateNote?: string; notice?: string } = {},
): OverlayPageStop {
  const sample = session.sample;
  if (!sample) throw new Error('this review has no sample');
  const summaries = samplePages(session);
  const here = summaries.find((p) => p.page.url === step.page.url);
  const at = here ? here.n - 1 : 0;
  const start = Math.max(
    0,
    Math.min(at - Math.floor(OVERLAY_SAMPLE_ROWS / 2), summaries.length - OVERLAY_SAMPLE_ROWS),
  );
  const shown = summaries.slice(start, start + OVERLAY_SAMPLE_ROWS);
  const rows: OverlaySampleRow[] = shown.map((p) => ({
    page: displayPage(p.page.url, sample.site),
    template: p.page.template,
    status: samplePageStatusText(p.page),
    current: p.page.url === step.page.url,
  }));
  const templatePages = here?.templatePages ?? 0;
  const findings = here?.findings ?? 0;
  const decided = here?.decided ?? 0;
  const manual = here?.manual ?? 0;
  const found =
    step.page.scanned === false
      ? 'The scan being reviewed did not load this page, so it has no findings here.'
      : findings
        ? `You decided ${decided} of its ${plural(findings, 'finding')}.`
        : 'The scan found nothing on this page to judge.';
  return {
    url: step.page.url,
    page: displayPage(step.page.url, sample.site),
    position,
    total,
    pending,
    n: step.n,
    of: step.of,
    why: `In the sample as ${describeReasons(step.page)}.`,
    template: `Template ${step.page.template}: ${plural(templatePages, 'page')} found with this layout.`,
    found: manual ? `${found} You logged ${plural(manual, 'issue')} here.` : found,
    ...(step.page.review
      ? {
          review: {
            status: step.page.review.status,
            ...(step.page.review.note ? { note: step.page.review.note } : {}),
          },
        }
      : {}),
    ...(extras.stateNote ? { stateNote: extras.stateNote } : {}),
    ...(extras.notice ? { notice: extras.notice } : {}),
    sample: { rows, more: summaries.length - shown.length },
  };
}

/** The sample in the audit report: each page with what was decided on it, and the coverage. */
export const AuditSampleSchema = z.object({
  file: z.string().optional(),
  site: z.string(),
  seed: z.string(),
  perTemplate: z.number().int(),
  randomShare: z.number(),
  coverage: z.object({
    sampled: z.number().int(),
    reviewed: z.number().int(),
    skipped: z.number().int(),
    open: z.number().int(),
    templates: z.number().int(),
    templatesReviewed: z.number().int(),
    pagesFound: z.number().int(),
    pagesRepresented: z.number().int(),
  }),
  pages: z.array(
    ReviewSamplePageSchema.extend({
      findings: z.number().int(),
      decided: z.number().int(),
      manual: z.number().int(),
    }),
  ),
  templates: z.array(
    ReviewSampleTemplateSchema.extend({
      sampled: z.number().int(),
      reviewed: z.number().int(),
    }),
  ),
});
export type AuditSample = z.infer<typeof AuditSampleSchema>;

/** The sample section of the audit report, or undefined for a session without a sample. Pure. */
export function auditSample(
  session: Pick<ReviewSession, 'sample' | 'findings' | 'verdicts' | 'manual' | 'scope'>,
): AuditSample | undefined {
  const s = session.sample;
  const coverage = sampleCoverage(session);
  if (!s || !coverage) return undefined;
  return {
    ...(s.file ? { file: s.file } : {}),
    site: s.site,
    seed: s.seed,
    perTemplate: s.perTemplate,
    randomShare: s.randomShare,
    coverage,
    pages: samplePages(session).map((p) => ({
      ...p.page,
      findings: p.findings,
      decided: p.decided,
      manual: p.manual,
    })),
    templates: s.templates.map((t) => {
      const mine = s.pages.filter((p) => p.template === t.id);
      return {
        ...t,
        sampled: mine.length,
        reviewed: mine.filter((p) => p.review?.status === 'reviewed').length,
      };
    }),
  };
}
