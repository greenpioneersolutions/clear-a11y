import { randomUUID } from 'node:crypto';
import {
  gotoAndSettle,
  launchBrowser,
  selectorFor,
  silentLogger,
  type BrowserSession,
  type Logger,
  type Page,
} from '@clear-a11y/browser';
import {
  criteriaForLevel,
  getSuccessCriterion,
  resolveConfig,
  type ClearA11yConfigInput,
  type Finding,
} from '@clear-a11y/core';
import { readTitleSnapshot } from '@clear-a11y/crawler';
import { shortPath } from '@clear-a11y/runner';
import { installRouteGuard, sameDocument } from '@clear-a11y/engine-states';
import { z } from 'zod';
import { ANNOUNCEMENT_TIMEOUT_MS } from './evidence.js';
import {
  captureGalleryCrops,
  captureLoggedEvidence,
  readAroundElement,
  within,
} from './evidence-capture.js';
import { applyGalleryAnswer, GALLERY_QUESTION, galleryImages } from './gallery.js';
import { createManualFinding } from './manual.js';
import {
  headingOutline,
  isLabelQuestion,
  labelQuestionFields,
  MAX_LABEL_FIELDS,
  readFormLabels,
  type LabelList,
} from './outline.js';
import { captureElementSnapshot } from './snapshot-capture.js';
import { reviewOverlay } from './overlay/page.js';
import {
  BINDING_NAME,
  OVERLAY_GLOBAL,
  OVERLAY_TAG,
  type OverlayConfig,
  type OverlayGallery,
  type OverlayItem,
  type OverlayMessage,
  type OverlayPageStop,
} from './overlay/types.js';
import {
  carriedCount,
  carriedFromGroupCount,
  describeCarried,
  describeEarlier,
  reopenCarried,
  reopenCarriedGroup,
} from './carry.js';
import { decideItem, groupModesFor } from './groups.js';
import { buildQueue, galleriesOn, groupOf, type PageGroup } from './queue.js';
import {
  GroupModeSchema,
  VerdictValueSchema,
  type GroupMode,
  type QueueItem,
  type ReviewSession,
} from './schema.js';
import {
  buildSteps,
  isPendingStep,
  markSamplePage,
  nextStep,
  SAMPLE_PAGE_STATUSES,
  startStep,
  toOverlayPage,
  type ReviewSamplePage,
  type ReviewStep,
} from './sample.js';
import { addManualFinding, recordRun, setCursor, sessionStats } from './session.js';
import { createStateRestorer, viewportFor, type StateRestorer } from './states.js';
import { readingOrderView } from './reading-order.js';
import { liveReading, screenReaderView, type LiveReading } from './screen-reader.js';
import { isTitleQuestion, recordTitleRow, titleTable, type TitleTable } from './titles.js';

const TIER_LABEL = { violation: 'Violation', likely: 'Likely', 'needs-review': 'Needs review' };

/** Messages from the page are untrusted: parse them strictly. */
const MessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('verdict'),
    findingId: z.string().min(1).max(200),
    verdict: VerdictValueSchema,
    note: z.string().max(4000).optional(),
    mode: GroupModeSchema.optional(),
  }),
  z.object({
    type: z.literal('gallery'),
    findingId: z.string().min(1).max(200),
    marked: z.array(z.string().min(1).max(200)).max(100),
    note: z.string().max(4000).optional(),
  }),
  z.object({
    type: z.literal('page'),
    url: z.string().min(1).max(4000),
    status: z.enum(SAMPLE_PAGE_STATUSES),
    note: z.string().max(4000).optional(),
  }),
  z.object({ type: z.literal('reopen'), findingId: z.string().min(1).max(200) }),
  z.object({ type: z.literal('back') }),
  z.object({ type: z.literal('finish') }),
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('read') }),
  z.object({
    type: z.literal('manual'),
    sc: z.string().max(10),
    note: z.string().min(1).max(4000),
  }),
]);

/** Page-title rows shown in the overlay; the audit report lists them all. */
export const OVERLAY_TITLE_ROWS = 30;

/** Most elements copied around a logged issue (the sanitizer keeps at most 300). */
const SNAPSHOT_CAPTURE_LIMIT = 200;

