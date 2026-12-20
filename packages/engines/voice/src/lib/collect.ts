import {
  ensureHelpers,
  getCdpSession,
  renderedLabelText,
  type CDPSession,
  type LabelPiece,
  type Page,
} from '@clear-a11y/browser';
import { isActionableRole } from './speech.js';
import type { ClickableInfo, LabelSource, VoiceControl } from './types.js';

const GROUP = 'clear-a11y-voice';

/** Event types that make an element act like a mouse control. */
const CLICK_EVENTS = new Set(['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup']);

/** The subset of a CDP `Accessibility.AXNode` we read. */
interface RawAxNode {
  nodeId: string;
  ignored: boolean;
  role?: { value?: unknown };
  name?: { value?: unknown };
  backendDOMNodeId?: number;
}

export interface AxEntry {
  role: string;
  name: string;
  ignored: boolean;
}

const str = (v: { value?: unknown } | undefined) =>
  v?.value === undefined || v.value === null ? '' : String(v.value);

/** Maps raw CDP nodes by DOM backend node id (first node per DOM node wins). */
export function mapAxNodes(raw: readonly RawAxNode[]): Map<number, AxEntry> {
  const out = new Map<number, AxEntry>();
  for (const r of raw) {
    if (r.backendDOMNodeId === undefined || out.has(r.backendDOMNodeId)) continue;
    out.set(r.backendDOMNodeId, {
      role: str(r.role) || 'none',
      name: str(r.name).replace(/\s+/g, ' ').trim(),
      ignored: r.ignored,
    });
  }
  return out;
}

export interface ControlFacts {
  selector: string;
  visible: boolean;
  visibleLabel: string;
  labelSource: LabelSource;
  href: string;
  tag: string;
}

/** A place the visible label of a control may come from, with its rendered text. */
export interface LabelCandidate {
  source: Exclude<LabelSource, 'none'>;
  pieces: LabelPiece[];
}

/** What `controlFacts` reads in the page: the label candidates, in the order they win. */
export interface RawControlFacts extends Omit<ControlFacts, 'visibleLabel' | 'labelSource'> {
  candidates: LabelCandidate[];
}

/** Longest text beside a field that we take as its label when it isn't a <label>. */
const MAX_ADJACENT_CHARS = 60;
const MAX_ADJACENT_WORDS = 8;

/**
 * The label a sighted user reads for a control: the first candidate with rendered text (text
 * clipped away and icon-font words left out, see `renderedLabelText`). Text beside a field
 * counts only when it is short enough to be a label. Pure.
 */
export function pickVisibleLabel(candidates: readonly LabelCandidate[]): {
  visibleLabel: string;
  labelSource: LabelSource;
} {
  for (const c of candidates) {
    const text = renderedLabelText(c.pieces);
    if (!text) continue;
    if (
      c.source === 'adjacent' &&
      (text.length > MAX_ADJACENT_CHARS || text.split(/\s+/).length > MAX_ADJACENT_WORDS)
    )
      continue;
    return { visibleLabel: text, labelSource: c.source };
  }
  return { visibleLabel: '', labelSource: 'none' };
}

/** Resolves the label of in-page facts (see `pickVisibleLabel`). */
export function toControlFacts(raw: RawControlFacts): ControlFacts {
  const { candidates, ...rest } = raw;
  return { ...rest, ...pickVisibleLabel(candidates) };
}

/**
 * Runs in the page with `this` bound to a control: where its label may come from, with the
 * rendered text of each (`labelPieces`). Self-contained (it is serialized), so no imports and no
 * closures over module scope.
 */
