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
import { detectFieldNoLabel, fieldNoLabelRule } from '../rules/field-no-label.js';
import { instructionRemovalFix } from '../rules/name-instructions.js';
import {
  detectPlaceholderOnlyLabel,
  detectSelectOptionOnlyLabel,
  hasTextBeside,
  labelledByAdjacentButton,
  labelPlaceFor,
  placeholderOnlyLabelRule,
  type Box,
  type NearbyButton,
} from '../rules/placeholder-only-label.js';
import { detectRoleMissing, roleMissingRule } from '../rules/role-missing.js';
import {
  detectStateMissing,
  implicitTabSelection,
  stateMissingRule,
  type Attributes,
} from '../rules/state-missing.js';
import { detectTemplateTextLeft, templateTextLeftRule } from '../rules/template-text-left.js';
import { axSnippet, mapAxTree, type AxModel, type AxNode } from './ax-tree.js';
import type { Cdp } from './cdp.js';
import { atFinding, quote } from './findings.js';

/** Max candidates per check, so huge pages stay fast. */
const MAX_PER_CHECK = 50;
/** Max at/template-text-left findings per page: the same template usually repeats. */
const MAX_TEMPLATE_FINDINGS = 10;

/**
 * True when all of the element's text sits in one `<code>`, `<kbd>`, `<samp>` or `<var>`: a
 * reference page's heading or link about the keyword itself (`null`, `{{label}}`), not a value the
 * page forgot to fill in.
 */
function nameIsCode(cdp: Cdp, objectId: string): Promise<boolean | undefined> {
  return cdp.call(objectId, function (this: Element) {
    const text = (this.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return false;
    const code = this.matches('code, kbd, samp, var')
      ? this
      : this.querySelector('code, kbd, samp, var');
    return !!code && (code.textContent ?? '').replace(/\s+/g, ' ').trim() === text;
  });
}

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
function visibleLabelPieces(
  cdp: Cdp,
  objectId: string,
): Promise<{ pieces: LabelPiece[]; fromContent: boolean; lang: string } | undefined> {
  return cdp.call(objectId, function (this: Element) {
    const h = window.__clearA11y;
    // The nearest lang, so words of scripts written without spaces can be split (#205).
    const lang = (this.closest('[lang]')?.getAttribute('lang') ?? '').trim().slice(0, 35);
    if (!h) return { pieces: [], fromContent: false, lang };
    const el = this as HTMLElement & { labels?: NodeListOf<HTMLLabelElement> | null };
    if (el.labels && el.labels.length > 0) {
      const out: LabelPiece[] = [];
      for (const l of Array.from(el.labels)) {
        if (out.length) out.push({ kind: 'break' });
        out.push(...h.labelPieces(l));
      }
      return { pieces: out, fromContent: false, lang };
    }
    if (el.matches('input, textarea, select')) return { pieces: [], fromContent: false, lang };
    return { pieces: h.labelPieces(el, { whenShown: true }), fromContent: true, lang };
  });
}

interface FieldSurroundings {
  tag: string;
  /** Text of the option a menu shows ('' for other fields). */
  shown: string;
  field: Box;
  /** Visible, at least 8x8 px, and inside the page (not moved off screen). */
  shownOnScreen: boolean;
  /** Disabled (`disabled` or `aria-disabled="true"`): nobody fills it in. */
  disabled: boolean;
  /** The field's text direction is right-to-left (its label sits to its right). */
  rtl: boolean;
  /** Visible text near the field, where a label would sit (see `hasTextBeside`). */
  texts: Box[];
  /** Buttons near the field, with their text (see `labelledByAdjacentButton`). */
  buttons: NearbyButton[];
  /** The only text field in its form, or in its parent when it has no form (G167). */
  onlyField: boolean;
}

/**
 * The element's tag, the option a menu shows, the boxes of visible text around it and the
 * buttons next to it. Self-contained: it runs in the page. The window is a little wider than
 * `LABEL_LEFT_GAP`, `LABEL_ABOVE_GAP` and `BUTTON_GAP`, so the pure checks make the decisions.
 */
function fieldSurroundings(cdp: Cdp, objectId: string): Promise<FieldSurroundings | undefined> {
  return cdp.call(objectId, function (this: Element): FieldSurroundings {
    const tag = this.tagName.toLowerCase();
    const r = this.getBoundingClientRect();
    const field = { x: r.x, y: r.y, width: r.width, height: r.height };
    const shown =
      this instanceof HTMLSelectElement
        ? (this.selectedOptions[0]?.text ?? '').replace(/\s+/g, ' ').trim()
        : '';
    const texts: Box[] = [];
    const buttons: NearbyButton[] = [];
    const h = window.__clearA11y;
    const rtl = getComputedStyle(this).direction === 'rtl';
    const disabled = this.matches(':disabled') || this.getAttribute('aria-disabled') === 'true';
    const shownOnScreen =
      (h ? h.isVisible(this) : true) &&
      r.width >= 8 &&
      r.height >= 8 &&
      r.right + window.scrollX > 0 &&
      r.bottom + window.scrollY > 0;
    const TEXT_FIELDS =
      'input:not([type]), input[type=text], input[type=search], input[type=email], input[type=tel], input[type=url], input[type=password], input[type=number], textarea, [role=textbox], [role=searchbox]';
    const scope =
      (this as Element & { form?: HTMLFormElement | null }).form ??
      this.closest('form, [role=search]') ??
      this.parentElement;
    const onlyField =
      !!scope &&
      Array.from(scope.querySelectorAll(TEXT_FIELDS)).filter((f) => (h ? h.isVisible(f) : true))
        .length <= 1;
    const result = { tag, shown, field, shownOnScreen, disabled, rtl, texts, buttons, onlyField };
    if (!shownOnScreen) return result;
    // A little wider than LABEL_LEFT_GAP, LABEL_ABOVE_GAP and BUTTON_GAP; the pure checks decide.
    const minX = r.left - 340;
    const maxX = r.right + 340;
    const minY = r.top - 60;
    const maxY = r.bottom + 40;
    const near = (b: DOMRect) =>
      !(b.right < minX || b.left > maxX || b.bottom < minY || b.top > maxY);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n && texts.length < 100; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !n.textContent?.trim() || this.contains(n)) continue;
      if (parent.closest('select, button, [role=button], script, style, template, noscript'))
        continue;
      range.selectNodeContents(n);
      const b = range.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || b.top > r.bottom || !near(b)) continue;
      if (h && !h.isVisible(parent)) continue;
      texts.push({ x: b.x, y: b.y, width: b.width, height: b.height });
    }
    const candidates = document.querySelectorAll(
      'button, input[type=submit], input[type=button], input[type=image], [role=button]',
    );
    for (const el of Array.from(candidates).slice(0, 200)) {
      if (buttons.length >= 10 || el === this) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || !near(b) || (h && !h.isVisible(el))) continue;
      const input = el instanceof HTMLInputElement ? el : null;
      const name = (
        (el as HTMLElement).innerText ||
        input?.value ||
        el.getAttribute('aria-label') ||
        el.querySelector('img[alt]')?.getAttribute('alt') ||
        input?.alt ||
        el.getAttribute('title') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (name) buttons.push({ x: b.x, y: b.y, width: b.width, height: b.height, name });
    }
    return result;
  });
}

