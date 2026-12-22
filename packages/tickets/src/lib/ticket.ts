import {
  instanceKey,
  instanceKeyOf,
  stableHash,
  TIER_RANK,
  type InstanceKeyBasis,
  type Finding,
  type TicketGrouping,
  type TicketRoute,
  type TicketsConfig,
  type Tier,
} from '@clear-a11y/core';
import { fixGuidance, shellQuote, type FixGuidance } from '@clear-a11y/knowledge';
import {
  clip,
  code,
  codeSpansOnly,
  link,
  markdownToBlocks,
  strong,
  text,
  type Block,
  type Inline,
  type TicketDoc,
} from './doc.js';
import type { TicketInput } from './input.js';
import {
  isLogged,
  isRejected,
  verdictOf,
  type TicketReview,
  type TicketVerdict,
} from './review.js';

/** The label (Jira label, Azure DevOps tag) every Clear A11Y ticket carries. */
export const TRACKING_LABEL = 'clear-a11y';
/** Prefix of the per-ticket label/tag that holds the tracking key. */
export const KEY_LABEL_PREFIX = 'clear-a11y-id-';

/** Most findings listed in one rule-per-page ticket; the rest are counted. */
export const MAX_FINDINGS_PER_TICKET = 25;
/** Most instances listed, one line each, in one instance ticket; the rest are counted. */
export const MAX_INSTANCES_PER_TICKET = 100;

/** A screenshot named by a finding, still to be read and checked (see attachments.ts). */
export interface AttachmentRef {
  /** As written in the report: a path relative to the report folder, or a data: URI. */
  source: string;
  findingId: string;
}

/** A ticket Clear A11Y wants to exist, before it is compared with the tracker. */
export interface PlannedTicket {
  /**
   * Stable key: the finding id, `g` + a hash of rule, page, state and viewport (`rule-page`), or
   * `i` + the instance key (`instance`).
   */
  key: string;
  title: string;
  /** Highest tier among its findings. */
  tier: Tier;
  ruleId: string;
  findings: Finding[];
  labels: string[];
  assignee?: string;
  /** Tracker project (GitHub owner/repo, Jira key, Azure DevOps project), when a route sets it. */
  project?: string;
  areaPath?: string;
  doc: TicketDoc;
  attachments: AttachmentRef[];
}

export interface BuildOptions {
  config: TicketsConfig;
  /** Shown in the retest command, e.g. `audit-1/report.json`. */
  reportPath?: string;
  /** Tiers to file. Default: `config.tiers`. */
  tiers?: readonly Tier[];
  group?: TicketGrouping;
  /** Whether screenshots will be uploaded (Jira, Azure DevOps) or only named (GitHub, CSV). */
  attachScreenshots: boolean;
  /**
   * Verdicts from a guided-review session: findings a reviewer rejected are not filed, confirmed
   * ones say so in the body, and a confirmed `needs-review` finding is filed even when
   * `needs-review` is not one of the tiers.
   */
  review?: TicketReview;
}

/** Options shared by the ticket body builders. */
export interface DocOptions {
  reportPath?: string;
  attachScreenshots: boolean;
  toolVersion?: string;
  repo?: boolean;
  /** Verdicts from a guided-review session. */
  review?: TicketReview;
  /** How many findings of this ticket a reviewer rejected, left out of it (grouped tickets). */
  rejectedLeftOut?: number;
}

/** Tracking key of the ticket a finding belongs to under a grouping. */
export function ticketKey(f: Finding, group: TicketGrouping): string {
  if (group === 'finding') return f.id;
  // The instance key leaves out page, state, viewport and tier, so the key stays the same as the
  // problem shows up on more pages, and re-exporting finds the same ticket.
  if (group === 'instance') return `i${instanceKey(f)}`;
  return `g${stableHash([f.ruleId, f.page.url, f.page.state, f.page.viewport].join('|'))}`;
}

