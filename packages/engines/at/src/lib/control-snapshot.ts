import {
  isHiddenPiece,
  isIconPiece,
  renderedLabelText,
  type LabelPiece,
  type Page,
} from '@clear-a11y/browser';
import type { Cdp } from './cdp.js';

/** State attributes a control can expose, read as written (null when absent). */
export const STATE_ATTRS = [
  'aria-pressed',
  'aria-checked',
  'aria-expanded',
  'aria-selected',
  'aria-current',
] as const;
export type StateAttr = (typeof STATE_ATTRS)[number];

/** What the page tells us about a control at one moment (read in the page). */
export interface RawControlRead {
  /** Signature of the drawn look: computed styles of the control, its parts and pseudo-elements, and where its parts sit. */
  look: string;
  /** Signature of its visible icons: images, SVG shapes, CSS background images and generated content. */
  icon: string;
  /** Its text as drawn (`labelPieces`). */
  pieces: LabelPiece[];
  state: Record<StateAttr, string | null>;
  /** Signature of the page's root elements: classes, data attributes, colours. */
  page: string;
}

/** A control at one moment, as the toggle and name checks compare it. */
export interface ControlSnapshot {
  look: string;
  /** Two reads a moment apart agreed. */
  stable: boolean;
  /** Visible text. */
  text: string;
  icon: string;
  /** Accessible name from the browser's accessibility tree. */
  name: string;
  state: Record<StateAttr, string | null>;
  /**
   * Every state attribute present and every state the browser exposes, as one string
   * (`aria-pressed=true ax:pressed=true`). A popover invoker has no attribute but an exposed
   * `expanded` state.
   */
  stateText: string;
  page: string;
}

/**
 * Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope.
 * Takes focus off the control first, so a focus ring is never part of the look, and waits for
 * finite animations and transitions on it to end (at most a second).
 */