function controlFacts(this: Element): RawControlFacts | null {
  const h = window.__clearA11y;
  if (!h) return null;
  // The browser's own parts of native controls (the buttons of <video controls>, the fields and
  // picker button of a date input) live in a shadow root the page doesn't own; they aren't the
  // page's barriers (#93).
  if (h.inUserAgentShadow(this)) return null;
  const el = this as HTMLElement & {
    labels?: NodeListOf<HTMLLabelElement> | null;
    placeholder?: string;
    value?: string;
  };
  const shown = (e: Element) => h.isVisible(e);
  const valueText = (text: string | null | undefined): LabelPiece[] =>
    text ? [{ kind: 'text', from: 'value', text }] : [];
  const piecesOf = (els: Element[]): LabelPiece[] => {
    const out: LabelPiece[] = [];
    for (const e of els) {
      if (out.length) out.push({ kind: 'break' });
      out.push(...h.labelPieces(e));
    }
    return out;
  };
  const candidates: LabelCandidate[] = [];
  const facts = (): RawControlFacts => ({
    selector: h.selector(el),
    visible: shown(el),
    candidates,
    href: (el as HTMLAnchorElement).href ?? '',
    tag: el.tagName.toLowerCase(),
  });
  if (el.matches('input[type=submit], input[type=button], input[type=reset]')) {
    candidates.push({ source: 'content', pieces: valueText(el.value) });
    return facts();
  }
  // Fields and composite widgets are named by a label, not by their content (a listbox's
  // content is its options).
  const isField = el.matches(
    'input:not([type=image]), textarea, select, [role=listbox], [role=combobox], [role=textbox], [role=searchbox], [role=slider], [role=spinbutton], [role=tree], [role=grid], [role=treegrid], [role=menu], [role=menubar], [role=tablist], [role=radiogroup]',
  );
  if (!isField) {
    candidates.push({ source: 'content', pieces: h.labelPieces(el, { whenShown: true }) });
    return facts();
  }

  if (el.labels && el.labels.length > 0) {
    candidates.push({ source: 'label', pieces: piecesOf(Array.from(el.labels).filter(shown)) });
  }
  const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  const referenced = ids
    .map((id) => document.getElementById(id))
    .filter((e): e is HTMLElement => !!e && shown(e));
  if (referenced.length) candidates.push({ source: 'labelledby', pieces: piecesOf(referenced) });

  // A label that isn't a <label>: the field's wrapper holds only the field and one short text.
  const parent = el.parentElement;
  if (parent) {
    const parts = Array.from(parent.childNodes).filter(
      (n) =>
        n === el ||
        (n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '') ||
        (n.nodeType === Node.ELEMENT_NODE && shown(n as Element)),
    );
    const other = parts.filter((n) => n !== el);
    if (parts.includes(el) && other.length === 1) {
      const o = other[0]!;
      const holdsControls =
        o.nodeType === Node.ELEMENT_NODE &&
        ((o as Element).matches('a, button, input, select, textarea, [tabindex], [role]') ||
          (o as Element).querySelector('a, button, input, select, textarea, [tabindex]') !== null);
      if (!holdsControls) {
        candidates.push({
          source: 'adjacent',
          pieces:
            o.nodeType === Node.ELEMENT_NODE
              ? h.labelPieces(o as Element)
              : [{ kind: 'text', from: 'node', text: o.textContent ?? '' }],
        });
      }
    }
  }
  if (el.placeholder && !el.value)
    candidates.push({ source: 'placeholder', pieces: valueText(el.placeholder) });
  return facts();
}

interface ClickableFacts {
  selector: string;
  visibleText: string;
  onclick: boolean;
  focusable: boolean;
  pointer: boolean;
  tag: string;
}

