import type { Box } from './geometry.js';

/** The ARIA state attribute a widget shows (#194 item 2b). */
export type StateAttribute = 'aria-selected' | 'aria-checked' | 'aria-pressed' | 'aria-current';

/** An ARIA widget whose state is measured by `visual/state-indicator-contrast`. */
export interface StateWidget {
  id: number;
  selector: string;
  attribute: StateAttribute;
  /** What people call it, for messages: `tab`, `switch`, `toggle button`, `current link`... */
  kind: string;
  /** In its "on" state now (selected, checked, pressed, current). */
  on: boolean;
  /** A widget of the same kind in the same group, in the other state, to copy that state from. */
  peerId?: number;
  peerSelector?: string;
}

/** What `flip` did. */
export interface StateFlip {
  /** A computed style of the widget, its `::before`/`::after` or its descendants changed. */
  changed: boolean;
  /** The widget's look now matches its peer's (only with a peer). */
  matchesPeer: boolean;
  /** A gradient or image is drawn on the widget or inside it, before or after. */
  imagery: boolean;
}

export interface StateIndicatorProbe {
  /**
   * Up to `max` widgets with an ARIA state, one per group: tabs and options (`aria-selected`),
   * checkboxes, switches and radio buttons drawn with ARIA roles (`aria-checked`), toggle
   * buttons (`aria-pressed`) and current links (`aria-current`). Native inputs, custom elements,
   * disabled and hidden widgets, content in frames and widgets bigger than `MAX_BOX` are left
   * out. `found` counts every group that had a widget, for the cap.
   */
  candidates(max: number): { widgets: StateWidget[]; found: number };
  /**
   * Scrolls the widget into view and returns its viewport box and the part of the viewport where
   * it can be seen (cut by every ancestor that clips its overflow). Undefined when gone, or when
   * something else is drawn over the widget's center (a backdrop, a sticky bar), or over its
   * peer's center when that is on screen: its pixels are then not what people see of it.
   */
  view(id: number, peerId?: number): { box: Box; bounds: Box } | undefined;
  /** Blurs the element when focus is in it. True when it did. */
  blurIfFocused(id: number): boolean;
  focus(id: number): void;
  /**
   * Gives the widget its other state without events: the peer's state attribute value, its
   * `data-state`-style attributes and the class names that differ (when only a few do), or with
   * no peer the opposite `aria-checked`/`aria-pressed` value. Only CSS redraws it. `restore`
   * puts it back.
   */
  flip(id: number, peerId?: number): StateFlip;
  /** Puts back what `flip` changed. True when the widget's computed look is as it was. */
  restore(): boolean;
}

declare global {
  interface Window {
    /** Installed by `checkStateIndicatorContrast` (engine-visual) after `ensureProbe(page)`. */
    __ca11yStateIndicator: StateIndicatorProbe;
  }
}

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Requires `window.__clearA11y` (ensureHelpers) and `window.__ca11yComposed`
 * (installComposedTree), which `ensureProbe(page)` installs. Always installs a fresh copy, so a
 * copy the page defined under the same name is never used.
 */
