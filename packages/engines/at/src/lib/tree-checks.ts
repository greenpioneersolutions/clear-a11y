import {
  ensureHelpers,
  isHiddenPiece,
  renderedLabelText,
  suggestName,
  type LabelPiece,
  type PageContext,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { CONTENT_NAMED_ROLES, detectLabelInName, labelInNameRule } from '../rules/label-in-name.js';
import {
  detectPlaceholderOnlyLabel,
  detectSelectOptionOnlyLabel,
  hasTextBeside,
  placeholderOnlyLabelRule,
  type Box,
} from '../rules/placeholder-only-label.js';
import { detectRoleMissing, roleMissingRule } from '../rules/role-missing.js';
import { detectStateMissing, stateMissingRule, type Attributes } from '../rules/state-missing.js';
import { axSnippet, mapAxTree, type AxModel, type AxNode } from './ax-tree.js';
import type { Cdp } from './cdp.js';
import { atFinding, quote } from './findings.js';

/** Max candidates per check, so huge pages stay fast. */
const MAX_PER_CHECK = 50;

/**
 * The element's selector, or '' for a part of a native control the browser draws in its own
 * shadow root (a date input's fields, its picker button): the page didn't write it (#93).
 */
function selectorOf(cdp: Cdp, objectId: string): Promise<string | undefined> {
  return cdp.call(objectId, function (this: Element) {
    const h = window.__clearA11y;
    return h && !h.inUserAgentShadow(this) ? h.selector(this) : '';
  });
}

/**
 * The rendered pieces of the text a sighted user reads as the control's label: its <label>s for
 * fields, else its own text, ::before/::after content included. `renderedLabelText` turns them
 * into the label (text clipped away and icon-font words left out).
 */
function visibleLabelPieces(cdp: Cdp, objectId: string): Promise<LabelPiece[] | undefined> {
  return cdp.call(objectId, function (this: Element): LabelPiece[] {
    const h = window.__clearA11y;
    if (!h) return [];
    const el = this as HTMLElement & { labels?: NodeListOf<HTMLLabelElement> | null };
    if (el.labels && el.labels.length > 0) {
      const out: LabelPiece[] = [];
      for (const l of Array.from(el.labels)) {
        if (out.length) out.push({ kind: 'break' });
        out.push(...h.labelPieces(l));
      }
      return out;
    }
    if (el.matches('input, textarea, select')) return [];
    return h.labelPieces(el, { whenShown: true });
  });
}

interface SelectSurroundings {
  tag: string;
  /** Text of the option the menu shows. */
  shown: string;
  field: Box;
  /** Visible, at least 8x8 px, and inside the page (not moved off screen). */
  shownOnScreen: boolean;
  /** The field's text direction is right-to-left (its label sits to its right). */
  rtl: boolean;
  /** Visible text near the field, where a label would sit (see `hasTextBeside`). */
  texts: Box[];
}

/**
 * The element's tag, the option it shows, and the boxes of visible text to its left and above
 * it. Self-contained: it runs in the page. The window is a little wider than `LABEL_LEFT_GAP` and
 * `LABEL_ABOVE_GAP`, so the pure check makes the decision.
 */
function selectSurroundings(cdp: Cdp, objectId: string): Promise<SelectSurroundings | undefined> {
  return cdp.call(objectId, function (this: Element): SelectSurroundings {
    const tag = this.tagName.toLowerCase();
    const r = this.getBoundingClientRect();
    const field = { x: r.x, y: r.y, width: r.width, height: r.height };
    const shown =
      this instanceof HTMLSelectElement
        ? (this.selectedOptions[0]?.text ?? '').replace(/\s+/g, ' ').trim()
        : '';
    const texts: Box[] = [];
    const h = window.__clearA11y;
    const rtl = getComputedStyle(this).direction === 'rtl';
    const shownOnScreen =
      (h ? h.isVisible(this) : true) &&
      r.width >= 8 &&
      r.height >= 8 &&
      r.right + window.scrollX > 0 &&
      r.bottom + window.scrollY > 0;
    if (tag !== 'select' || !shownOnScreen) return { tag, shown, field, shownOnScreen, rtl, texts };
    // A little wider than LABEL_LEFT_GAP and LABEL_ABOVE_GAP; the pure check decides.
    const minX = rtl ? r.left : r.left - 340;
    const maxX = rtl ? r.right + 340 : r.right;
    const minY = r.top - 60;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n && texts.length < 50; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !n.textContent?.trim() || this.contains(n)) continue;
      if (parent.closest('select, script, style, template, noscript')) continue;
      range.selectNodeContents(n);
      const b = range.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      if (b.right < minX || b.left > maxX || b.bottom < minY || b.top > r.bottom) continue;
      if (h && !h.isVisible(parent)) continue;
      texts.push({ x: b.x, y: b.y, width: b.width, height: b.height });
    }
    return { tag, shown, field, shownOnScreen, rtl, texts };
  });
}