/** Hidden marker in GitHub issue bodies; Jira and Azure DevOps use a label/tag instead. */
export const keyMarker = (key: string) => `<!-- clear-a11y:key=${key} -->`;
const MARKER_RE = /<!-- clear-a11y:key=([A-Za-z0-9_-]{1,64}) -->/;
export function parseKeyMarker(body: string | null | undefined): string | undefined {
  return body ? MARKER_RE.exec(body)?.[1] : undefined;
}
export const keyLabel = (key: string) => `${KEY_LABEL_PREFIX}${key}`;
export function parseKeyLabel(labels: readonly string[]): string | undefined {
  const found = labels.find((l) => l.startsWith(KEY_LABEL_PREFIX));
  return found?.slice(KEY_LABEL_PREFIX.length) || undefined;
}

const matchesPrefix = (value: string | undefined, prefixes: readonly string[]) =>
  !prefixes.length || (value !== undefined && prefixes.some((p) => value.startsWith(p)));

function routeMatches(route: TicketRoute, f: Finding): boolean {
  return (
    matchesPrefix(f.ruleId, route.rules) &&
    matchesPrefix(f.page.url, route.urls) &&
    (!route.files.length || matchesPrefix(f.source?.file, route.files))
  );
}

/** Labels, assignee, project and area path for a ticket from the config and its routes. */
export function routeFor(
  f: Finding,
  config: TicketsConfig,
): { labels: string[]; assignee?: string; project?: string; areaPath?: string } {
  const labels = new Set([TRACKING_LABEL, ...config.labels]);
  let assignee: string | undefined;
  let project: string | undefined;
  let areaPath: string | undefined;
  for (const route of config.routes) {
    if (!routeMatches(route, f)) continue;
    for (const l of route.labels) labels.add(l);
    assignee ??= route.assignee;
    project ??= route.project;
    areaPath ??= route.areaPath;
  }
  assignee ??= config.assignee;
  return {
    labels: [...labels].map(cleanLabel).filter(Boolean),
    ...(assignee ? { assignee } : {}),
    ...(project ? { project } : {}),
    ...(areaPath ? { areaPath } : {}),
  };
}

/** Jira labels and GitHub labels can't hold spaces or commas; Azure DevOps tags can't hold `;`. */
const cleanLabel = (l: string) =>
  l
    .trim()
    .replace(/[\s,;]+/g, '-')
    .slice(0, 50);

/** Where a finding is, for titles: the page path, or the source file for repo findings. */
export function placeOf(f: Finding): string {
  if (f.source) return f.source.file;
  if (f.page.url.startsWith('repo:')) return f.page.url.slice('repo:'.length);
  try {
    const u = new URL(f.page.url);
    return `${u.pathname}${u.search}` || '/';
  } catch {
    return f.page.url;
  }
}

function elementLabel(f: Finding): string {
  const name = f.target.name?.trim();
  return name ? `"${clip(name, 40)}"` : clip(f.target.selector, 50);
}

const highestTier = (findings: readonly Finding[]): Tier =>
  findings.reduce<Tier>(
    (best, f) => (TIER_RANK[f.tier] < TIER_RANK[best] ? f.tier : best),
    'needs-review',
  );

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Distinct values in first-seen order. */
const distinct = (values: readonly string[]) => [...new Set(values)];

export function ticketTitle(
  findings: readonly Finding[],
  guidance: FixGuidance,
  group?: TicketGrouping,
): string {
  const first = findings[0] as Finding;
  if (group === 'instance' && findings.length > 1) {
    const names = distinct(findings.map((f) => f.target.name?.trim() ?? ''));
    const subject =
      names.length === 1 && names[0]
        ? `"${clip(names[0], 40)}" in ${findings.length} places`
        : `${findings.length} instances of one element`;
    const pages = distinct(findings.map((f) => f.page.url));
    const where = pages.length === 1 ? placeOf(first) : `${pages.length} pages`;
    return clip(`${guidance.ruleTitle}: ${subject} on ${where}`, 200);
  }
  const where = `${placeOf(first)}${first.page.state !== 'default' && first.page.state !== 'source' ? ` (${first.page.state})` : ''}`;
  const subject = findings.length > 1 ? `${findings.length} elements` : elementLabel(first);
  return clip(`${guidance.ruleTitle}: ${subject} on ${where}`, 200);
}

