import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  contentOutOfContainerRule,
  findOutOfContainer,
  type MovedText,
  type VisualBox,
} from '../rules/content-out-of-container.js';
import {
  findMixedDirectionBreaks,
  mixedDirectionTextRule,
  type BidiParagraph,
  type DirectionBreak,
} from '../rules/mixed-direction-text.js';
import { atFinding, quote } from './findings.js';

/** Max findings per rule per page: the pattern usually repeats, and one example is enough to act on. */
const MAX_FINDINGS = 10;
const MAX_TEXT_NODES = 20_000;
const MAX_ELEMENTS = 20_000;
const MAX_BOXES = 400;
const MAX_MOVED = 300;
const MAX_BIDI_BLOCKS = 200;

type RawBox = VisualBox & { label: string };
type RawMoved = MovedText & { html: string };

/**
 * Meaningful sequence (1.3.2) where the layout and the reading disagree about what belongs
 * together: text drawn inside a box it isn't in the DOM (`at/content-out-of-container`), and
 * right-to-left text that the page's left-to-right direction lays out in another order than it is
 * written (`at/mixed-direction-text`, H34 and H56). One page read collects the boxes, the moved
 * text, where each sits in the reading order, and the text of blocks with right-to-left letters;
 * the pure functions in the rule files decide.
 */