type Event = OverlayMessage | { type: 'closed' };

/** Overlay configuration: binding names, the session token and the criteria offered for new issues. */
export function overlayConfig(token: string): OverlayConfig {
  return {
    binding: BINDING_NAME,
    global: OVERLAY_GLOBAL,
    tag: OVERLAY_TAG,
    token,
    criteria: criteriaForLevel('AA').map((c) => ({ sc: c.sc, title: c.title, level: c.level })),
  };
}

/** What the overlay says about a queued finding's group, if it has one. Pure. */
function overlayGroup(item: QueueItem, lastMode: GroupMode): OverlayItem['group'] {
  const g = item.group;
  if (!g) return undefined;
  const base = { instances: g.instances, pages: g.pages, role: g.role };
  if (g.role === 'representative') {
    const modes = groupModesFor(g.instances);
    // Re-deciding shows the mode chosen before; otherwise the tester's last choice.
    const wanted = g.decision?.representative === item.finding.id ? g.decision.mode : lastMode;
    return { ...base, modes, mode: modes.includes(wanted) ? wanted : 'all' };
  }
  if (g.role === 'spot-check' && g.decision) {
    const n = g.decision.spotChecks.indexOf(item.finding.id) + 1;
    return {
      ...base,
      groupVerdict: g.decision.verdict,
      ...(n > 0 ? { check: { n, of: g.decision.spotChecks.length } } : {}),
    };
  }
  return base;
}

export interface OverlayItemExtras {
  /** The group mode the tester chose last (default `all`). */
  mode?: GroupMode;
  /** What the last verdict did to other instances. */
  notice?: string;
  /** 2.4.2 questions: the site's page-title table (`titleTable`). */
  titles?: TitleTable;
  /** Label questions: the form's labels, read on the live page (`readFormLabels`). */
  labels?: LabelList;
  /** Images-of-text galleries (#210): the page's candidates with their crops (`overlayGallery`). */
  gallery?: OverlayGallery;
}

/** What the overlay shows for a queued finding. Pure. */
export function toOverlayItem(
  item: QueueItem,
  position: number,
  total: number,
  pending: number,
  stateNote?: string,
  extras: OverlayItemExtras = {},
): OverlayItem {
  const f = item.finding;
  const group = overlayGroup(item, extras.mode ?? 'all');
  const outline = headingOutline(f);
  const screenReader = screenReaderView(f);
  const order = readingOrderView(f);
  const carried = item.verdict ? describeCarried(item.verdict) : undefined;
  const reopen = reopenKind(item);
  const gallery = item.gallery && extras.gallery?.images.length ? extras.gallery : undefined;
  const criteria = f.wcag.length
    ? f.wcag
        .map((sc) => {
          const c = getSuccessCriterion(sc);
          return c ? `${sc} ${c.title} (${c.level})` : sc;
        })
        .join(', ')
    : 'Best practice';
  return {
    findingId: f.id,
    position,
    total,
    pending,
    tier: f.tier,
    tierLabel: TIER_LABEL[f.tier],
    criteria,
    rule: f.ruleId,
    message: gallery ? galleryMessage(gallery.images.length) : f.message,
    ...(gallery ? { question: gallery.question } : f.question ? { question: f.question } : {}),
    ...(f.fix ? { fix: f.fix } : {}),
    selector: f.target.selector,
    state: f.page.state,
    ...(item.verdict
      ? {
          verdict: {
            verdict: item.verdict.verdict,
            ...(item.verdict.note ? { note: item.verdict.note } : {}),
            ...(carried ? { carried } : {}),
          },
        }
      : {}),
    ...(reopen ? { reopen } : {}),
    ...(item.earlier ? { earlier: describeEarlier(item.earlier) } : {}),
    ...(f.evidence.focusPath?.length
      ? {
          focusPath: f.evidence.focusPath.map((s) => ({
            index: s.index,
            selector: s.selector,
            ...(s.name ? { name: s.name } : {}),
            ...(s.rect ? { rect: s.rect } : {}),
            ...(s.backward ? { backward: true } : {}),
          })),
        }
      : {}),
    ...(stateNote ? { stateNote } : {}),
    ...(group ? { group } : {}),
    ...(extras.notice ? { notice: extras.notice } : {}),
    ...(extras.titles?.rows.length && isTitleQuestion(f) ? { titles: extras.titles } : {}),
    ...(outline ? { outline } : {}),
    ...(extras.labels?.fields.length && isLabelQuestion(f) ? { labels: extras.labels } : {}),
    ...(screenReader ? { screenReader } : {}),
    ...(order ? { readingOrder: { boxes: order.boxes, text: order.text } } : {}),
    ...(gallery ? { gallery } : {}),
  };
}