/* ---------------------------------------------------------------- body */

function wcagInline(f: Finding, g: FixGuidance): Inline[] {
  if (g.wcag.length)
    return g.wcag.flatMap((c, i) => [
      ...(i ? [text(', ')] : []),
      link(`${c.sc} ${c.title} (Level ${c.level})`, c.understanding),
    ]);
  return [text(f.wcag.join(', ') || 'none listed')];
}

/** A repo lint finding: it has a file and line, but no page, state or viewport. */
const isSourceOnly = (f: Finding) => f.page.url.startsWith('repo:') && f.page.state === 'source';

function pageInline(f: Finding): Inline[] {
  return f.page.url.startsWith('repo:')
    ? [code(f.page.url.slice(5))]
    : [link(f.page.url, f.page.url)];
}

function sourceInline(f: Finding): Inline[] | undefined {
  const s = f.source;
  if (!s) return undefined;
  return [
    code(`${s.file}:${s.line}${s.column !== undefined ? `:${s.column}` : ''}`),
    ...(s.component ? [text(` (component `), code(s.component), text(')')] : []),
  ];
}

/** Rows that describe one finding's place: page, state, viewport, element, source. */
function findingRows(f: Finding, withPage: boolean): { label: string; value: Inline[] }[] {
  const src = sourceInline(f);
  return [
    ...(withPage && !isSourceOnly(f)
      ? [
          { label: 'Page', value: pageInline(f) },
          { label: 'State', value: [text(f.page.state)] },
          { label: 'Viewport', value: [text(f.page.viewport)] },
        ]
      : []),
    { label: 'Element', value: [code(clip(f.target.selector, 300))] },
    ...(f.target.role || f.target.name
      ? [
          {
            label: 'Role and name',
            value: [
              text(f.target.role ?? 'no role'),
              ...(f.target.name ? [text(', '), code(clip(f.target.name, 120))] : []),
            ],
          },
        ]
      : []),
    ...(src ? [{ label: 'Source', value: src }] : []),
  ];
}

/**
 * `evidence.data` keys that name a person: guided review stores the tester's name with each issue
 * they log (`human/manual`, #182). Never put in a ticket (docs/tickets.md, "Tickets name the
 * session and the day, not the tester").
 */
const PERSON_KEYS: ReadonlySet<string> = new Set(['tester']);

/**
 * An issue a tester logged in guided review (`human/manual`): its announcement is the virtual
 * screen reader's reading around the element, one stop per line ("Before: ...", "This element:
 * ...", "After: ..."), captured when the issue was logged (#182).
 */
const isLoggedReading = (f: Finding) => f.engine === 'human' && f.ruleId === 'human/manual';

/** Real screen readers engine-at's opt-in confirmation drives (ADR 0015), by `confirmedBy`. */
const REAL_READERS: Readonly<Record<string, string>> = { voiceover: 'VoiceOver', nvda: 'NVDA' };

/**
 * What a real screen reader said when it confirmed a virtual screen reader finding (ADR 0015,
 * #398): the reader's name and `evidence.data.confirmedSpeech`, its phrases one per line. Shown as
 * its own block, apart from the virtual screen reader's announcement, so it is left out of the
 * measurements. Undefined unless both are there and the reader is one we drive.
 */
function realReaderSpeech(f: Finding): { reader: string; text: string } | undefined {
  const data = f.evidence.data ?? {};
  const by = data['confirmedBy'];
  const said = data['confirmedSpeech'];
  if (typeof by !== 'string' || !Object.hasOwn(REAL_READERS, by)) return undefined;
  if (typeof said !== 'string' || !said.trim()) return undefined;
  return { reader: REAL_READERS[by]!, text: said };
}