/** The G167 button for a field, if a single field sits next to a button naming its purpose. */
function adjacentButtonOf(read: FieldSurroundings): string | undefined {
  return labelledByAdjacentButton({
    field: read.field,
    buttons: read.buttons,
    rtl: read.rtl,
    onlyField: read.onlyField,
  });
}

/** Roles at/field-no-label reads (a `<select>` is a combobox too; the pure check leaves it out). */
const NO_LABEL_ROLES = new Set([
  'textbox',
  'searchbox',
  'spinbutton',
  'combobox',
  'checkbox',
  'radio',
  'switch',
]);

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
 * labels, fields with no label at all, label-in-name, headings, labels and control names left as
 * template text, missing tab state, focusable elements without a role.
 */
export async function runTreeChecks(ctx: PageContext, cdp: Cdp): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const model = mapAxTree(await cdp.fullAxTree());
  const findings: Finding[] = [];

  // at/placeholder-only-label (a single field next to a button naming its purpose meets 3.3.2: G167)
  for (const { node, objectId, selector } of await nodesWithSelector(cdp, model, (n) =>
    detectPlaceholderOnlyLabel(n),
  )) {
    const read = await fieldSurroundings(cdp, objectId);
    if (read?.shownOnScreen && adjacentButtonOf(read)) continue;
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
    const read = await fieldSurroundings(cdp, objectId);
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

  // at/field-no-label: no name and no visible text where its label sits (3.3.2, #201)
  for (const { node, objectId, selector } of await nodesWithSelector(
    cdp,
    model,
    (n) => NO_LABEL_ROLES.has(n.role) && n.nameSource === 'none',
  )) {
    const read = await fieldSurroundings(cdp, objectId);
    // A native control hidden behind a custom one isn't what people see.
    if (!read?.shownOnScreen) continue;
    const place = labelPlaceFor(node.role);
    const textBeside = hasTextBeside(read.field, read.texts, read.rtl, place);
    // G167 is for a text field next to its button, not for a checkbox or radio button.
    const adjacentButton = textBeside || place === 'choice' ? undefined : adjacentButtonOf(read);
    if (
      !detectFieldNoLabel({
        role: node.role,
        tag: read.tag,
        nameSource: node.nameSource,
        disabled: read.disabled,
        textBeside,
        ...(adjacentButton ? { adjacentButton } : {}),
      })
    )
      continue;
    const what =
      node.role === 'checkbox' || node.role === 'radio' || node.role === 'switch'
        ? `${node.role === 'radio' ? 'radio button' : node.role} has no label and no text next to it`
        : `${node.role === 'textbox' ? 'text field' : node.role} has no label and no text before it or above it`;
    findings.push(
      atFinding(ctx, fieldNoLabelRule, {
        selector,
        role: node.role,
        confidence: 0.8,
        message: `This ${what}, so nothing says what to enter${place === 'choice' ? ' or what ticking it means' : ''}. Screen readers announce it with no name.`,
        evidence: {
          axTree: axSnippet(model, node, ['no name']),
          data: { textBeside, place },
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
    const read = await visibleLabelPieces(cdp, objectId);
    const pieces = read?.pieces ?? [];
    const visibleLabel = renderedLabelText(pieces);
    const hiddenText = pieces.some((p) => isHiddenPiece(p) && p.kind === 'text' && !!p.text.trim());
    const labelFromContent = read?.fromContent ?? false;
    const lang = read?.lang || undefined;
    if (!detectLabelInName({ ...node, visibleLabel, hiddenText, labelFromContent, lang })) continue;
    // A name written for an AI is removed, not merged with the label (#205).
    const instruction = instructionRemovalFix(node.name);
    const suggested = instruction
      ? visibleLabel.replace(/\s+/g, ' ').trim()
      : suggestName(visibleLabel, node.name);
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
        fix: `${instruction ? `${instruction.fix} ` : ''}${labelInNameRule.fix} Suggested name: ${quote(suggested, 120)}.`,
        evidence: {
          axTree: axSnippet(model, node, [`name from ${node.nameSource}`]),
          data: {
            visibleLabel,
            accessibleName: node.name,
            suggestedName: suggested,
            ...(instruction ? { instruction: instruction.instruction } : {}),
          },
        },
      }),
    );
  }

  // at/template-text-left: headings, field labels and control names left as template text
  let leftovers = 0;
  for (const { node, objectId, selector } of await nodesWithSelector(
    cdp,
    model,
    (n) => !!detectTemplateTextLeft(n),
  )) {
    if (leftovers >= MAX_TEMPLATE_FINDINGS) break;
    const result = detectTemplateTextLeft(node);
    if (!result) continue;
    if (result.kind !== 'placeholder' && (await nameIsCode(cdp, objectId))) continue;
    leftovers++;
    const what =
      result.kind === 'token'
        ? 'a template variable the page never filled in'
        : result.kind === 'missing-value'
          ? "what the page's code prints for a value that is missing"
          : 'stand-in text left over from a template';
    const role = node.role === 'textbox' ? 'text field' : node.role;
    const message =
      result.place === 'heading'
        ? `This heading reads ${quote(node.name)}: ${what}, not words about its section. Screen reader users moving by heading hear ${quote(`heading, ${node.name}`)} and learn nothing about what the section holds.`
        : result.place === 'field'
          ? `This ${role}'s label is ${quote(node.name)}: ${what}. Nobody is told what to enter, and screen reader users hear only ${quote(node.name)}.`
          : `This ${role} is named ${quote(node.name)}: ${what}. Screen reader users hear ${quote(`${node.role}, ${node.name}`)} with nothing about what it does, and voice control users have no meaningful word to say.`;
    findings.push(
      atFinding(ctx, templateTextLeftRule, {
        selector,
        role: node.role,
        name: node.name,
        wcag: result.wcag,
        confidence: result.kind === 'placeholder' ? 0.7 : 0.8,
        message,
        evidence: {
          axTree: axSnippet(model, node, [`name from ${node.nameSource}`]),
          data: { kind: result.kind, place: result.place, text: node.name },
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
        multiselectable: t.getAttribute('aria-multiselectable') === 'true',
        tabs: Array.from(t.querySelectorAll('[role=tab]')).map((tab) => ({
          'aria-selected': tab.getAttribute('aria-selected'),
          'aria-expanded': tab.getAttribute('aria-expanded'),
        })),
      }))
      .filter((t) => t.tabs.length > 0),
  );
  for (const list of tablists.slice(0, MAX_PER_CHECK)) {
    const group: Attributes[] = list.tabs;
    const missing = detectStateMissing({ role: 'tab', attributes: group[0]!, group });
    if (!missing) continue;
    // Chrome guesses the focused tab is selected only while no tab carries aria-selected: that
    // guess tells the real screen reader check (confirm-actions.ts) a "selected" proves nothing.
    const implicitSelection = implicitTabSelection(group, list.multiselectable);
    findings.push(
      atFinding(ctx, stateMissingRule, {
        selector: list.selector,
        role: 'tablist',
        confidence: 0.9,
        message: implicitSelection
          ? `None of the ${group.length} tabs in this tablist has aria-selected, so nothing tells screen readers which tab is active. Outside keyboard focus every tab is announced as not selected, and Chrome's guess that the focused tab is selected follows focus, not the panel on screen, so nobody can tell which panel is showing.`
          : `None of the ${group.length} tabs in this tablist has aria-selected="true", so screen readers announce every tab as not selected and nobody can tell which panel is showing.`,
        evidence: {
          axTree: `tablist\n${group.map((g, i) => `  tab #${i + 1} (aria-selected=${g['aria-selected'] ?? 'absent'})`).join('\n')}`,
          data: { missing, implicitSelection },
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
