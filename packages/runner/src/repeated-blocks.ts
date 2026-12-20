import type { Engine, Page } from '@clear-a11y/browser';
import type { Finding, PassRecord, ResolvedFinding } from '@clear-a11y/core';
import { ENGINE_NAME as KEYBOARD_ENGINE } from '@clear-a11y/engine-keyboard';
import { pageKey, RUNNER_ENGINE, shortPath } from './page-titles.js';

/**
 * Blocks repeated across the pages of one scan (2.4.1, #206 item 3). Bypass Blocks applies to
 * blocks of content "repeated on multiple Web pages" (Understanding 2.4.1), and one page view
 * can't tell whether its block of links repeats, so engine-keyboard's `skip-link-missing` stays a
 * question. The runner sees every page: it reads the names of each page's links and controls once,
 * and after the last page compares each question's block with the other pages of the same site.
 *
 * - The block is on at least one other scanned page: it repeats and nothing gets past it, so the
 *   question becomes `likely`.
 * - The block is on none of at least `MIN_PAGES_TO_SETTLE` other pages that share a site template
 *   (each has `MIN_BLOCK_NAMES` or more names in common with another of them): it is the page's own
 *   content (a landing page's list of offers), not a repeated block, so the question is dropped and
 *   listed as resolved, with the pages compared. Pages of one origin that share nothing (demos or
 *   test pages served from one dev server) are not a site, so they never settle a question.
 * - Otherwise (a single-page scan, one other page, or a block too small to compare by name) the
 *   question stays as it is.
 *
 * The finding keeps engine-keyboard as its engine: the runner changes its tier, it doesn't make it.
 * Resolved records name the runner (`RUNNER_ENGINE`).
 */

/** The rule this pass raises or settles. */
export const SKIP_LINK_MISSING = 'keyboard/skip-link-missing';

/** Share of the block's names another page must have for the block to count as repeated there. */
export const REPEAT_SHARE = 0.8;
/** Distinct non-empty names a block needs before it is compared: fewer can match by chance. */
export const MIN_BLOCK_NAMES = 3;
/** Other pages of the site, sharing a template and without the block, needed to drop the question. */
export const MIN_PAGES_TO_SETTLE = 2;
/** Confidence of a raised finding. */
export const REPEATED_CONFIDENCE = 0.8;
/** Controls read per page. */
export const MAX_CONTROLS = 600;
/** Characters of a control's name kept, matching the keyboard walker's stop names. */
const NAME_CHARS = 120;
/** Pages named in a message; the rest are counted. */
const LISTED_PAGES = 5;
/** Pages kept in evidence. */
const EVIDENCE_PAGES = 50;

/** The names of one page's links and controls, read once (default state, first viewport). */
export interface PageControlNames {
  url: string;
  /** Normalized names (`normalizeName`), in document order, without repeats. */
  names: string[];
}

/** Names compared without case, width variants or extra spaces, cut like the walker's. Pure. */
export function normalizeName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, NAME_CHARS).toLowerCase();
}

/**
 * Runs in the page: the accessible names (roughly, the way the keyboard walker names its stops) of
 * the page's links, buttons, selects and summaries, in document order, at most `max`. Hidden menus
 * count: a menu that is collapsed on this page is still the same block.
 */
function readControlNames(max: number): string[] {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (e: Element): string => {
    const label = clean(e.getAttribute('aria-label'));
    if (label) return label;
    const by = e.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(
        by
          .split(/\s+/)
          .slice(0, 10)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    const text = clean((e as HTMLElement).innerText || e.textContent);
    if (text) return text;
    return clean(e.getAttribute('title') ?? e.querySelector('img[alt]')?.getAttribute('alt'));
  };
  const out: string[] = [];
  const controls = document.querySelectorAll(
    'a[href], button, select, summary, [role=link], [role=button], [role=menuitem], [role=tab]',
  );
  for (const el of controls) {
    if (out.length >= max) break;
    out.push(nameOf(el).slice(0, 200));
  }
  return out;
}

/** Reads a page's control names for the repeated-block pass. */
export async function readControlNamesView(page: Page): Promise<PageControlNames> {
  const raw = await page.evaluate(readControlNames, MAX_CONTROLS);
  return { url: page.url(), names: distinctNames(raw) };
}

/** Normalized, non-empty names without repeats, in the order given. Pure. */
export function distinctNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const n of names) {
    const key = normalizeName(n);
    if (key) seen.add(key);
  }
  return [...seen];
}

/** True when the scan runs engine-keyboard, whose questions this pass settles. */
export function repeatedBlockCheckEnabled(engines: readonly Pick<Engine, 'name'>[]): boolean {
  return engines.some((e) => e.name === KEYBOARD_ENGINE);
}

/**
 * The names of the block a `skip-link-missing` finding is about: its focus path starts at the
 * block's first stop and holds `evidence.data.leadingNavStops` stops of it (and one after). Pure.
 */
export function blockNames(finding: Pick<Finding, 'evidence'>): string[] {
  const path = finding.evidence.focusPath ?? [];
  const count = finding.evidence.data?.['leadingNavStops'];
  const stops = typeof count === 'number' && count > 0 ? path.slice(0, count) : path;
  return distinctNames(stops.map((s) => s.name ?? ''));
}

/** Share of `block` found in `names`. Pure. */
export function blockShare(block: readonly string[], names: ReadonlySet<string>): number {
  if (!block.length) return 0;
  return block.filter((n) => names.has(n)).length / block.length;
}