function evidenceBlocks(f: Finding, attachScreenshots: boolean): Block[] {
  const e = f.evidence;
  const blocks: Block[] = [];
  if (e.screenshot) {
    const inline = e.screenshot.startsWith('data:');
    blocks.push({
      type: 'paragraph',
      content: attachScreenshots
        ? [strong('Screenshot:'), text(' attached to this ticket.')]
        : inline
          ? [
              strong('Screenshot:'),
              text(' embedded in the report (open the HTML report to see it).'),
            ]
          : [
              strong('Screenshot:'),
              text(' '),
              code(clip(e.screenshot, 200)),
              text(' in the report folder.'),
            ],
    });
  }
  if (e.focusPath?.length) {
    const stops = e.focusPath.slice(0, 30);
    blocks.push({ type: 'paragraph', content: [strong('Focus path (Tab order):')] });
    blocks.push({
      type: 'list',
      ordered: true,
      items: stops.map((s) => [
        code(clip(s.selector, 120)),
        ...(s.role || s.name
          ? [text(` ${s.role ?? ''}${s.name ? ` "${clip(s.name, 60)}"` : ''}`.replace(/^ +/, ' '))]
          : []),
        ...(s.backward ? [text(' ← moves backward against the visual order')] : []),
      ]),
    });
    if (e.focusPath.length > stops.length)
      blocks.push({
        type: 'paragraph',
        content: [text(`…and ${e.focusPath.length - stops.length} more stops (see the report).`)],
      });
  }
  if (e.announcement)
    blocks.push(
      {
        type: 'paragraph',
        content: isLoggedReading(f)
          ? [
              strong('Virtual screen reader:'),
              text(
                " what Clear A11Y's offline screen reader model said for the element and the items just before and after it, when the issue was logged. Not a specific screen reader.",
              ),
            ]
          : [strong('Announcement:')],
      },
      { type: 'code', lang: '', text: clip(e.announcement, 1500) },
    );
  const real = realReaderSpeech(f);
  if (real)
    blocks.push(
      {
        type: 'paragraph',
        content: [
          strong(`What ${real.reader} said:`),
          text(
            " the real screen reader said these words when it confirmed this finding, in the opt-in screen reader check. These are its words, not the virtual screen reader's.",
          ),
        ],
      },
      { type: 'code', lang: '', text: clip(real.text, 1500) },
    );
  if (e.html)
    blocks.push(
      { type: 'paragraph', content: [strong('HTML:')] },
      { type: 'code', lang: 'html', text: clip(e.html, 1500) },
    );
  if (e.axTree)
    blocks.push(
      { type: 'paragraph', content: [strong('Accessibility tree:')] },
      { type: 'code', lang: '', text: clip(e.axTree, 1500) },
    );
  // Embedded images (a logged issue's page screenshot, #182) are not measurements. The name of
  // the tester who logged an issue is left out: tickets name the review session, not a person.
  const data = Object.fromEntries(
    Object.entries(e.data ?? {}).filter(
      ([k, v]) =>
        !PERSON_KEYS.has(k) &&
        !(k === 'confirmedSpeech' && real) &&
        !(typeof v === 'string' && v.startsWith('data:image/')),
    ),
  );
  if (Object.keys(data).length)
    blocks.push(
      { type: 'paragraph', content: [strong('Measurements:')] },
      { type: 'code', lang: 'json', text: clip(JSON.stringify(data, null, 2), 1200) },
    );
  return blocks;
}

function fixBlocks(f: Finding, g: FixGuidance): Block[] {
  const blocks: Block[] = [{ type: 'heading', text: 'How to fix' }];
  // The finding's own fix may quote page text: plain text only.
  if (f.fix) blocks.push({ type: 'paragraph', content: codeSpansOnly(f.fix) });
  // howToFix comes from Clear A11Y's own rule docs (trusted Markdown), not from the page. When the
  // rule has no doc, fixGuidance falls back to the finding's fix, which is already shown.
  if (g.ruleKnown && g.howToFix !== f.fix) blocks.push(...markdownToBlocks(clip(g.howToFix, 3000)));
  const pattern = g.correctPattern.find((p) => p.kind === 'ok');
  const links: Inline[][] = [
    // A merged finding's guide can be another rule's page (ADR 0005): name the page's rule.
    ...(g.docUrl ? [[link(`Rule page: ${g.guideRuleId ?? g.ruleId}`, g.docUrl)]] : []),
    ...(pattern ? [[link(`Correct pattern: ${pattern.path}`, pattern.url)]] : []),
    ...g.wcag.map((c) => [link(`W3C Understanding ${c.sc} ${c.title}`, c.understanding)]),
  ];
  if (links.length) blocks.push({ type: 'list', ordered: false, items: links });
  return blocks;
}