/** Runs in the page with `this` bound to a clickable candidate. Self-contained. */
function clickableFacts(this: Element): ClickableFacts | null {
  const h = window.__clearA11y;
  if (!h) return null;
  const el = this as HTMLElement;
  return {
    selector: h.selector(el),
    visibleText: (el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
    onclick: el.hasAttribute('onclick') || typeof el.onclick === 'function',
    focusable: el.hasAttribute('tabindex') && el.tabIndex >= 0,
    pointer: getComputedStyle(el).cursor === 'pointer',
    tag: el.tagName.toLowerCase(),
  };
}

/**
 * Runs in the page with `this` bound to an element: true when it may act like a control without
 * being one. Skips native and ARIA controls, labels, their contents, wrappers around controls,
 * elements hidden from view and large overlays (a dialog backdrop that closes on click is a
 * shortcut, not the only way). Self-contained.
 */
function isCandidate(this: Element): boolean {
  const check = (el: Element): boolean => {
    const h = window.__clearA11y;
    if (!h || !el.isConnected || el === document.body || el === document.documentElement)
      return false;
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false;
    const CONTROL =
      'a[href], area[href], button, input, select, textarea, summary, label, iframe, video, audio, [contenteditable=""], [contenteditable="true"], [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=treeitem], [role=gridcell], [role=row], [role=slider], [role=spinbutton], [role=combobox], [role=textbox], [role=searchbox]';
    if (el.closest(CONTROL) || el.querySelector(CONTROL)) return false;
    if (!h.isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.width * r.height <= innerWidth * innerHeight * 0.5;
  };
  return check(this);
}

/**
 * In-page expression: the topmost element of each pointer-cursor region, anything with onclick,
 * and anything given a Tab stop with tabindex, when `isCandidate` keeps it.
 */
const CANDIDATES = (max: number) => `(() => {
  const isCandidate = ${isCandidate.toString()};
  const pointer = (e) => getComputedStyle(e).cursor === 'pointer';
  const out = [];
  for (const el of Array.from(document.body ? document.body.querySelectorAll('*') : [])) {
    if (out.length >= ${max}) break;
    const onclick = el.hasAttribute('onclick') || typeof el.onclick === 'function';
    const tab = el.hasAttribute('tabindex') && el.tabIndex >= 0;
    const top = pointer(el) && !(el.parentElement && pointer(el.parentElement));
    if ((onclick || tab || top) && isCandidate.call(el)) out.push(el);
  }
  return out;
})()`;

/** Thin CDP wrapper over one session. */
class Cdp {
  private constructor(private readonly session: CDPSession) {}

  static async open(page: Page): Promise<Cdp> {
    const session = await getCdpSession(page);
    await session.send('DOM.enable');
    await session.send('DOM.getDocument', { depth: 0 });
    return new Cdp(session);
  }

  async axNodes(): Promise<Map<number, AxEntry>> {
    const { nodes } = await this.session.send('Accessibility.getFullAXTree');
    return mapAxNodes(nodes as unknown as RawAxNode[]);
  }

  async resolve(backendNodeId: number): Promise<string | undefined> {
    try {
      const { object } = await this.session.send('DOM.resolveNode', {
        backendNodeId,
        objectGroup: GROUP,
      });
      return object.objectId;
    } catch {
      return undefined;
    }
  }

  async call<T>(objectId: string, fn: (this: Element) => T): Promise<T | undefined> {
    try {
      const { result } = await this.session.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: fn.toString(),
        returnByValue: true,
      });
      return result.value as T;
    } catch {
      return undefined;
    }
  }

  /** Backend ids of elements with a click-like listener of their own (not window/document/body). */
  async listenerTargets(): Promise<Set<number>> {
    const out = new Set<number>();
    try {
      const { result } = await this.session.send('Runtime.evaluate', {
        expression: 'document',
        objectGroup: GROUP,
      });
      if (!result.objectId) return out;
      const { listeners } = await this.session.send('DOMDebugger.getEventListeners', {
        objectId: result.objectId,
        depth: -1,
        pierce: true,
      });
      for (const l of listeners) {
        if (CLICK_EVENTS.has(l.type) && l.backendNodeId !== undefined) out.add(l.backendNodeId);
      }
    } catch {
      // Listener discovery is best effort.
    }
    return out;
  }

  async elements(expression: string): Promise<number[]> {
    const { result } = await this.session.send('Runtime.evaluate', {
      expression,
      objectGroup: GROUP,
    });
    if (!result.objectId) return [];
    const { result: props } = await this.session.send('Runtime.getProperties', {
      objectId: result.objectId,
      ownProperties: true,
    });
    const out: number[] = [];
    for (const p of props) {
      if (!/^\d+$/.test(p.name) || !p.value?.objectId) continue;
      const { node } = await this.session.send('DOM.describeNode', { objectId: p.value.objectId });
      out.push(node.backendNodeId);
    }
    return out;
  }

  async close(): Promise<void> {
    await this.session
      .send('Runtime.releaseObjectGroup', { objectGroup: GROUP })
      .catch(() => undefined);
    await this.session.detach().catch(() => undefined);
  }
}

