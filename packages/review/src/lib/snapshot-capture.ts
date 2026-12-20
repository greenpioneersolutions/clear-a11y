import type { ElementSnapshot, SnapshotElement, SnapshotNode } from './snapshot.js';

/**
 * Runs in the page (Playwright `elementHandle.evaluate`), so it must not use anything outside its
 * own body. Copies the marked element and its nearest meaningful ancestor (a landmark, form, list,
 * table or anything with a role; else the parent) with the computed styles that matter. The copy is
 * raw page content: the caller sanitizes it in Node (sanitizeSnapshot) before saving it.
 */
export function captureElementSnapshot(target: Element, maxElements: number): ElementSnapshot {
  const MEANINGFUL =
    'form,fieldset,table,ul,ol,dl,nav,header,footer,main,aside,section,article,dialog,details,figure,[role]';
  const INHERITED = [
    'color',
    'font-family',
    'font-size',
    'font-style',
    'font-weight',
    'letter-spacing',
    'line-height',
    'text-align',
    'text-transform',
    'visibility',
    'white-space',
    'word-spacing',
    'cursor',
  ];
  const OWN = [
    'display',
    'position',
    'top',
    'right',
    'bottom',
    'left',
    'z-index',
    'float',
    'flex-direction',
    'flex-wrap',
    'justify-content',
    'align-items',
    'gap',
    'grid-template-columns',
    'max-width',
    'min-width',
    'max-height',
    'min-height',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
    'border-top-style',
    'border-right-style',
    'border-bottom-style',
    'border-left-style',
    'border-top-color',
    'border-right-color',
    'border-bottom-color',
    'border-left-color',
    'border-radius',
    'background-color',
    'opacity',
    'overflow-x',
    'overflow-y',
    'text-decoration-line',
    'text-overflow',
    'outline-style',
    'outline-width',
    'outline-color',
    'outline-offset',
    'box-shadow',
    'transform',
    'clip',
    'clip-path',
    'pointer-events',
  ];
  const SIZED = new Set([
    'img',
    'svg',
    'video',
    'canvas',
    'iframe',
    'input',
    'select',
    'textarea',
    'button',
  ]);
  const TRANSPARENT = 'rgba(0, 0, 0, 0)';

  const parent = target.parentElement;
  let root: Element = parent?.closest(MEANINGFUL) ?? parent ?? target;
  if (root === document.body || root === document.documentElement) root = parent ?? target;
  if (root === document.body || root === document.documentElement) root = target;
  if (root.getElementsByTagName('*').length > maxElements) {
    root =
      parent && parent !== document.body && parent.getElementsByTagName('*').length <= maxElements
        ? parent
        : target;
  }

  // Browser defaults per tag: an element in a shadow root gets no page CSS.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;';
  const shadow = host.attachShadow({ mode: 'closed' });
  (document.body ?? document.documentElement).appendChild(host);
  const defaults = new Map<string, CSSStyleDeclaration>();
  const defaultsFor = (el: Element) => {
    // Never create a custom element: its constructor is page script. Its default is a span's.
    const name = el.localName.includes('-') ? 'span' : el.localName;
    const key = `${el.namespaceURI}|${name}`;
    let d = defaults.get(key);
    if (!d) {
      const ref = document.createElementNS(el.namespaceURI ?? '', name);
      shadow.appendChild(ref);
      d = getComputedStyle(ref);
      defaults.set(key, d);
    }
    return d;
  };

  let elements = 0;
  let truncated = false;
  const copy = (el: Element, parentStyle: CSSStyleDeclaration | undefined): SnapshotElement => {
    elements++;
    const cs = getComputedStyle(el);
    const ref = defaultsFor(el);
    const style: Record<string, string> = {};
    for (const p of INHERITED) {
      const v = cs.getPropertyValue(p);
      if (v && (!parentStyle || parentStyle.getPropertyValue(p) !== v)) style[p] = v;
    }
    for (const p of OWN) {
      const v = cs.getPropertyValue(p);
      if (v && v !== ref.getPropertyValue(p)) style[p] = v;
    }
    if (el === target || SIZED.has(el.localName)) {
      const r = el.getBoundingClientRect();
      style['width'] = `${Math.round(r.width * 100) / 100}px`;
      style['height'] = `${Math.round(r.height * 100) / 100}px`;
    }
    if (!parentStyle && cs.backgroundColor === TRANSPARENT) {
      // The snippet's root shows the background of whatever is behind it on the page.
      for (let a = el.parentElement; a; a = a.parentElement) {
        const bg = getComputedStyle(a).backgroundColor;
        if (bg !== TRANSPARENT) {
          style['background-color'] = bg;
          break;
        }
      }
      if (!style['background-color']) style['background-color'] = 'rgb(255, 255, 255)';
    }
    const children: SnapshotNode[] = [];
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = (node.nodeValue ?? '').replace(/\s+/g, ' ');
        if (text) children.push({ text: text.slice(0, 2000) });
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (elements >= maxElements) {
          truncated = true;
          continue;
        }
        children.push(copy(node as Element, cs));
      }
    }
    return {
      tag: el.localName,
      attrs: Array.from(el.attributes).map((a) => [a.name, a.value] as [string, string]),
      ...(Object.keys(style).length ? { style } : {}),
      ...(el === target ? { target: true } : {}),
      children,
    };
  };

  try {
    const snap = copy(root, undefined);
    const lang = document.documentElement.getAttribute('lang');
    return {
      version: 1,
      ...(lang ? { lang } : {}),
      root: snap,
      ...(truncated ? { truncated: true } : {}),
    };
  } finally {
    host.remove();
  }
}