function verifyBlocks(g: FixGuidance, reportPath: string | undefined, repo: boolean): Block[] {
  const report = reportPath ?? 'report.json';
  const retest = `clear-a11y retest ${shellQuote(report)}${repo ? ' --repo .' : ''}`;
  return [
    { type: 'heading', text: 'Verify the fix' },
    {
      type: 'paragraph',
      content: [
        text('Retest every finding of the report, including this one. Only '),
        code('resolved'),
        text(' and '),
        code('resolved-differently'),
        text(repo ? ' count as fixed. Run it from the root of the repo:' : ' count as fixed:'),
      ],
    },
    { type: 'code', lang: 'sh', text: retest },
    { type: 'paragraph', content: [text('Or re-scan only this rule:')] },
    { type: 'code', lang: 'sh', text: g.verify.cli },
  ];
}

function footer(key: string, findings: readonly Finding[], toolVersion: string | undefined): Block {
  return {
    type: 'paragraph',
    content: [
      text(`Filed by Clear A11Y${toolVersion ? ` ${toolVersion}` : ''}. Tracking key `),
      code(key),
      ...(findings.length === 1 ? [] : [text(` (${findings.length} findings)`)]),
      text('. Automated checks find barriers; they do not show that a page meets WCAG.'),
    ],
  };
}

const day = (iso: string) => iso.slice(0, 10);

/** "Confirmed by a reviewer", or "... for all 23 instances ..." when one group decision did it. */
function confirmedText(v: TicketVerdict): string {
  const g = v.group;
  if (!g || g.instances < 2) return 'Confirmed by a reviewer';
  const spot = g.spotChecks ? `, spot-checked on ${plural(g.spotChecks, 'other instance')}` : '';
  return `Confirmed by a reviewer for all ${g.instances} instances of this problem, in one decision${spot}`;
}

/** Where a verdict comes from: the session and the day. */
function sessionInline(review: TicketReview, v: TicketVerdict): Inline[] {
  return [text(' (guided review session '), code(review.session), text(`, ${day(v.decidedAt)}).`)];
}

/** The "Review" row of a confirmed finding or a logged issue. Rejected findings are never filed. */
function reviewRows(
  f: Finding,
  review: TicketReview | undefined,
): { label: string; value: Inline[] }[] {
  if (review && isLogged(review, f)) {
    const at = f.evidence.data?.['loggedAt'];
    const when = typeof at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(at) ? `, ${day(at)}` : '';
    return [
      {
        label: 'Review',
        value: [
          text('Logged by a tester in guided review (session '),
          code(review.session),
          text(`${when}): the automated scan did not report it.`),
        ],
      },
    ];
  }
  const v = verdictOf(review, f);
  if (!review || v?.verdict !== 'confirmed') return [];
  return [{ label: 'Review', value: [text(confirmedText(v)), ...sessionInline(review, v)] }];
}

/** The "Review" row of a grouped ticket: the group decision, else how many were confirmed. */
function groupReviewRows(
  findings: readonly Finding[],
  review: TicketReview | undefined,
  noun: string,
): { label: string; value: Inline[] }[] {
  if (!review) return [];
  const confirmed = findings
    .map((f) => verdictOf(review, f))
    .filter((v): v is TicketVerdict => v?.verdict === 'confirmed');
  const first = confirmed[0];
  if (!first) return [];
  const byGroup = confirmed.find((v) => v.group && v.group.instances > 1);
  if (byGroup)
    return [
      { label: 'Review', value: [text(confirmedText(byGroup)), ...sessionInline(review, byGroup)] },
    ];
  const latest = confirmed.reduce((a, b) => (b.decidedAt > a.decidedAt ? b : a), first);
  const count =
    confirmed.length === findings.length
      ? `all ${plural(findings.length, noun)}`
      : `${confirmed.length} of ${plural(findings.length, noun)}`;
  return [
    {
      label: 'Review',
      value: [text(`Confirmed by a reviewer: ${count}`), ...sessionInline(review, latest)],
    },
  ];
}