/** What a gallery item says instead of one finding's message (#210 item 5). */
function galleryMessage(n: number): string {
  const who =
    'People who enlarge text, change its colours, fonts or spacing, or use a reader mode can do none of that to a picture.';
  return n === 1
    ? `The scan found an image on this page that may show words as a picture instead of real text. ${who}`
    : `The scan found ${n} images on this page that may show words as pictures instead of real text. ${who}`;
}

/**
 * The gallery of a queued item (#210 item 5): every image on the page view with what the engine
 * read, its answer so far, and its crop from the live page when there is one. Undefined for items
 * without a gallery. Pure.
 */
export function overlayGallery(
  session: ReviewSession,
  item: QueueItem,
  crops: ReadonlyMap<string, string> = new Map(),
): OverlayGallery | undefined {
  if (!item.gallery) return undefined;
  const images = galleryImages(item.gallery, session, shortPath).map((img) => {
    const crop = crops.get(img.selector);
    return { ...img, ...(crop ? { crop } : {}) };
  });
  return { question: GALLERY_QUESTION, images };
}

/**
 * What "Ask again" undoes for a queued item: `group` for the representative of a group decision
 * carried from an earlier review (#177), `verdict` for a verdict carried on its own (#178).
 * Undefined when nothing carried is on the item. Pure.
 */
export function reopenKind(item: QueueItem): 'group' | 'verdict' | undefined {
  const g = item.group;
  if (g?.role === 'representative' && g.decision?.carried) return 'group';
  return item.verdict?.carried ? 'verdict' : undefined;
}

/**
 * Undoes what was carried on a queued item ("Ask again" in the panel): a carried group decision
 * (`reopenCarriedGroup`) or the item's own carried verdict (`reopenCarried`). Returns the updated
 * session and a sentence for the tester. Pure.
 */
export function reopenItem(
  session: ReviewSession,
  item: QueueItem,
  now: Date,
): { session: ReviewSession; notice: string } {
  const kind = reopenKind(item);
  if (kind === 'group' && item.group) {
    const out = reopenCarriedGroup(session, item.group.key, now);
    return {
      session: out.session,
      notice: `The carried group answer was undone: this problem's ${item.group.instances} instances are asked again, starting with this one.`,
    };
  }
  if (kind === 'verdict') {
    const out = reopenCarried(session, [item.finding.id], now);
    return {
      session: out.session,
      notice: 'The carried verdict was undone: answer this item again.',
    };
  }
  return { session, notice: 'Nothing carried to undo on this item.' };
}

/** The page-title table for a 2.4.2 item, with the page and state on screen marked. Pure. */
export function overlayTitles(session: ReviewSession, f: Finding): TitleTable | undefined {
  if (!isTitleQuestion(f) || !session.titles?.length) return undefined;
  return titleTable(session.titles, {
    current: { url: f.page.url, state: f.page.state },
    limit: OVERLAY_TITLE_ROWS,
  });
}

/** The labels of the form a label question's field is in, read on the live page. */
async function overlayLabels(page: Page, f: Finding): Promise<LabelList | undefined> {
  if (!isLabelQuestion(f)) return undefined;
  return page
    .evaluate(readFormLabels, {
      selector: f.target.selector,
      flagged: labelQuestionFields(f),
      max: MAX_LABEL_FIELDS,
    })
    .catch(() => undefined);
}

/**
 * What the first item says when verdicts were carried from an earlier review (#178): how many, and
 * how to see or change them. Undefined when none were carried or the session was opened before.
 */