async function nodesWithSelector(
  cdp: Cdp,
  model: AxModel,
  pick: (n: AxNode) => boolean,
): Promise<Array<{ node: AxNode; objectId: string; selector: string }>> {
  const out: Array<{ node: AxNode; objectId: string; selector: string }> = [];
  for (const node of model.nodes.values()) {
    if (out.length >= MAX_PER_CHECK) break;
    if (node.ignored || node.backendNodeId === undefined || !pick(node)) continue;
    const objectId = await cdp.resolve(node.backendNodeId);
    if (!objectId) continue;
    const selector = await selectorOf(cdp, objectId);
    if (selector) out.push({ node, objectId, selector });
  }
  return out;
}

/**
 * Checks that read the accessibility tree of the page as it is (any state): placeholder-only
 * labels, label-in-name, missing tab state, focusable elements without a role.
 */
export async function runTreeChecks(ctx: PageContext, cdp: Cdp): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const model = mapAxTree(await cdp.fullAxTree());
  const findings: Finding[] = [];

  // at/placeholder-only-label
  for (const { node, selector } of await nodesWithSelector(cdp, model, (n) =>
    detectPlaceholderOnlyLabel(n),
  )) {
    findings.push(
      atFinding(ctx, placeholderOnlyLabelRule, {
        selector,
        role: node.role,
        name: node.name,
        confidence: 0.85,
        message: `This ${node.role} has no label: its only name is the placeholder ${quote(node.name)}, which disappears as soon as someone types.`,
        evidence: { axTree: axSnippet(model, node, ['name from placeholder']) },
      }),
    );
  }

  // at/placeholder-only-label on menus: a <select> with no name and no text beside it (#129)
  for (const { node, objectId, selector } of await nodesWithSelector(
    cdp,
    model,
    // A single-choice <select> (combobox) shows one option; a list box shows several.
    (n) => n.role === 'combobox' && n.nameSource === 'none',
  )) {
    const read = await selectSurroundings(cdp, objectId);
    // A native select hidden behind a custom dropdown isn't what people see.
    if (!read?.shownOnScreen) continue;
    const textBeside = hasTextBeside(read.field, read.texts, read.rtl);
    if (!detectSelectOptionOnlyLabel({ tag: read.tag, nameSource: node.nameSource, textBeside }))
      continue;
    findings.push(
      atFinding(ctx, placeholderOnlyLabelRule, {
        selector,
        role: node.role,
        confidence: 0.8,
        message: `This menu has no label and no text beside it${read.shown ? `: the option it shows, ${quote(read.shown)}, is the only hint of what it is for, and it is replaced as soon as someone picks another` : ''}. Screen readers announce it without a name.`,
        evidence: {
          axTree: axSnippet(model, node, ['no name']),
          data: { shownOption: read.shown, textBeside },
        },
      }),
    );
  }

  // at/label-in-name: names given by aria-label or aria-labelledby, then names from content
  // that hidden text splits (each with its own cap, so one kind can't crowd out the other).
  const named = await nodesWithSelector(
    cdp,
    model,
    (n) => n.nameSource === 'aria-label' || n.nameSource === 'aria-labelledby',
  );
  const fromContents = await nodesWithSelector(
    cdp,
    model,
    (n) => n.nameSource === 'contents' && CONTENT_NAMED_ROLES.has(n.role),
  );
  for (const { node, objectId, selector } of [...named, ...fromContents]) {
    const pieces = (await visibleLabelPieces(cdp, objectId)) ?? [];
    const visibleLabel = renderedLabelText(pieces);
    const hiddenText = pieces.some((p) => isHiddenPiece(p) && p.kind === 'text' && !!p.text.trim());
    if (!detectLabelInName({ ...node, visibleLabel, hiddenText })) continue;
    const suggested = suggestName(visibleLabel, node.name);
    const why =
      node.nameSource === 'contents'
        ? `its accessible name, built from its content including text that is hidden on screen, is ${quote(node.name)}`
        : `its accessible name is ${quote(node.name)} (from ${node.nameSource})`;
    findings.push(
      atFinding(ctx, labelInNameRule, {
        selector,
        role: node.role,
        name: node.name,
        confidence: node.nameSource === 'contents' ? 0.75 : 0.8,
        message: `The ${node.role} shows ${quote(visibleLabel)} on screen but ${why}. Speech-input users who say what they see cannot activate it.`,
        fix: `${labelInNameRule.fix} Suggested name: ${quote(suggested, 120)}.`,
        evidence: {
          axTree: axSnippet(model, node, [`name from ${node.nameSource}`]),
          data: { visibleLabel, accessibleName: node.name, suggestedName: suggested },
        },
      }),
    );
  }

  // at/state-missing (tabs; the roles axe's aria-required-attr covers are left to axe)
  const tablists = await ctx.page.evaluate(() =>
    Array.from(document.querySelectorAll('[role=tablist]'))
      .filter((t) => window.__clearA11y!.isVisible(t))
      .map((t) => ({
        selector: window.__clearA11y!.selector(t),
        tabs: Array.from(t.querySelectorAll('[role=tab]')).map((tab) => ({
          'aria-selected': tab.getAttribute('aria-selected'),
        })),
      }))
      .filter((t) => t.tabs.length > 0),
  );
  for (const list of tablists.slice(0, MAX_PER_CHECK)) {
    const group: Attributes[] = list.tabs;
    const missing = detectStateMissing({ role: 'tab', attributes: group[0]!, group });
    if (!missing) continue;
    findings.push(
      atFinding(ctx, stateMissingRule, {
        selector: list.selector,
        role: 'tablist',
        confidence: 0.9,
        message: `None of the ${group.length} tabs in this tablist has aria-selected="true", so screen readers announce every tab as not selected and nobody can tell which panel is showing.`,
        evidence: {
          axTree: `tablist\n${group.map((g, i) => `  tab #${i + 1} (aria-selected=${g['aria-selected'] ?? 'absent'})`).join('\n')}`,
          data: { missing },
        },
      }),
    );
  }

  // at/role-missing
  const focusables = await cdp.elements(
    `Array.from(document.querySelectorAll('[tabindex]')).filter((e) => e.tabIndex >= 0 && !e.matches('a[href], area[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable=""], [contenteditable="true"]')).slice(0, ${MAX_PER_CHECK})`,
  );
  for (const el of focusables) {
    const node = model.byBackendId.get(el.backendNodeId);
    const listenerTypes = await cdp.listenerTypes(el.objectId);
    const input = {
      axRole: node?.role ?? 'none',
      tabIndex: 0,
      nativeControl: false,
      listenerTypes,
    };
    if (!detectRoleMissing(input)) continue;
    const selector = await selectorOf(cdp, el.objectId);
    if (!selector) continue;
    findings.push(
      atFinding(ctx, roleMissingRule, {
        selector,
        role: input.axRole,
        ...(node?.name ? { name: node.name } : {}),
        confidence: 0.75,
        message: `This element is in the Tab order and has a ${listenerTypes.filter((t) => t !== 'keydown').join('/')} handler, but its role is "${input.axRole}", so screen readers don't announce it as something you can activate.`,
        evidence: {
          ...(node ? { axTree: axSnippet(model, node) } : {}),
          data: { listenerTypes },
        },
      }),
    );
  }

  return findings;
}