/** "2 more instances a reviewer marked not a problem are left out of this ticket." */
function leftOutBlocks(n: number | undefined, noun: string): Block[] {
  if (!n) return [];
  return [
    {
      type: 'paragraph',
      content: [
        text(
          `${n === 1 ? `1 more ${noun} was` : `${n} more ${noun}s were`} marked not a problem by a reviewer in guided review, so ${n === 1 ? 'it is' : 'they are'} left out of this ticket.`,
        ),
      ],
    },
  ];
}

/** The body of a one-finding ticket. */
export function findingDoc(
  f: Finding,
  g: FixGuidance,
  key: string,
  options: DocOptions,
): TicketDoc {
  return {
    blocks: [
      { type: 'paragraph', content: [text(f.message)] },
      {
        type: 'fields',
        rows: [
          { label: 'Rule', value: [code(f.ruleId), text(` ${g.ruleTitle}`)] },
          { label: 'WCAG', value: wcagInline(f, g) },
          {
            label: 'Tier',
            value: [text(`${f.tier} (confidence ${Math.round(f.confidence * 100)}%)`)],
          },
          { label: 'Engine', value: [text(f.engine)] },
          ...reviewRows(f, options.review),
          ...findingRows(f, true),
        ],
      },
      ...(f.question
        ? [
            {
              type: 'paragraph' as const,
              content: [strong('Question for a person:'), text(` ${f.question}`)],
            },
          ]
        : []),
      { type: 'heading', text: 'Evidence' },
      ...(evidenceBlocks(f, options.attachScreenshots).length
        ? evidenceBlocks(f, options.attachScreenshots)
        : [{ type: 'paragraph' as const, content: [text('See the report for this finding.')] }]),
      // A one-instance ticket (`--group instance`) whose other instances a reviewer rejected.
      ...leftOutBlocks(options.rejectedLeftOut, 'instance'),
      ...fixBlocks(f, g),
      ...verifyBlocks(g, options.reportPath, options.repo === true),
      footer(key, [f], options.toolVersion),
    ],
  };
}

/** The body of a rule-per-page ticket: shared rule and page facts, then one section per element. */
export function groupDoc(
  findings: readonly Finding[],
  g: FixGuidance,
  key: string,
  options: DocOptions,
): TicketDoc {
  const first = findings[0] as Finding;
  const shown = findings.slice(0, MAX_FINDINGS_PER_TICKET);
  const tier = highestTier(findings);
  return {
    blocks: [
      {
        type: 'paragraph',
        content: [
          text(`${findings.length} element(s) on this page have the same issue: ${g.ruleTitle}.`),
        ],
      },
      {
        type: 'fields',
        rows: [
          { label: 'Rule', value: [code(first.ruleId), text(` ${g.ruleTitle}`)] },
          { label: 'WCAG', value: wcagInline(first, g) },
          { label: 'Highest tier', value: [text(tier)] },
          { label: 'Engine', value: [text(first.engine)] },
          ...groupReviewRows(findings, options.review, 'element'),
          { label: 'Page', value: pageInline(first) },
          { label: 'State', value: [text(first.page.state)] },
          { label: 'Viewport', value: [text(first.page.viewport)] },
        ],
      },
      ...shown.flatMap((f, i): Block[] => [
        { type: 'heading', text: `Element ${i + 1} of ${findings.length}` },
        { type: 'paragraph', content: [text(f.message)] },
        {
          type: 'fields',
          rows: [
            {
              label: 'Tier',
              value: [text(`${f.tier} (confidence ${Math.round(f.confidence * 100)}%)`)],
            },
            ...findingRows(f, false),
            { label: 'Finding id', value: [code(f.id)] },
            ...reviewRows(f, options.review),
          ],
        },
        ...evidenceBlocks(f, options.attachScreenshots),
      ]),
      ...(findings.length > shown.length
        ? [
            {
              type: 'paragraph' as const,
              content: [
                text(`…and ${findings.length - shown.length} more element(s); see the report.`),
              ],
            },
          ]
        : []),
      ...leftOutBlocks(options.rejectedLeftOut, 'element'),
      ...fixBlocks(first, g),
      ...verifyBlocks(g, options.reportPath, options.repo === true),
      footer(key, findings, options.toolVersion),
    ],
  };
}