export function carriedNotice(session: ReviewSession): string | undefined {
  if (session.runs.length) return undefined;
  const g = carriedFromGroupCount(session);
  const n = carriedCount(session) - g;
  if (!n && !g) return undefined;
  const own = n
    ? `${n === 1 ? '1 verdict was' : `${n} verdicts were`} carried from an earlier review because nothing ${n === 1 ? 'it depends' : 'they depend'} on has changed, so ${n === 1 ? 'it is' : 'they are'} not asked again. Go back with Previous to see or change ${n === 1 ? 'it' : 'them'}.`
    : '';
  const fromGroups = g
    ? `${g === 1 ? '1 verdict was' : `${g} verdicts were`} filled in from group answers given in an earlier review for the same problem. Go back with Previous to the group's item to see the answer, change it, or ask the group again.`
    : '';
  return [own, fromGroups].filter(Boolean).join(' ');
}

/**
 * Adds the overlay to a page: the binding first, then the init script (so the overlay captures the
 * genuine binding before page scripts run). Returns a function that reads the next valid message.
 */
export async function installOverlay(
  page: Page,
  token: string,
  onMessage: (msg: OverlayMessage) => void,
): Promise<void> {
  await page.exposeBinding(BINDING_NAME, (_source, sentToken: unknown, raw: unknown) => {
    if (sentToken !== token) return; // not from our overlay
    const parsed = MessageSchema.safeParse(raw);
    if (parsed.success) onMessage(parsed.data as OverlayMessage);
  });
  await page.addInitScript(reviewOverlay, overlayConfig(token));
}

/** Shows an item in the overlay, installing the overlay first if the document has none. */
export async function showInOverlay(page: Page, item: OverlayItem, token: string): Promise<void> {
  await showWith(page, 'show', item, token);
}

/** Shows a page stop of a sample walk (#183 item 4), installing the overlay first if needed. */
export async function showPageInOverlay(
  page: Page,
  stop: OverlayPageStop,
  token: string,
): Promise<void> {
  await showWith(page, 'showPage', stop, token);
}

async function showWith(
  page: Page,
  method: 'show' | 'showPage',
  value: OverlayItem | OverlayPageStop,
  token: string,
): Promise<void> {
  type Api = Record<string, ((x: unknown) => void) | undefined>;
  const ok = await page
    .evaluate(
      ([g, m, v]) => {
        const api = (window as unknown as Record<string, Api | undefined>)[g as string];
        const fn = api?.[m as string];
        if (!fn) return false;
        fn(v);
        return true;
      },
      [OVERLAY_GLOBAL, method, value] as const,
    )
    .catch(() => false);
  if (ok) return;
  // Documents the init script missed (an error page): install by hand, then show.
  await page.evaluate(reviewOverlay, overlayConfig(token));
  await page.evaluate(
    ([g, m, v]) =>
      (window as unknown as Record<string, Api | undefined>)[g as string]?.[m as string]?.(v),
    [OVERLAY_GLOBAL, method, value] as const,
  );
}

async function overlayCall(page: Page, method: 'status' | 'manualDone', text: string) {
  await page
    .evaluate(
      ([g, m, t]) =>
        (window as unknown as Record<string, Record<string, (t: string) => void> | undefined>)[
          g as string
        ]?.[m as string]?.(t as string),
      [OVERLAY_GLOBAL, method, text] as const,
    )
    .catch(() => undefined);
}

/**
 * The virtual screen reader's walk on one page (#398). A walk can outlast its time limit; while it
 * runs, no other reading starts on the page, so two walks never move the same virtual cursor.
 */
export interface LiveReader {
  walking?: Promise<void>;
}

/**
 * Reads the element the tester asked about (the overlay's `readTarget()`) with the virtual screen
 * reader, within `ANNOUNCEMENT_TIMEOUT_MS`, and shows the result in the overlay. Read-only: nothing
 * on the page is focused or clicked. Returns what was shown.
 */
export async function readInOverlay(page: Page, reader: LiveReader = {}): Promise<LiveReading> {
  const reading = await readTarget(page, reader);
  await page
    .evaluate(
      ([g, r]) =>
        (window as unknown as Record<string, { showReading(r: unknown): void } | undefined>)[
          g as string
        ]?.showReading(r),
      [OVERLAY_GLOBAL, reading] as const,
    )
    .catch(() => undefined);
  return reading;
}