export async function readControl(selector: string): Promise<RawControlRead | null> {
  const h = window.__clearA11y!;
  const el = h.query(selector);
  if (!el || !document.body) return null;
  const active = document.activeElement;
  if (active instanceof HTMLElement && (active === el || el.contains(active))) active.blur();
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  const finite = el.getAnimations({ subtree: true }).filter((a) => {
    const end = a.effect?.getComputedTiming().endTime;
    return a.playState === 'running' && typeof end === 'number' && Number.isFinite(end);
  });
  if (finite.length) {
    await Promise.race([
      Promise.all(finite.map((a) => a.finished.catch(() => undefined))),
      new Promise<void>((r) => setTimeout(r, 1_000)),
    ]);
  }
  const PROPS = [
    'color',
    'background-color',
    'background-image',
    'border-top-color',
    'border-right-color',
    'border-bottom-color',
    'border-left-color',
    'border-top-width',
    'box-shadow',
    'opacity',
    'transform',
    'translate',
    'left',
    'top',
    'visibility',
    'display',
    'fill',
    'stroke',
    'text-decoration-line',
    'font-weight',
    'filter',
  ];
  const hash = (s: string) => {
    let x = 0;
    for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0;
    return `${s.length}:${x >>> 0}`;
  };
  const shown = (n: Element) => {
    if (!n.getClientRects().length) return false;
    const s = getComputedStyle(n);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  const nodes = [el, ...Array.from(el.querySelectorAll('*')).slice(0, 40)];
  // Sizes of the parts, not where the control sits: a layout change around it is not its look.
  const look: string[] = [];
  const icon: string[] = [];
  for (const n of nodes) {
    const html = n.namespaceURI === 'http://www.w3.org/1999/xhtml';
    for (const pseudo of html ? [null, '::before', '::after'] : [null]) {
      const s = getComputedStyle(n, pseudo);
      if (pseudo && (s.content === 'none' || s.content === 'normal')) continue;
      look.push(PROPS.map((p) => s.getPropertyValue(p)).join('|'));
      if (pseudo) {
        look.push(s.content);
        if (s.content !== '""' || s.backgroundImage !== 'none')
          icon.push(`${pseudo}:${s.content}:${s.backgroundImage}`);
      }
    }
    if (n !== el) {
      const r = n.getBoundingClientRect();
      look.push(`${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    if (!shown(n)) continue;
    const tag = n.tagName.toLowerCase();
    if (tag === 'img') icon.push(`img:${(n as HTMLImageElement).currentSrc}`);
    else if (tag === 'svg') {
      const uses = Array.from(n.querySelectorAll('use'))
        .map((u) => u.getAttribute('href') ?? u.getAttribute('xlink:href') ?? '')
        .join(',');
      const shapes = Array.from(n.querySelectorAll('path, circle, rect, line, polyline, polygon'))
        .filter((p) => getComputedStyle(p).display !== 'none')
        .map((p) => p.getAttribute('d') ?? p.getAttribute('points') ?? p.outerHTML)
        .join(';');
      icon.push(`svg:${uses}:${hash(shapes)}`);
    } else if (n !== el && getComputedStyle(n).backgroundImage !== 'none' && !n.textContent?.trim())
      icon.push(`bg:${getComputedStyle(n).backgroundImage}`);
  }
  const state = {} as RawControlRead['state'];
  for (const a of [
    'aria-pressed',
    'aria-checked',
    'aria-expanded',
    'aria-selected',
    'aria-current',
  ] as const)
    state[a] = el.getAttribute(a);
  const root = document.documentElement;
  const attrs = (e: Element) =>
    e
      .getAttributeNames()
      .filter((n) => n === 'class' || n.startsWith('data-') || n === 'style')
      .map((n) => `${n}=${e.getAttribute(n)}`)
      .join(' ');
  const bodyStyle = getComputedStyle(document.body);
  return {
    look: hash(look.join(';')),
    icon: icon.join('|'),
    pieces: h.labelPieces(el, { whenShown: true }),
    state,
    page: [attrs(root), attrs(document.body), bodyStyle.backgroundColor, bodyStyle.color].join('#'),
  };
}

/** Pure: the state attributes present, as one string. */
export function stateText(state: Record<string, string | null>): string {
  return Object.entries(state)
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `${k}=${String(v).trim().toLowerCase()}`)
    .join(' ');
}

/** Pure: the snapshot of a control from two reads a moment apart and its accessibility node. */
export function toSnapshot(
  first: RawControlRead,
  second: RawControlRead,
  ax: { name: string; states?: Record<string, string> },
): ControlSnapshot {
  const iconWords = second.pieces
    .filter((p) => !isHiddenPiece(p) && isIconPiece(p))
    .map((p) => (p.kind === 'text' ? p.text.trim() : ''))
    .join(' ');
  return {
    look: `${second.look}#${second.icon}`,
    stable: first.look === second.look && first.icon === second.icon,
    text: renderedLabelText(second.pieces),
    icon: [second.icon, iconWords && `font:${iconWords}`].filter(Boolean).join('|'),
    name: ax.name,
    state: second.state,
    stateText: [
      stateText(second.state),
      ...Object.entries(ax.states ?? {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `ax:${k}=${v}`),
    ]
      .filter(Boolean)
      .join(' '),
    page: second.page,
  };
}

/** Pure: the control looks, reads or is exposed differently in `b` than in `a`. */
export function controlChanged(a: ControlSnapshot, b: ControlSnapshot): boolean {
  return a.look !== b.look || a.text !== b.text || a.name !== b.name || a.stateText !== b.stateText;
}

/**
 * Reads a control with the pointer moved away (no hover style) and focus taken off it (no focus
 * ring), plus its accessible name from the accessibility tree. `confirm` reads it a second time,
 * 120 ms later, to mark a control that is still animating as unstable: `'always'`, or only when
 * the first read looks different from the given earlier snapshot. Undefined when the control is
 * gone or can't be read.
 */
export async function snapshotControl(
  page: Page,
  cdp: Cdp,
  selector: string,
  confirm?: ControlSnapshot | 'always',
): Promise<ControlSnapshot | undefined> {
  try {
    await page.mouse.move(0, 0);
    const first = await page.evaluate(readControl, selector);
    if (!first) return undefined;
    let second = first;
    if (confirm === 'always' || (confirm && `${first.look}#${first.icon}` !== confirm.look)) {
      await page.waitForTimeout(120);
      const again = await page.evaluate(readControl, selector);
      if (!again) return undefined;
      second = again;
    }
    const ax = await cdp.axNodeOf(selector);
    if (!ax) return undefined;
    return toSnapshot(first, second, ax);
  } catch {
    return undefined;
  }
}