const BASIS_TEXT: Record<InstanceKeyBasis, string> = {
  source: 'same rule and same source location',
  html: 'same rule and same element structure (HTML with text and ids removed)',
  selector: 'same rule and same selector',
};

/** One line per instance: page, state, viewport, element, tier, finding id and a confirmation. */
function instanceLine(f: Finding, review: TicketReview | undefined): Inline[] {
  const src = sourceInline(f);
  return [
    ...(isSourceOnly(f)
      ? (src ?? pageInline(f))
      : [
          ...pageInline(f),
          text(`, state ${f.page.state}, viewport ${f.page.viewport}`),
          ...(src ? [text(', source '), ...src] : []),
        ]),
    text(': '),
    code(clip(f.target.selector, 160)),
    text(` (${f.tier}, finding `),
    code(f.id),
    text(verdictOf(review, f)?.verdict === 'confirmed' ? ', confirmed by a reviewer)' : ')'),
  ];
}

/**
 * The body of an instance ticket: one problem (same rule, same component) repeated across pages,
 * states and viewports. The first instance is shown in full with its evidence; every instance is
 * then listed on one line, so the ticket says where to check the fix.
 */
export function instanceDoc(
  findings: readonly Finding[],
  g: FixGuidance,
  key: string,
  options: DocOptions,
): TicketDoc {
  const first = findings[0] as Finding;
  const pages = distinct(findings.map((f) => f.page.url));
  const listed = findings.slice(0, MAX_INSTANCES_PER_TICKET);
  const { basis } = instanceKeyOf(first);
  const src = sourceInline(first);
  return {
    blocks: [
      {
        type: 'paragraph',
        content: [
          text(
            `This problem appears ${plural(findings.length, 'time')} on ${plural(pages.length, 'page')}: ${g.ruleTitle}. Every instance is the same rule on the same element, so one fix in the shared component or template usually fixes all of them. Retest to check every instance.`,
          ),
        ],
      },
      {
        type: 'fields',
        rows: [
          { label: 'Rule', value: [code(first.ruleId), text(` ${g.ruleTitle}`)] },
          { label: 'WCAG', value: wcagInline(first, g) },
          { label: 'Highest tier', value: [text(highestTier(findings))] },
          { label: 'Engine', value: [text(first.engine)] },
          {
            label: 'Instances',
            value: [
              text(
                `${plural(findings.length, 'instance')} on ${plural(pages.length, 'page')}, grouped by ${BASIS_TEXT[basis]}`,
              ),
            ],
          },
          ...(basis === 'source' && src ? [{ label: 'Source', value: src }] : []),
          ...groupReviewRows(findings, options.review, 'instance'),
        ],
      },
      { type: 'heading', text: 'First instance' },
      { type: 'paragraph', content: [text(first.message)] },
      {
        type: 'fields',
        rows: [
          {
            label: 'Tier',
            value: [text(`${first.tier} (confidence ${Math.round(first.confidence * 100)}%)`)],
          },
          ...findingRows(first, true),
          { label: 'Finding id', value: [code(first.id)] },
        ],
      },
      ...evidenceBlocks(first, options.attachScreenshots),
      { type: 'heading', text: `Every instance (${findings.length})` },
      {
        type: 'list',
        ordered: true,
        items: listed.map((f) => instanceLine(f, options.review)),
      },
      ...(findings.length > listed.length
        ? [
            {
              type: 'paragraph' as const,
              content: [
                text(`…and ${findings.length - listed.length} more instance(s); see the report.`),
              ],
            },
          ]
        : []),
      ...leftOutBlocks(options.rejectedLeftOut, 'instance'),
      ...fixBlocks(first, g),
      ...verifyBlocks(g, options.reportPath, options.repo === true),
      footer(key, findings, options.toolVersion),
    ],
  };
}

