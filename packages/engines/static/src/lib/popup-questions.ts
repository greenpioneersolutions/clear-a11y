import type { Finding } from '@clear-a11y/core';

const CONTRAST = 'static/color-contrast';
const ATTR_VALUE = 'static/aria-valid-attr-value';

/** axe's reasons for a contrast question when something is drawn over the text. */
const OVERLAP_REASONS = new Set(['bgOverlap', 'elmPartiallyObscuring']);
/** axe's reason for asking about `aria-controls` on an element that also has `aria-haspopup`. */
const CONTROLS_REASON = 'controlsWithinPopup';

const reasonOf = (f: Finding): unknown => f.evidence.data?.['axeReason'];

/**
 * What is drawn on top at one point of a text element: a popup the state opened, the element
 * itself (or an ancestor or descendant of it: nothing else is on top), something else, or
 * nothing readable (the point is outside the viewport).
 */
export type CoverHit = 'popup' | 'self' | 'other' | 'unknown';

/** How the open popups of a state lie over one text element, read in the page. */
export interface PopupCover {
  /** The element is inside an open popup: the popup's own text, which this state shows. */
  insidePopup: boolean;
  /** At the middle of each overlap between the element's box and an open popup's box. */
  under: CoverHit[];
  /** At the middle of each line box of the element's text. */
  lines: CoverHit[];
}

/**
 * Selectors of axe's contrast questions that a state's own popup may have caused: `needs-review`
 * `static/color-contrast` results whose reason is an overlap. Empty in the default state, where
 * the explorer has opened nothing. Targets in shadow roots or frames are left alone.
 */
export function popupOverlapSelectors(findings: readonly Finding[], state: string): string[] {
  if (state === 'default') return [];
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === CONTRAST &&
            f.tier === 'needs-review' &&
            OVERLAP_REASONS.has(String(reasonOf(f))) &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ];
}

/**
 * Pure: true when the only thing drawn over a page element is a popup the state opened. The
 * element is outside every open popup, overlaps at least one, the popup is on top wherever they
 * overlap (or the point can't be read), and nothing else is drawn over any line of its text.
 */
export function coveredByOwnPopup(cover: PopupCover | null | undefined): boolean {
  if (!cover || cover.insidePopup || !cover.under.length) return false;
  if (!cover.under.every((h) => h === 'popup' || h === 'unknown')) return false;
  return !cover.lines.includes('other');
}

/**
 * Drops axe's contrast question about page content that the state's own open popup covers
 * (#255). In a state the explorer opened on purpose, a listbox or menu laid over the page is
 * meant to hide what is under it; the text under it is measured in the default state, where it
 * is visible. Questions about the popup's own text, and overlaps by anything else, stay.
 */
export function settlePopupOverlaps(
  findings: readonly Finding[],
  covers: ReadonlyMap<string, PopupCover | null>,
): Finding[] {
  return findings.filter(
    (f) =>
      !(
        f.ruleId === CONTRAST &&
        f.tier === 'needs-review' &&
        OVERLAP_REASONS.has(String(reasonOf(f))) &&
        coveredByOwnPopup(covers.get(f.target.selector))
      ),
  );
}

/**
 * Runs in the page: how the open popups lie over each selector's element, or null when the
 * selector doesn't name exactly one element or nothing is open. An open popup is what an
 * expanded control (`aria-expanded="true"`) or the state's trigger names in `aria-controls`, when
 * it is visible and laid over the page (it or an ancestor is absolutely or fixed positioned), an
 * open `<dialog>` or an open popover. Self-contained (serialized into the
 * page); needs the page helpers.
 */