export interface VoiceView {
  /** Visible actionable controls in document order: what "show numbers" would number. */
  controls: VoiceControl[];
  /** Elements that act like controls but may not be exposed as one. */
  clickables: ClickableInfo[];
  /** `maxControls` stopped the control read: actionable entries after the limit went unread. */
  truncated: boolean;
}

/**
 * Reads the visible actionable controls among `ax` in order, up to `maxControls`. `factsOf`
 * returns the in-page facts of one DOM node (undefined or null when it can't be read).
 * `truncated` is true when the limit left an actionable, exposed entry unread (it may be a
 * visible control; reading its facts to find out would cost a round trip, so it counts). A read
 * that exactly fills `maxControls` with nothing actionable after it is not truncated (ADR 0026,
 * decision 51). Exported for tests.
 */
export async function readControls(
  ax: ReadonlyMap<number, AxEntry>,
  maxControls: number,
  factsOf: (backendNodeId: number) => Promise<ControlFacts | null | undefined>,
): Promise<{ controls: VoiceControl[]; truncated: boolean }> {
  const controls: VoiceControl[] = [];
  let truncated = false;
  for (const [backendNodeId, node] of ax) {
    if (node.ignored || !isActionableRole(node.role)) continue;
    if (controls.length >= maxControls) {
      truncated = true;
      break;
    }
    const f = await factsOf(backendNodeId);
    if (!f || !f.visible || !f.selector) continue;
    controls.push({
      selector: f.selector,
      role: node.role,
      name: node.name,
      visibleLabel: f.visibleLabel,
      labelSource: f.labelSource,
      ...(f.href ? { href: f.href } : {}),
      tag: f.tag,
    });
  }
  return { controls, truncated };
}

/**
 * Reads the page the way voice software does: the actionable nodes of the accessibility tree,
 * with the label a sighted user reads for each, plus elements that act like controls.
 */
export async function collectVoiceView(
  page: Page,
  limits: { maxControls: number; maxClickables: number },
): Promise<VoiceView> {
  await ensureHelpers(page);
  const cdp = await Cdp.open(page);
  try {
    const ax = await cdp.axNodes();
    const { controls, truncated } = await readControls(ax, limits.maxControls, async (id) => {
      const objectId = await cdp.resolve(id);
      const raw = objectId ? await cdp.call(objectId, controlFacts) : undefined;
      return raw ? toControlFacts(raw) : raw;
    });

    const listened = await cdp.listenerTargets();
    const candidates = new Set(await cdp.elements(CANDIDATES(limits.maxClickables * 2)));
    const clickables: ClickableInfo[] = [];
    for (const id of new Set([...candidates, ...listened])) {
      if (clickables.length >= limits.maxClickables) break;
      const objectId = await cdp.resolve(id);
      if (!objectId) continue;
      // A listener target found only by the listener sweep must pass the same filter.
      if (!candidates.has(id) && !(await cdp.call(objectId, isCandidate))) continue;
      const f = await cdp.call(objectId, clickableFacts);
      if (!f || !f.selector) continue;
      const node = ax.get(id);
      clickables.push({
        selector: f.selector,
        axRole: node?.role ?? 'none',
        ignored: node?.ignored ?? true,
        name: node?.name ?? '',
        visibleText: f.visibleText,
        ownListener: listened.has(id),
        onclick: f.onclick,
        focusable: f.focusable,
        pointer: f.pointer,
        tag: f.tag,
      });
    }
    return { controls, clickables, truncated };
  } finally {
    await cdp.close();
  }
}