/** The ticket body for a group of findings under a grouping. */
function docFor(
  findings: readonly Finding[],
  group: TicketGrouping,
  g: FixGuidance,
  key: string,
  options: DocOptions,
): TicketDoc {
  const first = findings[0] as Finding;
  if (findings.length === 1 && group !== 'rule-page') return findingDoc(first, g, key, options);
  if (group === 'instance') return instanceDoc(findings, g, key, options);
  return groupDoc(findings, g, key, options);
}

/**
 * Findings of the input that get a ticket: the chosen tiers. With a review session, findings a
 * reviewer rejected are left out, and a `needs-review` finding a reviewer confirmed is in (its
 * question was answered: it is a barrier). Sorted by tier, page and rule.
 */
export function selectFindings(
  findings: readonly Finding[],
  tiers: readonly Tier[],
  review?: TicketReview,
): Finding[] {
  return findings
    .filter(
      (f) =>
        !isRejected(review, f) &&
        (tiers.includes(f.tier) ||
          (f.tier === 'needs-review' && verdictOf(review, f)?.verdict === 'confirmed')),
    )
    .sort(
      (a, b) =>
        TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
        a.page.url.localeCompare(b.page.url) ||
        a.ruleId.localeCompare(b.ruleId) ||
        a.target.selector.localeCompare(b.target.selector) ||
        a.id.localeCompare(b.id),
    );
}

/** Builds the tickets Clear A11Y wants for an input: filter, group, route, title and body. */
export function buildTickets(input: TicketInput, options: BuildOptions): PlannedTicket[] {
  const group = options.group ?? options.config.group;
  const tiers = options.tiers ?? options.config.tiers;
  const groups = new Map<string, Finding[]>();
  for (const f of selectFindings(input.findings, tiers, options.review)) {
    const key = ticketKey(f, group);
    const list = groups.get(key);
    if (list) list.push(f);
    else groups.set(key, [f]);
  }
  // Findings a reviewer rejected that would otherwise share a grouped ticket: counted in its body.
  const leftOut = new Map<string, number>();
  if (group !== 'finding')
    for (const f of input.findings)
      if (tiers.includes(f.tier) && isRejected(options.review, f)) {
        const key = ticketKey(f, group);
        leftOut.set(key, (leftOut.get(key) ?? 0) + 1);
      }
  // Tickets are shared: never put this machine's repo path in them. Commands run from the repo root.
  const context = { scanKind: input.scanKind, ...(input.repoRoot ? { repoRoot: '.' } : {}) };
  const docOptions: DocOptions = {
    ...(options.reportPath ? { reportPath: options.reportPath } : {}),
    attachScreenshots: options.attachScreenshots,
    ...(input.toolVersion ? { toolVersion: input.toolVersion } : {}),
    repo: input.scanKind === 'repo',
    ...(options.review ? { review: options.review } : {}),
  };
  return [...groups].map(([key, findings]) => {
    const first = findings[0] as Finding;
    const g = fixGuidance(first, context);
    const route = routeFor(first, options.config);
    const rejected = leftOut.get(key) ?? 0;
    return {
      key,
      title: ticketTitle(findings, g, group),
      tier: highestTier(findings),
      ruleId: first.ruleId,
      findings,
      ...route,
      doc: docFor(
        findings,
        group,
        g,
        key,
        rejected ? { ...docOptions, rejectedLeftOut: rejected } : docOptions,
      ),
      // An instance ticket shows one instance's evidence: the others are the same problem.
      attachments: findings
        .slice(0, group === 'instance' ? 1 : MAX_FINDINGS_PER_TICKET)
        .filter((f) => f.evidence.screenshot)
        .map((f) => ({ source: f.evidence.screenshot as string, findingId: f.id })),
    };
  });
}
