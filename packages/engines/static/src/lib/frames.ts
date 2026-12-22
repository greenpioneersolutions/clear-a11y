import { createFinding, type Finding, type PageRef } from '@clear-a11y/core';
import { detectFrameNameMismatch, frameNameMismatchRule } from '../rules/frame-name-mismatch.js';
import {
  frameNameKey,
  frameSameNameDifferentContentRule,
  groupFramesByName,
  isAdvertSlotName,
  type FrameInfo,
} from '../rules/frame-same-name-different-content.js';
import { ENGINE_NAME } from './map-axe.js';

/** axe-core's rule for frames that share a `title`. */
export const FRAME_TITLE_UNIQUE = 'static/frame-title-unique';

export interface FrameRead {
  frames: FrameInfo[];
  /** For each selector asked about, the index of the frame it names, or null. */
  targets: Array<number | null>;
}

/**
 * Runs inside the page (Playwright `page.evaluate`, or directly in an extension). Must be
 * self-contained. Requires `window.__clearA11y`. Lists the frames of the page, its open shadow
 * roots and the same-origin frames inside them (three levels deep at most, 200 frames), and
 * finds the frame each of `selectors` names (axe-core's notation: ` >>> ` steps into a frame or a
 * shadow root).
 */
export function collectFrames(selectors: readonly string[]): FrameRead {
  const h = window.__clearA11y!;
  const MAX = 200;
  const els: Element[] = [];
  const frames: FrameInfo[] = [];
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const hash = (s: string) => {
    let x = 0;
    for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0;
    return `${s.length}:${x >>> 0}`;
  };
  const localSelector = (el: Element, root: Document | ShadowRoot): string => {
    if (el.id && root.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1)
      return `#${CSS.escape(el.id)}`;
    const parts: string[] = [];
    for (let e: Element | null = el; e && e.parentNode; e = e.parentElement) {
      const tag = e.tagName.toLowerCase();
      const same = e.parentElement
        ? Array.from(e.parentElement.children).filter((c) => c.tagName === e!.tagName)
        : [e];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
      if (!e.parentElement) break;
    }
    return parts.join(' > ');
  };
  const nameOf = (el: Element, root: Document | ShadowRoot): string => {
    const ids = norm(el.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
    if (ids.length) {
      const text = norm(ids.map((id) => root.getElementById(id)?.textContent ?? '').join(' '));
      if (text) return text;
    }
    return norm(el.getAttribute('aria-label')) || norm(el.getAttribute('title'));
  };
  const walk = (root: Document | ShadowRoot, prefix: string, depth: number) => {
    if (depth > 3) return;
    const top = prefix === '';
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (frames.length >= MAX) return;
      if (el.shadowRoot && top) walk(el.shadowRoot, '', depth);
      else if (el.shadowRoot)
        walk(el.shadowRoot, `${prefix}${localSelector(el, root)} >>> `, depth);
      const tag = el.tagName.toLowerCase();
      if (tag !== 'iframe' && tag !== 'frame') continue;
      const view = el.ownerDocument.defaultView;
      const style = view?.getComputedStyle(el);
      const rendered =
        el.getClientRects().length > 0 &&
        style?.visibility !== 'hidden' &&
        !el.closest('[aria-hidden="true"]');
      let doc: Document | null = null;
      try {
        doc = (el as HTMLIFrameElement).contentDocument;
      } catch {
        doc = null;
      }
      let url = '';
      try {
        url = doc?.location?.href ?? '';
      } catch {
        url = '';
      }
      const readable = !!doc && doc.readyState !== 'loading' && url !== '' && url !== 'about:blank';
      const srcdoc = el.getAttribute('srcdoc');
      const selector = top ? h.deepSelector(el) : `${prefix}${localSelector(el, root)}`;
      els.push(el);
      frames.push({
        selector,
        name: nameOf(el, root),
        rendered,
        readable,
        url: readable ? url : '',
        title: readable ? norm(doc!.title) : '',
        text: readable ? norm(doc!.body?.innerText).slice(0, 2_000) : '',
        heading: readable
          ? norm(
              (
                doc!.querySelector('h1') ??
                doc!.querySelector('h2, h3, h4, h5, h6, [role="heading"]')
              )?.textContent,
            ).slice(0, 300)
          : '',
        src: srcdoc !== null ? `srcdoc:${hash(srcdoc)}` : ((el as HTMLIFrameElement).src ?? ''),
      });
      if (readable) walk(doc!, `${selector} >>> `, depth + 1);
    }
  };
  walk(document, '', 0);
  const targets = selectors.map((sel) => {
    let root: Document | ShadowRoot = document;
    let el: Element | null = null;
    const parts = sel.split(' >>> ');
    for (let i = 0; i < parts.length; i++) {
      try {
        el = root.querySelector(parts[i]!);
      } catch {
        return null;
      }
      if (!el) return null;
      if (i === parts.length - 1) break;
      let next: Document | ShadowRoot | null = el.shadowRoot;
      if (!next) {
        try {
          next = (el as HTMLIFrameElement).contentDocument;
        } catch {
          next = null;
        }
      }
      if (!next) return null;
      root = next;
    }
    const i = el ? els.indexOf(el) : -1;
    return i >= 0 ? i : null;
  });
  return { frames, targets };
}

/** Pure: the selectors of axe-core's `frame-title-unique` findings, to look up in the page. */
export function frameTitleUniqueSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings.filter((f) => f.ruleId === FRAME_TITLE_UNIQUE).map((f) => f.target.selector),
    ),
  ];
}