const originOf = (url: string): string | undefined => {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
};

/** Where a block was found among the other pages of its site. */
export interface BlockRepetition {
  /** Other pages (by `pageKey`) of the same origin that have the block, in scan order. */
  repeatedOn: string[];
  /** Other pages of the same origin that were compared. */
  compared: string[];
  /**
   * The compared pages that share a site template: each has at least `MIN_BLOCK_NAMES` names in
   * common with another compared page. Only these can settle a question.
   */
  sitePages: string[];
}

/**
 * The pages that share a template with another page of the list: at least `MIN_BLOCK_NAMES` names
 * in common (a site menu, a footer). Pages that share nothing with the rest, such as unrelated demos
 * served from one origin, are left out. Pure.
 */
export function templatePages(views: readonly PageControlNames[]): string[] {
  const sets = views.map((v) => new Set(v.names));
  const shared = (a: ReadonlySet<string>, b: ReadonlySet<string>) => {
    let n = 0;
    for (const name of a) if (b.has(name) && ++n >= MIN_BLOCK_NAMES) return true;
    return false;
  };
  return views
    .filter((_, i) => sets.some((other, j) => j !== i && shared(sets[i] as Set<string>, other)))
    .map((v) => v.url);
}

/**
 * Compares a `skip-link-missing` block with the other pages of the scan: same origin, a different
 * page (`pageKey`: query string and fragment don't make another page). A page has the block when
 * it has at least `REPEAT_SHARE` of the block's names among its controls. Undefined when the block
 * has fewer than `MIN_BLOCK_NAMES` distinct names (icon links, "Read more" repeated). Pure.
 */
export function blockRepetition(
  finding: Pick<Finding, 'evidence' | 'page'>,
  views: readonly PageControlNames[],
): BlockRepetition | undefined {
  const block = blockNames(finding);
  if (block.length < MIN_BLOCK_NAMES) return undefined;
  const origin = originOf(finding.page.url);
  const own = pageKey(finding.page.url);
  const others = new Map<string, PageControlNames>();
  for (const v of views) {
    const key = pageKey(v.url);
    if (key === own || originOf(v.url) !== origin || others.has(key)) continue;
    others.set(key, v);
  }
  const repeatedOn: string[] = [];
  for (const v of others.values())
    if (blockShare(block, new Set(v.names)) >= REPEAT_SHARE) repeatedOn.push(v.url);
  const compared = [...others.values()];
  return { repeatedOn, compared: compared.map((v) => v.url), sitePages: templatePages(compared) };
}

const listPages = (urls: readonly string[]) => {
  const shown = urls.slice(0, LISTED_PAGES).map(shortPath).join(', ');
  const more = urls.length - LISTED_PAGES;
  return more > 0 ? `${shown} and ${more} more` : shown;
};

/** A `skip-link-missing` question raised to `likely`: the block repeats on `repeatedOn`. Pure. */
export function raiseRepeated(finding: Finding, rep: BlockRepetition): Finding {
  const { question: _question, ...rest } = finding;
  const n = rep.repeatedOn.length;
  return {
    ...rest,
    tier: 'likely',
    confidence: Math.max(finding.confidence, REPEATED_CONFIDENCE),
    message: `${finding.message} The same block of links is on ${n} other scanned page${n === 1 ? '' : 's'} (${listPages(rep.repeatedOn)}), so it repeats across the site and people meet it again on every one.`,
    evidence: {
      ...finding.evidence,
      data: {
        ...finding.evidence.data,
        repeatedOn: rep.repeatedOn.slice(0, EVIDENCE_PAGES),
        pagesCompared: rep.compared.length,
      },
    },
  };
}

/** The record that settles a block found on no other page of the site. Pure. */
export function notRepeatedRecord(finding: Finding, rep: BlockRepetition): PassRecord {
  return {
    ruleId: SKIP_LINK_MISSING,
    wcag: ['2.4.1'],
    engine: RUNNER_ENGINE,
    page: finding.page,
    selector: finding.target.selector,
    evidence: {
      data: {
        mechanism: 'not-repeated',
        pagesCompared: rep.sitePages.length,
        compared: rep.sitePages.slice(0, EVIDENCE_PAGES),
      },
    },
  };
}

/**
 * The repeated-block pass after every page of a scan: each `needs-review` `skip-link-missing`
 * finding whose block is on another page of the site becomes `likely`; one whose block is on none
 * of at least `MIN_PAGES_TO_SETTLE` other pages that share a site template (`templatePages`) is
 * dropped and returned as resolved.
 * Every other finding passes through unchanged, in order. Pure.
 */
export function repeatedBlockPass(
  findings: readonly Finding[],
  views: readonly PageControlNames[],
): { findings: Finding[]; resolved: ResolvedFinding[] } {
  const kept: Finding[] = [];
  const resolved: ResolvedFinding[] = [];
  for (const f of findings) {
    const rep =
      f.ruleId === SKIP_LINK_MISSING && f.tier === 'needs-review' && views.length > 1
        ? blockRepetition(f, views)
        : undefined;
    if (!rep) kept.push(f);
    else if (rep.repeatedOn.length) kept.push(raiseRepeated(f, rep));
    else if (rep.sitePages.length >= MIN_PAGES_TO_SETTLE)
      resolved.push({ finding: f, resolvedBy: notRepeatedRecord(f, rep) });
    else kept.push(f);
  }
  return { findings: kept, resolved };
}