async function readTarget(page: Page, reader: LiveReader): Promise<LiveReading> {
  if (reader.walking) return liveReading('busy');
  const handle = await page
    .evaluateHandle(
      (g) =>
        (window as unknown as Record<string, { readTarget(): Element | null } | undefined>)[
          g
        ]?.readTarget() ?? null,
      OVERLAY_GLOBAL,
    )
    .catch(() => undefined);
  const el = handle?.asElement();
  if (!el) {
    await handle?.dispose().catch(() => undefined);
    return liveReading('none');
  }
  const { outcome, walk } = readAroundElement(el, ANNOUNCEMENT_TIMEOUT_MS);
  const walking = walk.finally(() => {
    if (reader.walking === walking) delete reader.walking;
    void handle?.dispose().catch(() => undefined);
  });
  reader.walking = walking;
  const done = await outcome;
  return liveReading(done.status, done.text, ANNOUNCEMENT_TIMEOUT_MS);
}

export interface ShowEvent {
  item: QueueItem;
  /** 1-based position in the queue. */
  position: number;
  total: number;
  page: Page;
}

/** A page stop on screen, in a review that walks a WCAG-EM sample (#183 item 4). */
export interface ShowPageEvent {
  stop: ReviewSamplePage;
  /** 1-based position in the review walk. */
  position: number;
  total: number;
  page: Page;
}

export interface LiveReviewOptions {
  session: ReviewSession;
  /** Persists the session. Called after every change, so a review can stop at any moment. */
  save(session: ReviewSession): Promise<void>;
  /** Default false: a real, visible browser window. True only for tests and CI. */
  headless?: boolean;
  /** Playwright storage state file (cookies, local storage) for logged-in sites. */
  storageState?: string;
  executablePath?: string;
  config?: ClearA11yConfigInput;
  /** Reuse a browser (not closed afterwards). */
  browser?: BrowserSession;
  /** Opens a finding's state. Defaults to replaying the states engine's discovery. */
  restoreState?: StateRestorer;
  log?: Logger;
  /** Called each time an item is on screen (progress output, tests). Not awaited. */
  onShow?(event: ShowEvent): void | Promise<void>;
  /** Called each time a sampled page's stop is on screen (sample walks only). Not awaited. */
  onShowPage?(event: ShowPageEvent): void | Promise<void>;
  /** Milliseconds clock (tests). */
  clock?: () => number;
  /**
   * Show the same problem repeated across pages once, with a group verdict (default true). `false`
   * queues every finding on its own.
   */
  groups?: boolean;
  /** Random numbers in [0, 1) for choosing spot-checks (tests). */
  random?: () => number;
  /**
   * Ask images that may show text as one gallery per page (#210 item 5). Default: as `groups`.
   */
  galleries?: boolean;
}

export interface LiveReviewResult {
  session: ReviewSession;
  /** `complete`: every item has a verdict. `finished`: the tester chose Finish. `closed`: the window was closed. */
  reason: 'complete' | 'finished' | 'closed' | 'empty';
}

/**
 * Runs a guided review in a real browser window: for each queued finding it loads the page (once
 * per page and state), restores the state, scrolls the element into view and shows the overlay.
 * The tester's verdicts and new issues are saved after every action. The route guard of the
 * states engine stays on: no form posts, no navigation away from the page under review.
 */