const AD_QUESTION =
  'These frames share a name that reads as an advertising slot but show different content. Do they serve the same purpose (both adverts), so the shared name is fine?';

/**
 * Pure: settles frames that share a name (WCAG 4.1.2, ACT rule 4b1c6c) from what the page loaded
 * in them, and returns the findings with axe-core's `frame-title-unique` results refined.
 *
 * - The frames show the same content (same address, or the same document title or text), or
 *   the name reads as an advertising slot and every frame's page says it is an advert (ACT 4b1c6c,
 *   Passed Example 8): the shared name is fine. axe's question on them is dropped.
 * - Some of them show different content: one `static/frame-same-name-different-content` finding
 *   (`likely`) on the first frame of the group, listing them all. axe's questions on those frames
 *   are folded into it (`evidence.data.alsoReportedBy`, as ADR 0005 does across engines). A name
 *   that reads as an advertising slot, over pages that don't all say they are adverts, is asked
 *   about instead (`needs-review`).
 * - Frames that couldn't be read (another origin, not loaded) keep axe's question.
 *
 * `targets` maps each axe finding's selector to the index of the frame it names.
 */
export function refineFrameFindings(
  findings: readonly Finding[],
  read: { frames: readonly FrameInfo[]; targets: ReadonlyMap<string, number | null> },
  page: PageRef,
): Finding[] {
  const groups = groupFramesByName(read.frames);
  const groupOf = new Map<number, (typeof groups)[number]>();
  for (const g of groups) for (const i of g.frames) groupOf.set(i, g);
  const folded = new Set<(typeof groups)[number]>();
  const out: Finding[] = [];
  for (const f of findings) {
    if (f.ruleId !== FRAME_TITLE_UNIQUE) {
      out.push(f);
      continue;
    }
    const index = read.targets.get(f.target.selector);
    const group = index === null || index === undefined ? undefined : groupOf.get(index);
    if (group?.verdict === 'equivalent') continue;
    if (group?.verdict === 'different') {
      folded.add(group);
      continue;
    }
    out.push(f);
  }
  for (const g of groups) {
    if (g.verdict !== 'different') continue;
    const frames = g.frames.map((i) => read.frames[i]!);
    const advert = isAdvertSlotName(g.name);
    out.push(
      createFinding({
        ruleId: frameSameNameDifferentContentRule.id,
        wcag: frameSameNameDifferentContentRule.wcag,
        tier: advert ? 'needs-review' : frameSameNameDifferentContentRule.tier,
        confidence: advert ? 0.5 : 0.8,
        engine: ENGINE_NAME,
        page,
        target: { selector: frames[0]!.selector, role: 'iframe', name: g.name },
        message: `${frames.length} frames are all named "${g.name}" but show different pages (${frames
          .slice(0, 3)
          .map((f) => (f.title ? `"${f.title}"` : f.url || f.src))
          .join(', ')}), so screen reader users can't tell from the name which frame holds what.`,
        fix: frameSameNameDifferentContentRule.fix,
        evidence: {
          data: {
            name: g.name,
            frames: frames.map((f) => ({
              selector: f.selector,
              url: f.url || f.src,
              title: f.title,
            })),
            ...(folded.has(g) ? { alsoReportedBy: [FRAME_TITLE_UNIQUE] } : {}),
          },
        },
        ...(advert ? { question: AD_QUESTION } : {}),
      }),
    );
  }
  return out;
}

/** Most static/frame-name-mismatch questions per page. */
const MAX_NAME_MISMATCHES = 5;

const quote = (s: string, max = 80) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
};

/**
 * Pure: one `static/frame-name-mismatch` question (`needs-review`, 4.1.2) for each rendered,
 * readable frame whose name shares no word with the page loaded in it (its title, first heading
 * or the start of its text), at most five per page. A frame that shares its name with another
 * rendered frame is left to `static/frame-same-name-different-content` and axe-core's
 * `frame-title-unique`, which ask about names shared across frames, so one name gets one
 * question.
 */
export function frameNameMismatchFindings(frames: readonly FrameInfo[], page: PageRef): Finding[] {
  const counts = new Map<string, number>();
  for (const f of frames) {
    const key = frameNameKey(f.name);
    if (f.rendered && key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const out: Finding[] = [];
  for (const f of frames) {
    if (out.length >= MAX_NAME_MISMATCHES) break;
    if ((counts.get(frameNameKey(f.name)) ?? 0) > 1) continue;
    const heading = f.heading ?? '';
    if (!detectFrameNameMismatch({ ...f, heading })) continue;
    const shows = [
      f.title ? `is titled ${quote(f.title)}` : '',
      heading ? `has the heading ${quote(heading)}` : '',
    ]
      .filter(Boolean)
      .join(' and ');
    out.push(
      createFinding({
        ruleId: frameNameMismatchRule.id,
        wcag: frameNameMismatchRule.wcag,
        tier: frameNameMismatchRule.tier,
        confidence: 0.5,
        engine: ENGINE_NAME,
        page,
        target: { selector: f.selector, role: 'iframe', name: f.name },
        message: `This frame is named ${quote(f.name)}, but the page in it ${shows}, and none of the name's words appear there. Screen reader users choose frames by name, so a name that points somewhere else sends them into the wrong frame or makes them skip the one they need.`,
        fix: frameNameMismatchRule.fix,
        evidence: {
          data: { name: f.name, url: f.url || f.src, title: f.title, heading },
        },
        question: `The frame's name should say what it holds. Does the name ${quote(f.name)} describe the page shown in this frame?`,
      }),
    );
  }
  return out;
}