export function collectPopupCovers(read: {
  selectors: readonly string[];
  triggerSelector?: string | undefined;
}): Array<PopupCover | null> {
  const { selectors, triggerSelector } = read;
  const h = window.__clearA11y;
  if (!h) return selectors.map(() => null);
  const popups = new Set<Element>();
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && h.isVisible(el);
  };
  // Laid over the page: it, or an ancestor, is absolutely or fixed positioned. A tab panel or
  // an expanded accordion section takes its place in the flow and covers nothing.
  const laidOver = (el: Element) => {
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      const position = getComputedStyle(n).position;
      if (position === 'absolute' || position === 'fixed') return true;
    }
    return false;
  };
  const addControlled = (control: Element) => {
    const root = control.getRootNode() as Document | ShadowRoot;
    for (const id of (control.getAttribute('aria-controls') ?? '').trim().split(/\s+/)) {
      const el = id ? root.getElementById(id) : null;
      if (el && shown(el) && laidOver(el)) popups.add(el);
    }
  };
  document.querySelectorAll('[aria-expanded="true"][aria-controls]').forEach(addControlled);
  const trigger = triggerSelector ? h.query(triggerSelector) : null;
  if (trigger) addControlled(trigger);
  document.querySelectorAll('dialog[open], [popover]').forEach((el) => {
    let open = el.matches('dialog[open]');
    try {
      open ||= el.matches(':popover-open');
    } catch {
      // Browsers without popovers: none is open.
    }
    if (open && shown(el)) popups.add(el);
  });
  if (!popups.size) return selectors.map(() => null);
  const list = [...popups];

  const hitAt = (el: Element, x: number, y: number): 'popup' | 'self' | 'other' | 'unknown' => {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return 'unknown';
    const top = document.elementFromPoint(x, y);
    if (!top) return 'unknown';
    if (list.some((p) => p.contains(top))) return 'popup';
    return el.contains(top) || top.contains(el) ? 'self' : 'other';
  };

  return selectors.map((sel) => {
    const el = h.query(sel);
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const under: PopupCover['under'] = [];
    for (const p of list) {
      const r = p.getBoundingClientRect();
      const left = Math.max(box.left, r.left);
      const right = Math.min(box.right, r.right);
      const top = Math.max(box.top, r.top);
      const bottom = Math.min(box.bottom, r.bottom);
      if (right - left < 1 || bottom - top < 1) continue;
      under.push(hitAt(el, (left + right) / 2, (top + bottom) / 2));
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = Array.from(range.getClientRects())
      .filter((r) => r.width >= 1 && r.height >= 1)
      .slice(0, 20)
      .map((r) => hitAt(el, r.left + r.width / 2, r.top + r.height / 2));
    return { insidePopup: list.some((p) => p.contains(el)), under, lines };
  });
}

/** What `collectControls` reads for one element with `aria-haspopup` and `aria-controls`. */
export interface ControlsRead {
  /** The `aria-haspopup` value, lowercased and trimmed. */
  haspopup: string;
  /** Each id in `aria-controls`, and the role of the element it names when it exists. */
  controls: Array<{ id: string; exists: boolean; role?: string }>;
}

/** The popup role each `aria-haspopup` value promises (`true` means a menu). */
const POPUP_ROLE: Record<string, string> = {
  true: 'menu',
  menu: 'menu',
  listbox: 'listbox',
  tree: 'tree',
  grid: 'grid',
  dialog: 'dialog',
};

/**
 * Pure: true when `aria-controls` on an element with `aria-haspopup` is settled. axe asks because
 * a popup may only be added to the page when it opens, so the id may not exist yet. Settled when
 * every id names an element on the page and, for a known popup type, one of them has the role
 * `aria-haspopup` promises.
 */
export function controlsSettled(read: ControlsRead | null | undefined): boolean {
  if (!read || !read.controls.length) return false;
  if (!read.controls.every((c) => c.exists)) return false;
  const expected = POPUP_ROLE[read.haspopup];
  if (!expected) return false;
  return read.controls.some((c) => c.role === expected);
}

/** Selectors of axe's `aria-controls` questions on elements with `aria-haspopup`. */
export function controlsQuestionSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === ATTR_VALUE &&
            f.tier === 'needs-review' &&
            reasonOf(f) === CONTROLS_REASON &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ];
}

/** Drops the `aria-controls` questions that `controlsSettled` settles. */
export function settleControlsQuestions(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, ControlsRead | null>,
): Finding[] {
  return findings.filter(
    (f) =>
      !(
        f.ruleId === ATTR_VALUE &&
        f.tier === 'needs-review' &&
        reasonOf(f) === CONTROLS_REASON &&
        controlsSettled(reads.get(f.target.selector))
      ),
  );
}

/**
 * Runs in the page: `aria-haspopup` and what `aria-controls` names, for each selector's element,
 * or null when the selector doesn't name exactly one element. Ids are looked up in the element's
 * own document or shadow root, as ARIA resolves them. The role is the explicit role's first
 * token, or `dialog` for a `<dialog>`. Self-contained (serialized into the page); needs the page
 * helpers.
 */
export function collectControls(selectors: readonly string[]): Array<ControlsRead | null> {
  const h = window.__clearA11y;
  return selectors.map((sel) => {
    const el = h ? h.query(sel) : null;
    if (!el) return null;
    const root = el.getRootNode() as Document | ShadowRoot;
    const ids = (el.getAttribute('aria-controls') ?? '').trim().split(/\s+/).filter(Boolean);
    return {
      haspopup: (el.getAttribute('aria-haspopup') ?? el.ariaHasPopup ?? '').trim().toLowerCase(),
      controls: ids.map((id) => {
        const target = root.getElementById(id);
        if (!target) return { id, exists: false };
        const explicit = (target.getAttribute('role') ?? '').trim().toLowerCase().split(/\s+/)[0];
        const role = explicit || (target.tagName === 'DIALOG' ? 'dialog' : undefined);
        return role ? { id, exists: true, role } : { id, exists: true };
      }),
    };
  });
}