export async function runLiveReview(options: LiveReviewOptions): Promise<LiveReviewResult> {
  const clock = options.clock ?? Date.now;
  const log = options.log ?? silentLogger;
  const config = resolveConfig(options.config);
  let session = options.session;
  const groups = options.groups !== false;
  const galleries = galleriesOn(options);
  const queueOptions = { groups, galleries };
  let queue = buildQueue(session, queueOptions);
  let steps = buildSteps(session, queue);
  let index = startStep(session, steps);
  if (index === -1) return { session, reason: 'empty' };

  const restore = options.restoreState ?? createStateRestorer(config);
  const token = randomUUID();
  const started = new Date(clock());
  const browser =
    options.browser ??
    (await launchBrowser({
      headless: options.headless ?? false,
      ...(options.storageState ? { storageState: options.storageState } : {}),
      ...(options.executablePath ? { executablePath: options.executablePath } : {}),
    }));
  const first = stepGroup(steps[index] as ReviewStep, session);
  const opened = await browser.newPage(viewportFor(first.viewport));
  const page = opened.page;

  const inbox: Event[] = [];
  let waiting: ((e: Event) => void) | undefined;
  const push = (e: Event) => {
    if (waiting) {
      const w = waiting;
      waiting = undefined;
      w(e);
    } else inbox.push(e);
  };
  const next = () =>
    new Promise<Event>((resolve) => {
      const e = inbox.shift();
      if (e) resolve(e);
      else waiting = resolve;
    });
  page.on('close', () => push({ type: 'closed' }));
  browser.browser.on('disconnected', () => push({ type: 'closed' }));
  await installOverlay(page, token, (msg) => {
    if (msg.type !== 'ready') push(msg);
  });

  const persist = async () => {
    try {
      await options.save(session);
    } catch (err) {
      log.warn('could not save the review session', { message: (err as Error).message });
    }
  };

  let loaded: string | undefined;
  let stateNote: string | undefined;
  /** Time on screen for items left with Previous, added when they are decided. */
  const carried = new Map<string, number>();
  /** The group mode chosen last, offered again for the next group. */
  let lastMode: GroupMode = 'all';
  /** What the last verdict did to other instances, shown with the next item. */
  let notice: string | undefined = carriedNotice(session);
  /** The virtual screen reader's walk for a reading the tester asked for (#398). */
  const reader: LiveReader = {};
  /** Gallery crops taken on the live page, by gallery key, for the page view loaded now. */
  let crops = new Map<string, Map<string, string>>();
  const loop = async (): Promise<LiveReviewResult['reason']> => {
    for (;;) {
      const step = steps[index] as ReviewStep;
      const group = stepGroup(step, session);
      if (loaded !== group.key || !sameDocument(page.url(), group.url)) {
        const viewport = viewportFor(group.viewport);
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await installRouteGuard(page, group.url);
        stateNote = undefined;
        try {
          await gotoAndSettle(page, group.url, config.timeoutMs);
          const restored = await restore(page, { url: group.url, state: group.state, viewport });
          if (!restored.ok) stateNote = restored.note;
          else {
            // The title and main heading the reviewer sees, for the page-title table (#203).
            const read = await readTitleSnapshot(page).catch(() => undefined);
            if (read) {
              session = recordTitleRow(session, {
                url: group.url,
                state: group.state,
                viewport: group.viewport,
                title: read.title.replace(/\s+/g, ' ').trim(),
                ...(read.heading ? { heading: read.heading } : {}),
                source: 'review',
              });
            }
          }
        } catch (err) {
          if (page.isClosed()) return 'closed';
          stateNote = `The page did not load (${(err as Error).message}).`;
        }
        loaded = group.key;
        crops = new Map();
      }
      const pending = steps.filter(isPendingStep).length;
      if (step.kind === 'finding') {
        const f = step.item.finding;
        const titles = overlayTitles(session, f);
        const labels = await overlayLabels(page, f);
        const g = step.item.gallery;
        if (g && !crops.has(g.key)) {
          crops.set(
            g.key,
            config.output.screenshots
              ? await captureGalleryCrops(
                  page,
                  g.findings.map((x) => x.target.selector),
                  Math.min(config.timeoutMs, 10_000),
                ).catch(() => new Map<string, string>())
              : new Map<string, string>(),
          );
        }
        const gallery = g ? overlayGallery(session, step.item, crops.get(g.key)) : undefined;
        await showInOverlay(
          page,
          toOverlayItem(step.item, index + 1, steps.length, pending, stateNote, {
            mode: lastMode,
            ...(notice ? { notice } : {}),
            ...(titles ? { titles } : {}),
            ...(labels ? { labels } : {}),
            ...(gallery ? { gallery } : {}),
          }),
          token,
        );
      } else {
        await showPageInOverlay(
          page,
          toOverlayPage(session, step, index + 1, steps.length, pending, {
            ...(stateNote ? { stateNote } : {}),
            ...(notice ? { notice } : {}),
          }),
          token,
        );
      }
      notice = undefined;
      const shownAt = clock();
      session = setCursor(session, step.id);
      await persist();
      // Not awaited: progress output (or a test driving the page) must not hold up the messages.
      void Promise.resolve(
        step.kind === 'finding'
          ? options.onShow?.({ item: step.item, position: index + 1, total: steps.length, page })
          : options.onShowPage?.({
              stop: step.page,
              position: index + 1,
              total: steps.length,
              page,
            }),
      ).catch((err: unknown) => log.warn('onShow failed', { message: String(err) }));

      let moved = false;
      while (!moved) {
        const e = await next();
        if (e.type === 'closed') return 'closed';
        if (e.type === 'finish') return 'finished';
        if (e.type === 'back') {
          carried.set(step.id, (carried.get(step.id) ?? 0) + (clock() - shownAt));
          index = Math.max(0, index - 1);
          moved = true;
        } else if (e.type === 'reopen') {
          // Stale or forged: not the item on screen.
          if (step.kind !== 'finding' || e.findingId !== step.id) continue;
          const item = step.item;
          const undone = reopenItem(session, item, new Date(clock()));
          session = undone.session;
          notice = undone.notice;
          await persist();
          queue = buildQueue(session, queueOptions);
          steps = buildSteps(session, queue);
          // Stay on the item, or on its group's representative when the group is asked again.
          const key = item.group?.key;
          let at = steps.findIndex((s) => s.id === item.finding.id);
          if (at === -1 && key) {
            at = steps.findIndex(
              (s) =>
                s.kind === 'finding' &&
                s.item.group?.key === key &&
                s.item.group.role === 'representative',
            );
          }
          index = at === -1 ? Math.max(0, Math.min(index, steps.length - 1)) : at;
          moved = true;
        } else if (e.type === 'page') {
          // Stale or forged: not the page stop on screen.
          if (step.kind !== 'page' || e.url !== step.page.url) continue;
          session = markSamplePage(session, {
            url: step.page.url,
            status: e.status,
            ...(e.note ? { note: e.note } : {}),
            timeSpentMs: clock() - shownAt + (carried.get(step.id) ?? 0),
            now: new Date(clock()),
          });
          carried.delete(step.id);
          await persist();
          steps = buildSteps(session, queue);
          const after = nextStep(steps, step.id);
          if (after === -1) {
            session = setCursor(session, undefined);
            return 'complete';
          }
          index = after;
          moved = true;
        } else if (e.type === 'verdict') {
          // Stale or forged: not the item on screen.
          if (step.kind !== 'finding' || e.findingId !== step.id) continue;
          const item = step.item;
          const f = item.finding;
          // The mode only counts for a group's representative, and only if it was offered,
          // whatever the page sent.
          const g = item.group;
          const mode =
            g?.role === 'representative' && e.mode && groupModesFor(g.instances).includes(e.mode)
              ? e.mode
              : undefined;
          const decided = decideItem(
            session,
            {
              findingId: f.id,
              verdict: e.verdict,
              ...(e.note ? { note: e.note } : {}),
              ...(mode ? { mode } : {}),
              timeSpentMs: clock() - shownAt + (carried.get(f.id) ?? 0),
              now: new Date(clock()),
              ...(options.random ? { random: options.random } : {}),
            },
            queueOptions,
          );
          session = decided.session;
          notice = decided.notice;
          if (mode) lastMode = mode;
          carried.delete(f.id);
          await persist();
          queue = buildQueue(session, queueOptions);
          steps = buildSteps(session, queue);
          const after = nextStep(steps, f.id);
          if (after === -1) {
            session = setCursor(session, undefined);
            return 'complete';
          }
          index = after;
          moved = true;
        } else if (e.type === 'gallery') {
          // Stale or forged: not the gallery on screen.
          const g = step.kind === 'finding' ? step.item.gallery : undefined;
          if (!g || e.findingId !== step.id) continue;
          const answered = applyGalleryAnswer(session, g, {
            marked: e.marked,
            ...(e.note ? { note: e.note } : {}),
            timeSpentMs: clock() - shownAt + (carried.get(step.id) ?? 0),
            now: new Date(clock()),
          });
          session = answered.session;
          notice = answered.notice;
          carried.delete(step.id);
          await persist();
          queue = buildQueue(session, queueOptions);
          steps = buildSteps(session, queue);
          const after = nextStep(steps, step.id);
          if (after === -1) {
            session = setCursor(session, undefined);
            return 'complete';
          }
          index = after;
          moved = true;
        } else if (e.type === 'read') {
          // Awaited like a new issue: messages sent meanwhile wait, so the answer always belongs
          // to the item on screen.
          await readInOverlay(page, reader);
        } else if (e.type === 'manual') {
          // A logged issue reads the element too: let a reading still running finish first.
          if (reader.walking) await within(reader.walking, ANNOUNCEMENT_TIMEOUT_MS);
          const saved = await saveManual(page, session, group, e.sc, e.note, {
            screenshots: config.output.screenshots,
            timeoutMs: Math.min(config.timeoutMs, 10_000),
          });
          if (saved.finding) {
            session = addManualFinding(session, saved.finding, new Date(clock()));
            await persist();
          }
          await overlayCall(page, saved.finding ? 'manualDone' : 'status', saved.message);
        }
      }
    }
  };
  let reason: LiveReviewResult['reason'] = 'closed';
  try {
    reason = await loop();
  } finally {
    session = recordRun(session, started, new Date(clock()));
    await persist();
    const stats = sessionStats(session);
    log.info('review saved', {
      confirmed: stats.confirmed,
      rejected: stats.rejected,
      pending: stats.pending,
    });
    await opened.close().catch(() => undefined);
    if (!options.browser) await browser.close().catch(() => undefined);
  }
  return { session, reason };
}

