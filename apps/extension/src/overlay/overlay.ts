import type { FocusStop } from '@clear-a11y/core';
import { badgePosition, layoutStops, type Box } from './layout.js';

type Result = { ok: true } | { ok: false; message: string };

interface OverlayApi {
  highlight(selector: string, label: string): Result;
  focusPath(stops: FocusStop[]): Result;
  clear(): Result;
}

const NOT_FOUND = 'Element not found on the page now. It may be in a state that is closed.';
const NO_STOPS = 'None of the focus stops are on the page now.';
const BLUE = '#1d4ed8';
const RED = '#b91c1c';
const SVG_NS = 'http://www.w3.org/2000/svg';

let host: HTMLElement | undefined;

function mount(): ShadowRoot {
  clear();
  const el = document.createElement('div');
  el.setAttribute('data-clear-a11y-overlay', '');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText =
    'position:absolute;top:0;left:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:2147483647;';
  const shadow = el.attachShadow({ mode: 'closed' });
  document.documentElement.appendChild(el);
  host = el;
  return shadow;
}

function clear(): Result {
  host?.remove();
  host = undefined;
  return { ok: true };
}

function docBox(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
}

function query(selector: string): Element | null {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

function resolveBox(selector: string): Box | undefined {
  const el = query(selector);
  return el ? docBox(el) : undefined;
}

function badge(text: string, pos: { x: number; y: number }, color: string): HTMLElement {
  const b = document.createElement('div');
  b.textContent = text;
  const shift = pos.y < 20 ? 'translate(-2px,0)' : 'translate(-2px,-100%)';
  b.style.cssText =
    `position:absolute;left:${pos.x}px;top:${pos.y}px;transform:${shift};` +
    `background:${color};color:#fff;font:700 12px/1.2 system-ui,sans-serif;padding:2px 6px;` +
    'border-radius:3px;box-shadow:0 0 0 2px #fff;max-width:320px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  return b;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

function highlight(selector: string, label: string): Result {
  const el = query(selector);
  if (!el) return { ok: false, message: NOT_FOUND };
  const r = el.getBoundingClientRect();
  const offscreen = r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth;
  if (offscreen) el.scrollIntoView({ block: 'center', behavior: 'instant' });
  const box = docBox(el);
  const shadow = mount();
  const ring = document.createElement('div');
  ring.style.cssText =
    `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;` +
    `box-sizing:border-box;outline:3px solid ${BLUE};outline-offset:2px;box-shadow:0 0 0 5px #fff;`;
  shadow.append(ring, badge(label, badgePosition(box), BLUE));
  return { ok: true };
}

function focusPath(stops: FocusStop[]): Result {
  const layout = layoutStops(stops, resolveBox);
  if (layout.stops.length === 0) {
    clear();
    return { ok: false, message: NO_STOPS };
  }
  const shadow = mount();
  const width = Math.max(document.documentElement.scrollWidth, ...layout.stops.map((s) => s.box.x + s.box.width + 20));
  const height = Math.max(
    document.documentElement.scrollHeight,
    ...layout.stops.map((s) => s.box.y + s.box.height + 20),
  );
  const canvas = svg('svg', { width: String(width), height: String(height), 'aria-hidden': 'true' });
  canvas.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;';
  for (const seg of layout.segments) {
    const base = {
      x1: String(seg.from.x),
      y1: String(seg.from.y),
      x2: String(seg.to.x),
      y2: String(seg.to.y),
      fill: 'none',
      'stroke-linecap': 'round',
    };
    const dash: Record<string, string> = seg.backward ? { 'stroke-dasharray': '8 6' } : {};
    canvas.appendChild(svg('line', { ...base, ...dash, stroke: '#fff', 'stroke-width': '6' }));
    canvas.appendChild(svg('line', { ...base, ...dash, stroke: seg.backward ? RED : BLUE, 'stroke-width': '2' }));
  }
  for (const stop of layout.stops) {
    const color = stop.backward ? RED : BLUE;
    const cx = String(stop.box.x + stop.box.width / 2);
    const cy = String(stop.box.y + stop.box.height / 2);
    canvas.appendChild(svg('circle', { cx, cy, r: '12', fill: color, stroke: '#fff', 'stroke-width': '2' }));
    const t = svg('text', {
      x: cx,
      y: cy,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      fill: '#fff',
      'font-size': '12',
      'font-weight': '700',
      'font-family': 'system-ui,sans-serif',
    });
    t.textContent = stop.label;
    canvas.appendChild(t);
  }
  shadow.appendChild(canvas);
  return { ok: true };
}

const g = globalThis as { __clearA11yOverlay?: OverlayApi };
if (!g.__clearA11yOverlay) {
  g.__clearA11yOverlay = { highlight, focusPath, clear };
}