export async function runPlacementChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate(
    (o: {
      maxText: number;
      maxElements: number;
      maxBoxes: number;
      maxMoved: number;
      maxBlocks: number;
    }): { boxes: RawBox[]; moved: RawMoved[]; paragraphs: BidiParagraph[] } => {
      const h = window.__clearA11y!;
      const body = document.body;
      if (!body) return { boxes: [], moved: [], paragraphs: [] };
      const collapse = (s: string | null | undefined) =>
        (s ?? '').replace(/[ \t\n\r\f]+/g, ' ').trim();
      const rectOf = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
      };
      const HIDDEN = '[aria-hidden=true], [inert]';
      const CODE =
        'code, kbd, samp, var, tt, pre, script, style, template, noscript, textarea, select, option, svg, math, [contenteditable]:not([contenteditable=false])';
      const CONTROL =
        'a[href], button, input, select, textarea, label, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch], [role=slider]';
      /** Overlays and popups: drawn over the page on purpose, not part of a box's reading. */
      const OVERLAY =
        'dialog, [role=dialog], [role=alertdialog], [role=tooltip], [role=menu], [role=menubar], [role=listbox], [popover], nav, [role=navigation], [role=img]';

      // ---- Reading order: visible characters before each text node, in DOM order.
      const textNodes: Text[] = [];
      const before: number[] = [];
      const visibleCache = new Map<Element, boolean>();
      const shown = (el: Element) => {
        let v = visibleCache.get(el);
        if (v === undefined) {
          v =
            typeof el.checkVisibility === 'function'
              ? el.checkVisibility({ visibilityProperty: true })
              : h.isVisible(el);
          visibleCache.set(el, v);
        }
        return v;
      };
      const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe]/;
      const rtlParents: Element[] = [];
      let total = 0;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(), i = 0; n && i < o.maxText; n = walker.nextNode(), i++) {
        const parent = n.parentElement;
        const value = n.textContent ?? '';
        if (!parent || !value.trim() || parent.closest('script, style, template, noscript'))
          continue;
        if (!shown(parent)) continue;
        textNodes.push(n as Text);
        before.push(total);
        total += collapse(value).length;
        if (rtlParents.length < 2_000 && RTL.test(value)) rtlParents.push(parent);
      }
      before.push(total);
      const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
      const CONTAINED = Node.DOCUMENT_POSITION_CONTAINED_BY;
      /** Index of the first text node for which `test` holds (they hold from some index on). */
      const firstWhere = (test: (t: Text) => boolean) => {
        let lo = 0;
        let hi = textNodes.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (test(textNodes[mid]!)) hi = mid;
          else lo = mid + 1;
        }
        return lo;
      };
      const reading = (el: Element) => {
        const start = firstWhere(
          (t) => !!(el.compareDocumentPosition(t) & (FOLLOWING | CONTAINED)),
        );
        const end = firstWhere((t) => {
          const p = el.compareDocumentPosition(t);
          return !!(p & FOLLOWING) && !(p & CONTAINED);
        });
        return { readStart: before[start]!, readEnd: before[Math.max(start, end)]! };
      };

      // ---- Boxes users see as groups: visible edges (a border, its own background, a shadow).
      /** No colour at all: `transparent`, or an alpha of 0 (`rgba(0, 0, 0, 0)`). */
      const transparent = (c: string) => {
        if (c === 'transparent') return true;
        if (!c.startsWith('rgba(') && !c.startsWith('rgb(')) return false;
        const parts = c.slice(c.indexOf('(') + 1, c.lastIndexOf(')')).split(/[,/]/);
        return parts.length === 4 && parseFloat(parts[3]!) === 0;
      };
      const bgCache = new Map<Element, string>();
      const backgroundOf = (el: Element | null): string => {
        if (!el) return 'rgb(255, 255, 255)';
        let c = bgCache.get(el);
        if (c === undefined) {
          const own = getComputedStyle(el).backgroundColor;
          c = transparent(own) ? backgroundOf(el.parentElement) : own;
          bgCache.set(el, c);
        }
        return c;
      };
      const hasEdges = (el: Element, cs: CSSStyleDeclaration) => {
        let sides = 0;
        for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
          const width = parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) || 0;
          const style = cs.getPropertyValue(`border-${side.toLowerCase()}-style`);
          const color = cs.getPropertyValue(`border-${side.toLowerCase()}-color`);
          if (width >= 1 && style !== 'none' && style !== 'hidden' && !transparent(color)) sides++;
        }
        if (sides >= 3) return true;
        if (cs.boxShadow && cs.boxShadow !== 'none') return true;
        const bg = cs.backgroundColor;
        return !transparent(bg) && bg !== backgroundOf(el.parentElement);
      };

      const docArea =
        Math.max(document.documentElement.scrollWidth, innerWidth) *
        Math.max(document.documentElement.scrollHeight, innerHeight);
      const all = body.getElementsByTagName('*');
      const boxes: RawBox[] = [];
      const boxEls: Element[] = [];
      const boxIndex = new Map<Element, number>();
      const movedEls: Element[] = [];
      const movedBy: string[] = [];
      /** A move counts when it shifts a box by at least half its size (and 8 px). */
      const far = (dx: number, dy: number, r: DOMRect) =>
        Math.abs(dx) >= Math.max(8, r.width / 2) || Math.abs(dy) >= Math.max(8, r.height / 2);
      const px = (v: string) => parseFloat(v) || 0;
      for (let i = 0; i < all.length && i < o.maxElements; i++) {
        const el = all[i]!;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.display === 'contents') continue;
        // A box.
        if (
          boxes.length < o.maxBoxes &&
          !el.matches('main, [role=main]') &&
          !el.matches(CONTROL) &&
          !el.closest(OVERLAY) &&
          !el.closest(HIDDEN) &&
          hasEdges(el, cs)
        ) {
          const r = el.getBoundingClientRect();
          if (
            r.width >= 40 &&
            r.height >= 24 &&
            r.width * r.height <= docArea / 2 &&
            h.isVisible(el)
          ) {
            const read = reading(el);
            boxIndex.set(el, boxes.length);
            boxEls.push(el);
            boxes.push({
              selector: h.selector(el),
              rect: rectOf(el),
              textLength: read.readEnd - read.readStart,
              ...read,
              label: collapse((el as HTMLElement).innerText).slice(0, 60),
            });
          }
        }
        // Text drawn away from its place in the flow.
        if (movedEls.length >= o.maxMoved || cs.position === 'fixed' || cs.position === 'sticky')
          continue;
        const r = el.getBoundingClientRect();
        let kind: string | undefined;
        if (cs.position === 'absolute') kind = 'position: absolute';
        else if (
          cs.position === 'relative' &&
          far(px(cs.left) || -px(cs.right), px(cs.top) || -px(cs.bottom), r)
        )
          kind = 'position: relative (offset)';
        else if (cs.transform !== 'none') {
          const m = new DOMMatrixReadOnly(cs.transform);
          if (far(m.e, m.f, r)) kind = 'transform: translate';
        }
        if (
          !kind &&
          (px(cs.marginTop) < 0 || px(cs.marginLeft) < 0 || px(cs.marginRight) < 0) &&
          far(Math.min(px(cs.marginLeft), px(cs.marginRight), 0), Math.min(px(cs.marginTop), 0), r)
        )
          kind = 'negative margin';
        if (!kind) continue;
        if (r.width < 4 || r.height < 4 || r.right + scrollX <= 0 || r.bottom + scrollY <= 0)
          continue;
        if (el.closest(CONTROL) || el.closest(OVERLAY) || el.closest(HIDDEN) || el.closest(CODE))
          continue;
        if (!h.isVisible(el)) continue;
        movedEls.push(el);
        movedBy.push(kind);
      }

      const moved: RawMoved[] = [];
      const movedIndex = new Map<Element, number>();
      const LETTER = /[\p{L}\p{N}]/u;
      for (let i = 0; i < movedEls.length; i++) {
        const el = movedEls[i]!;
        // Its text outside controls: what a reader takes in.
        let text = '';
        const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (
          let t = tw.nextNode(), n = 0;
          t && n < 200 && text.length < 300;
          t = tw.nextNode(), n++
        ) {
          const host = t.parentElement;
          if (!host || host.closest(CONTROL) || !shown(host)) continue;
          text += ` ${t.textContent ?? ''}`;
        }
        text = collapse(text).slice(0, 200);
        let letters = 0;
        for (const ch of text) if (LETTER.test(ch) && ++letters >= 2) break;
        if (letters < 2) continue;
        const related: number[] = [];
        let ownBox: number | undefined;
        for (let a = el.parentElement; a; a = a.parentElement) {
          const b = boxIndex.get(a);
          if (b === undefined) continue;
          related.push(b);
          if (ownBox === undefined) ownBox = b;
        }
        const self = boxIndex.get(el);
        if (self !== undefined) related.push(self);
        boxEls.forEach((b, j) => {
          if (j !== self && el.contains(b)) related.push(j);
        });
        // Fields this text is tied to in code, and the boxes holding them.
        const fieldBoxes: number[] = [];
        let fieldRelation: MovedText['fieldRelation'];
        const tie = (field: Element | null, how: NonNullable<MovedText['fieldRelation']>) => {
          if (!field || field === el || el.contains(field)) return;
          for (let a = field.parentElement; a; a = a.parentElement) {
            const b = boxIndex.get(a);
            if (b !== undefined && !fieldBoxes.includes(b)) fieldBoxes.push(b);
          }
          fieldRelation ??= how;
        };
        const label = el.matches('label') ? el : el.querySelector('label');
        if (label) tie((label as HTMLLabelElement).control, 'label');
        const ids = [el, ...Array.from(el.querySelectorAll('[id]')).slice(0, 5)]
          .map((x) => x.id)
          .filter(Boolean);
        for (const id of ids) {
          const e = CSS.escape(id);
          for (const f of Array.from(
            document.querySelectorAll(`[aria-errormessage~="${e}"]`),
          ).slice(0, 5))
            tie(f, 'error');
          for (const f of Array.from(document.querySelectorAll(`[aria-describedby~="${e}"]`)).slice(
            0,
            5,
          ))
            tie(f, 'description');
          for (const f of Array.from(document.querySelectorAll(`[aria-labelledby~="${e}"]`)).slice(
            0,
            5,
          ))
            tie(f, 'label');
        }
        let movedParent: number | undefined;
        for (let a = el.parentElement; a && movedParent === undefined; a = a.parentElement)
          movedParent = movedIndex.get(a);
        movedIndex.set(el, moved.length);
        moved.push({
          selector: h.selector(el),
          html: h.snippet(el),
          text,
          rect: rectOf(el),
          movedBy: movedBy[i]!,
          ...reading(el),
          related,
          ...(ownBox !== undefined ? { ownBox } : {}),
          fieldBoxes,
          ...(fieldRelation ? { fieldRelation } : {}),
          ...(movedParent !== undefined ? { movedParent } : {}),
        });
      }

      // ---- Blocks with right-to-left letters, as the browser lays out their inline text.
      const inline = (el: Element) => {
        const d = getComputedStyle(el).display;
        return d === 'inline' || d === 'contents';
      };
      const blocks = new Set<Element>();
      for (const parent of rtlParents) {
        if (blocks.size >= o.maxBlocks) break;
        if (parent.closest(CODE) || parent.closest(HIDDEN)) continue;
        let b: Element = parent;
        while (b !== body && b.parentElement && inline(b)) b = b.parentElement;
        blocks.add(b);
      }
      const UNICODE_BIDI = new Set([
        'isolate',
        'embed',
        'bidi-override',
        'isolate-override',
        'plaintext',
      ]);
      const paragraphs: BidiParagraph[] = [];
      for (const block of blocks) {
        const bs = getComputedStyle(block);
        if (bs.unicodeBidi === 'plaintext') continue;
        let text = '';
        const spans: BidiParagraph['spans'] = [];
        const visit = (node: Node, depth: number) => {
          if (text.length > 4_000 || depth > 30) return;
          if (node.nodeType === Node.TEXT_NODE) {
            let v = (node.textContent ?? '').replace(/[ \t\n\r\f]+/g, ' ');
            if (!text || text.endsWith(' ') || text.endsWith('\n')) v = v.replace(/^ /, '');
            text += v;
            return;
          }
          if (!(node instanceof Element)) return;
          if (node.tagName === 'BR') {
            text += '\n';
            return;
          }
          const cs = getComputedStyle(node);
          if (cs.display === 'none' || node.matches('script, style, template, noscript')) return;
          if (cs.display !== 'inline' && cs.display !== 'contents') {
            // A nested block starts a new paragraph; an inline block is one piece of this one.
            text += cs.display.startsWith('inline') ? '\ufffc' : '\n';
            return;
          }
          const start = text.length;
          for (const c of Array.from(node.childNodes)) visit(c, depth + 1);
          if (spans.length >= 100 || text.length <= start) return;
          const lang = node.getAttribute('lang');
          spans.push({
            selector: h.selector(node),
            start,
            end: text.length,
            ...(lang !== null ? { lang } : {}),
            resolved:
              node.hasAttribute('dir') ||
              node.tagName === 'BDI' ||
              UNICODE_BIDI.has(cs.unicodeBidi) ||
              node.matches(CODE) ||
              !!node.closest(HIDDEN),
          });
        };
        for (const c of Array.from(block.childNodes)) visit(c, 0);
        const lang = block.closest('[lang]')?.getAttribute('lang');
        paragraphs.push({
          selector: h.selector(block),
          text,
          direction: bs.direction === 'rtl' ? 'rtl' : 'ltr',
          ...(lang ? { lang } : {}),
          spans,
        });
      }
      return { boxes, moved, paragraphs };
    },
    {
      maxText: MAX_TEXT_NODES,
      maxElements: MAX_ELEMENTS,
      maxBoxes: MAX_BOXES,
      maxMoved: MAX_MOVED,
      maxBlocks: MAX_BIDI_BLOCKS,
    },
  );

  const findings: Finding[] = [];

  // at/content-out-of-container
  for (const f of findOutOfContainer(raw.moved, raw.boxes).slice(0, MAX_FINDINGS)) {
    const m = f.moved as RawMoved;
    const box = f.box as RawBox;
    const where = m.readStart >= box.readEnd ? 'after' : 'before';
    const boxName = box.label ? `the box that starts ${quote(box.label, 40)}` : 'a box';
    const tied =
      m.fieldRelation === 'error'
        ? 'the error message for'
        : m.fieldRelation === 'label'
          ? 'the label of'
          : 'the description of';
    findings.push(
      atFinding(ctx, contentOutOfContainerRule, {
        selector: m.selector,
        name: m.text.slice(0, 80),
        ...(f.belongs ? { tier: 'likely' as const } : {}),
        confidence: f.belongs ? 0.7 : 0.5,
        message: f.belongs
          ? `${quote(m.text, 60)} is ${tied} a field in ${boxName}, and is drawn there (${m.movedBy}), but in the DOM it comes ${f.gap} characters ${where} that box. A screen reader reading the page in order reaches it away from its field.`
          : `${quote(m.text, 60)} is drawn inside ${boxName} (${m.movedBy}), but in the DOM it sits elsewhere, with ${f.gap} characters of other content read between it and the box. A screen reader user hears it away from the box it is part of on screen.`,
        ...(f.belongs
          ? {}
          : {
              question: `Sighted users see ${quote(m.text, 40)} as part of ${boxName}, but a screen reader reads it ${where} other content instead. Does it belong to that box?`,
            }),
        evidence: {
          html: m.html,
          data: {
            text: m.text,
            movedBy: m.movedBy,
            shownIn: box.selector,
            shownInText: box.label,
            readGap: f.gap,
            readWhere: where,
            ...(f.belongs ? { relation: m.fieldRelation } : {}),
          },
        },
      }),
    );
  }

  // at/mixed-direction-text (H34, H56)
  const breaks: DirectionBreak[] = [];
  for (const p of raw.paragraphs) {
    breaks.push(...findMixedDirectionBreaks(p));
    if (breaks.length >= MAX_FINDINGS) break;
  }
  for (const b of breaks.slice(0, MAX_FINDINGS)) {
    const shown = pieces(b.shownRightToLeft);
    const moves =
      b.moves === 'latin'
        ? 'the Latin text in it'
        : b.moves === 'number'
          ? 'the number in it'
          : 'its punctuation';
    findings.push(
      atFinding(ctx, mixedDirectionTextRule, {
        selector: b.selector,
        confidence: 0.55,
        message: `${isolate(quote(b.text, 60))} is right-to-left text in a left-to-right block, with no dir attribute, <bdi> or direction marks, so ${moves} is laid out by the page's direction. Read from right to left, the page shows ${shown}, but the text is written, and a screen reader reads it, as ${isolate(quote(b.text, 60))}.`,
        question: `Read from right to left, the page shows ${shown} where the text says ${isolate(quote(b.text, 60))}. Does the order on screen change what the text says?`,
        evidence: {
          data: {
            read: b.text,
            shownRightToLeft: b.shownRightToLeft,
            writtenRightToLeft: b.writtenRightToLeft,
            passage: b.kind,
            moves: b.moves,
            ...(b.lang ? { lang: b.lang } : {}),
          },
        },
      }),
    );
  }
  return findings;
}

/**
 * Wraps text in first-strong isolates (FSI … PDI), so quoted right-to-left text keeps its own
 * order wherever the message is shown, and doesn't reorder the sentence around it.
 */
const isolate = (s: string) => `\u2068${s}\u2069`;
const pieces = (xs: readonly string[]) =>
  xs
    .slice(0, 6)
    .map((x) => isolate(quote(x, 40)))
    .join(', then ');