export function installStateIndicatorProbe(): void {
  const H = window.__clearA11y as NonNullable<Window['__clearA11y']>;
  const C = window.__ca11yComposed;
  /** Widgets bigger than this (CSS px) are cards or rows, not indicators: left out. */
  const MAX_BOX = { width: 480, height: 160 };
  /** At most this many class names may differ between a widget and its peer to copy them. */
  const MAX_CLASS_DIFF = 4;
  /** Attributes design systems style states with, copied from the peer with the ARIA state. */
  const STATE_DATA = [
    'data-state',
    'data-selected',
    'data-active',
    'data-checked',
    'data-current',
    'data-pressed',
  ];
  const COLOR_PROPS = [
    'color',
    'background-color',
    'background-image',
    'border-top-color',
    'border-right-color',
    'border-bottom-color',
    'border-left-color',
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
    'border-top-style',
    'border-right-style',
    'border-bottom-style',
    'border-left-style',
    'outline-color',
    'outline-style',
    'outline-width',
    'box-shadow',
    'text-decoration-line',
    'text-decoration-color',
    'text-decoration-thickness',
    'font-weight',
    'font-style',
    'opacity',
    'filter',
    'fill',
    'stroke',
    'visibility',
    'display',
  ];
  const GEOMETRY_PROPS = [
    'left',
    'top',
    'right',
    'bottom',
    'width',
    'height',
    'transform',
    'translate',
    'scale',
    'rotate',
  ];
  const MAX_DESCENDANTS = 20;

  const ids = new WeakMap<Element, number>();
  const byId = new Map<number, Element>();
  let next = 1;
  const idOf = (el: Element): number => {
    let id = ids.get(el);
    if (id === undefined) {
      id = next++;
      ids.set(el, id);
      byId.set(id, el);
    }
    return id;
  };
  const selectorOf = (el: Element) => C.selector(el) ?? H.selector(el);

  const read = (cs: CSSStyleDeclaration, props: readonly string[]) =>
    props.map((p) => cs.getPropertyValue(p)).join('|');
  const hasText = (el: Element) => ((el as HTMLElement).innerText ?? '').trim() !== '';
  /**
   * The computed look of a widget without its text: colors, borders, shadows, fonts and positions
   * of the widget, its `::before`/`::after` and its first descendants. The widget's own size and
   * the size of descendants with text are left out, so two tabs with different labels compare
   * equal when they are drawn the same way.
   */
  const look = (el: Element): string => {
    const view = C.view(el);
    const part = (e: Element, own: boolean) => {
      const cs = view.getComputedStyle(e);
      const geometry = own || hasText(e) ? '' : read(cs, GEOMETRY_PROPS);
      const pseudo = (which: '::before' | '::after') => {
        const ps = view.getComputedStyle(e, which);
        const content = ps.getPropertyValue('content');
        if (content === 'none' || content === 'normal') return '-';
        return `${content}|${read(ps, COLOR_PROPS)}|${read(ps, GEOMETRY_PROPS)}`;
      };
      return `${read(cs, COLOR_PROPS)}#${geometry}#${pseudo('::before')}#${pseudo('::after')}`;
    };
    const parts = [part(el, true)];
    for (const d of Array.from(el.querySelectorAll('*')).slice(0, MAX_DESCENDANTS))
      parts.push(part(d, false));
    return parts.join('\n');
  };
  const imageryIn = (el: Element): boolean => {
    const view = C.view(el);
    const drawsImage = (cs: CSSStyleDeclaration) => {
      const bg = cs.getPropertyValue('background-image');
      return bg !== '' && bg !== 'none';
    };
    for (const e of [el, ...Array.from(el.querySelectorAll('*')).slice(0, MAX_DESCENDANTS)]) {
      if (e.matches('img, picture, canvas, video')) return true;
      if (drawsImage(view.getComputedStyle(e))) return true;
      if (drawsImage(view.getComputedStyle(e, '::before'))) return true;
      if (drawsImage(view.getComputedStyle(e, '::after'))) return true;
    }
    return false;
  };

  /** The widget's state attribute and whether it is on, or undefined when it has none we read. */
  const stateOf = (
    el: Element,
  ): { attribute: StateAttribute; on: boolean; kind: string } | undefined => {
    const role = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? '';
    if (role === 'tab' || role === 'option') {
      const v = el.getAttribute('aria-selected');
      return { attribute: 'aria-selected', on: v === 'true', kind: role };
    }
    if (
      role === 'checkbox' ||
      role === 'switch' ||
      role === 'radio' ||
      role === 'menuitemcheckbox' ||
      role === 'menuitemradio'
    ) {
      const v = el.getAttribute('aria-checked');
      if (v === 'mixed') return undefined;
      const kind =
        role === 'checkbox' || role === 'menuitemcheckbox'
          ? 'custom checkbox'
          : role === 'switch'
            ? 'switch'
            : 'custom radio button';
      return { attribute: 'aria-checked', on: v === 'true', kind };
    }
    const pressed = el.getAttribute('aria-pressed');
    if (pressed === 'true' || pressed === 'false')
      return { attribute: 'aria-pressed', on: pressed === 'true', kind: 'toggle button' };
    if (el.hasAttribute('aria-current')) {
      const v = el.getAttribute('aria-current');
      return { attribute: 'aria-current', on: v !== 'false' && v !== '', kind: 'current item' };
    }
    return undefined;
  };
  /**
   * The state of a possible peer for a widget with `attribute`: as `stateOf`, except that an
   * element with no `aria-current` at all is a peer of a current item, in its "off" state.
   */
  const peerState = (o: Element, attribute: StateAttribute) => {
    const s = stateOf(o);
    if (s) return s.attribute === attribute ? s : undefined;
    return attribute === 'aria-current' ? { attribute, on: false } : undefined;
  };
  const disabled = (el: Element) =>
    el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true;
  /**
   * The open modal, if any: a `<dialog>` shown with `showModal()`, or a shown `aria-modal="true"`
   * element. Content outside it is inert and dimmed by its backdrop. The same test as the visual
   * probe's `openModal` (this probe is installed on its own, so it can't share the closure).
   */
  const openModal = (): Element | null => {
    const native = document.querySelector('dialog:modal');
    if (native) return native;
    return (
      Array.from(document.querySelectorAll('[aria-modal="true"]')).find((m) => {
        const r = m.getBoundingClientRect();
        const cs = getComputedStyle(m);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      }) ?? null
    );
  };
  /**
   * Out of people's reach in this state: inert, hidden from assistive technology
   * (`aria-hidden="true"` on it or an ancestor), or outside the open modal (behind its backdrop).
   */
  const unreachable = (el: Element, modal: Element | null): boolean => {
    if (C.closest(el, '[inert], [aria-hidden="true"]')) return true;
    return !!modal && !C.contains(modal, el) && !C.contains(el, modal);
  };
  /**
   * The element hit at a viewport point, inside open shadow roots too (`elementFromPoint` on the
   * document stops at the host), as the visual probe's `deepHit`.
   */
  const deepHit = (x: number, y: number): Element | null => {
    let hit = document.elementFromPoint(x, y);
    for (let depth = 0; hit?.shadowRoot && depth < 32; depth++) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };
  /** The point hit at the element's center is the element or inside it (nothing covers it). */
  const onTop = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const hit = deepHit(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && C.contains(el, hit);
  };
  /** The element's center is inside the viewport. */
  const centerOnScreen = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    return (
      x >= 0 &&
      y >= 0 &&
      x < document.documentElement.clientWidth &&
      y < document.documentElement.clientHeight
    );
  };
  let modalNow: Element | null = null;
  const measurable = (el: Element): boolean => {
    if (el.ownerDocument !== document) return false; // In a frame: its pixels sit at an offset.
    if (el.localName.includes('-')) return false; // A custom element may react to its attributes.
    if (el.matches('input, select, textarea, option')) return false; // visual/state-change-contrast.
    if (disabled(el) || !H.isVisible(el)) return false;
    if (unreachable(el, modalNow)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 8 && r.height >= 8 && r.width <= MAX_BOX.width && r.height <= MAX_BOX.height;
  };
  /** The element the widget's peers share: its list, group or, failing that, a near ancestor. */
  const groupOf = (el: Element, attribute: StateAttribute): Element | null => {
    const container =
      attribute === 'aria-selected'
        ? '[role="tablist"], [role="listbox"]'
        : attribute === 'aria-current'
          ? 'nav, ul, ol, [role="list"], [role="menu"], [role="menubar"], [role="navigation"]'
          : '[role="radiogroup"], [role="group"], [role="toolbar"], [role="menu"], fieldset';
    const found = C.closest(el, container);
    if (found && found !== el) return found;
    // No such container: the nearest ancestor (up to four levels) with another widget like it.
    let a = C.parent(el);
    for (let depth = 0; a && depth < 4; depth++, a = C.parent(a)) {
      const same = Array.from(a.querySelectorAll(el.localName)).filter(
        (o) => o !== el && peerState(o, attribute) !== undefined,
      );
      if (same.length) return a;
    }
    return C.parent(el);
  };

  const candidates = (max: number): { widgets: StateWidget[]; found: number } => {
    const widgets: StateWidget[] = [];
    const groups = new Set<Element>();
    let found = 0;
    modalNow = openModal();
    for (const el of C.elements()) {
      const state = stateOf(el);
      if (!state || !measurable(el)) continue;
      const group = groupOf(el, state.attribute);
      if (!group) continue;
      const peers = Array.from(group.querySelectorAll(el.localName)).filter((o) => {
        if (o === el) return false;
        const s = peerState(o, state.attribute);
        return s !== undefined && s.on !== state.on && measurable(o);
      });
      // In a group with both states, the "on" widget is measured against an "off" peer. A lone
      // switch, checkbox or toggle button is flipped on its own; a lone tab or current link isn't.
      if (!state.on && peers.length) continue;
      if (
        !peers.length &&
        (state.attribute === 'aria-selected' || state.attribute === 'aria-current')
      )
        continue;
      if (groups.has(group)) continue;
      groups.add(group);
      found++;
      if (widgets.length >= max) continue;
      const peer = peers[0];
      widgets.push({
        id: idOf(el),
        selector: selectorOf(el),
        attribute: state.attribute,
        kind: state.kind,
        on: state.on,
        ...(peer ? { peerId: idOf(peer), peerSelector: selectorOf(peer) } : {}),
      });
    }
    return { widgets, found };
  };

  const view = (id: number, peerId?: number): { box: Box; bounds: Box } | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const modal = openModal();
    if (unreachable(el, modal) || !onTop(el)) return undefined;
    const peer = peerId === undefined ? undefined : byId.get(peerId);
    if (peer && (unreachable(peer, modal) || (centerOnScreen(peer) && !onTop(peer))))
      return undefined;
    const r = el.getBoundingClientRect();
    let left = 0;
    let top = 0;
    let right = document.documentElement.clientWidth;
    let bottom = document.documentElement.clientHeight;
    for (let a = C.parent(el); a && a !== document.documentElement; a = C.parent(a)) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const ar = a.getBoundingClientRect();
        const x = ar.left + a.clientLeft;
        const y = ar.top + a.clientTop;
        left = Math.max(left, x);
        top = Math.max(top, y);
        right = Math.min(right, x + a.clientWidth);
        bottom = Math.min(bottom, y + a.clientHeight);
      }
      if (cs.position === 'fixed') break;
    }
    return {
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
      bounds: {
        x: left,
        y: top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      },
    };
  };

  const blurIfFocused = (id: number): boolean => {
    const el = byId.get(id);
    const active = H.deepActive();
    if (!el || !active || !C.contains(el, active)) return false;
    (active as HTMLElement).blur?.();
    return true;
  };
  const focus = (id: number) => (byId.get(id) as HTMLElement | undefined)?.focus?.();

  let undo:
    | {
        el: Element;
        attrs: Array<[string, string | null]>;
        /** Every attribute in its order, so one taken off and put back takes its place again. */
        order: Array<[string, string]>;
        look: string;
      }
    | undefined;
  const setAttr = (el: Element, name: string, value: string | null) => {
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  };
  const restore = (): boolean => {
    const u = undo;
    undo = undefined;
    if (!u) return true;
    for (const [name, value] of u.attrs) setAttr(u.el, name, value);
    const names = Array.from(u.el.attributes).map((a) => a.name);
    let i = 0;
    while (i < u.order.length && names[i] === u.order[i]?.[0]) i++;
    if (i < u.order.length || names.length !== u.order.length)
      for (const [name, value] of u.order.slice(i)) {
        u.el.removeAttribute(name);
        u.el.setAttribute(name, value);
      }
    return look(u.el) === u.look;
  };
  const flip = (id: number, peerId?: number): StateFlip => {
    restore();
    const el = byId.get(id);
    const none: StateFlip = { changed: false, matchesPeer: false, imagery: false };
    const state = el && stateOf(el);
    if (!el || !state) return none;
    const peer = peerId === undefined ? undefined : byId.get(peerId);
    const before = look(el);
    const imageryBefore = imageryIn(el);
    const target = new Map<string, string | null>();
    if (peer) {
      target.set(state.attribute, peer.getAttribute(state.attribute));
      for (const name of STATE_DATA) target.set(name, peer.getAttribute(name));
      const mine = new Set(Array.from(el.classList));
      const theirs = new Set(Array.from(peer.classList));
      const drop = [...mine].filter((c) => !theirs.has(c));
      const add = [...theirs].filter((c) => !mine.has(c));
      if (drop.length + add.length <= MAX_CLASS_DIFF && drop.length + add.length > 0)
        target.set('class', [...[...mine].filter((c) => theirs.has(c)), ...add].join(' '));
    } else {
      if (state.attribute !== 'aria-checked' && state.attribute !== 'aria-pressed') return none;
      target.set(state.attribute, state.on ? 'false' : 'true');
    }
    const order = Array.from(el.attributes).map((a): [string, string] => [a.name, a.value]);
    const attrs: Array<[string, string | null]> = [];
    for (const [name, value] of target) {
      const was = el.getAttribute(name);
      if (was === value) continue;
      attrs.push([name, was]);
      setAttr(el, name, value);
    }
    undo = { el, attrs, order, look: before };
    const after = look(el);
    return {
      changed: after !== before,
      matchesPeer: !!peer && after === look(peer),
      imagery: imageryBefore || imageryIn(el),
    };
  };

  const probe: StateIndicatorProbe = { candidates, view, blurIfFocused, focus, flip, restore };
  Object.defineProperty(window, '__ca11yStateIndicator', {
    value: probe,
    configurable: true,
    writable: false,
  });
}