/** The page, viewport and state a step opens: a page stop opens its page in the default state. */
function stepGroup(step: ReviewStep, session: ReviewSession): PageGroup {
  if (step.kind === 'finding') return groupOf(step.item.finding);
  const url = step.page.url;
  const viewport = session.findings.find((f) => f.page.url === url)?.page.viewport ?? 'desktop';
  return { key: `${url}|${viewport}|default`, url, viewport, state: 'default' };
}

async function saveManual(
  page: Page,
  session: ReviewSession,
  group: { url: string; state: string; viewport: string },
  sc: string,
  note: string,
  capture: { screenshots: boolean; timeoutMs: number },
): Promise<{ finding?: Finding; message: string }> {
  const handle = await page
    .evaluateHandle(
      (g) =>
        (window as unknown as Record<string, { picked(): Element | null } | undefined>)[
          g
        ]?.picked() ?? null,
      OVERLAY_GLOBAL,
    )
    .catch(() => undefined);
  const el = handle?.asElement();
  if (!el) return { message: 'Choose the element that has the issue first.' };
  try {
    const selector = await selectorFor(el as Parameters<typeof selectorFor>[0]);
    const info = await el.evaluate((node) => {
      const e = node as HTMLElement;
      return {
        role: e.getAttribute('role') ?? '',
        name: (e.getAttribute('aria-label') || e.innerText || e.getAttribute('alt') || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        html: e.outerHTML.replace(/\s+/g, ' ').slice(0, 200),
      };
    });
    // A copy of the element and its surroundings for fixture drafts (sanitized before saving).
    const snapshot = await el
      .evaluate(captureElementSnapshot, SNAPSHOT_CAPTURE_LIMIT)
      .catch(() => undefined);
    // Evidence for the people who fix it (#182): screenshots, keyboard path, accessibility tree.
    const evidence = await captureLoggedEvidence(
      page,
      el as Parameters<typeof selectorFor>[0],
      selector,
      capture,
    ).catch(() => undefined);
    const finding = createManualFinding({
      page: { url: group.url, state: group.state, viewport: group.viewport },
      selector,
      sc,
      note,
      tester: session.tester,
      ...(info.role ? { role: info.role } : {}),
      ...(info.name ? { name: info.name } : {}),
      html: info.html,
      ...(snapshot ? { snapshot } : {}),
      ...(evidence ? { evidence } : {}),
    });
    return { finding, message: `Saved a new issue against ${sc}. Back to the finding.` };
  } catch (err) {
    return { message: `Could not save the issue: ${(err as Error).message}` };
  } finally {
    await handle?.dispose().catch(() => undefined);
  }
}
