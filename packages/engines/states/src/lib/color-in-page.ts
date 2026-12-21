import type { PageHelpers } from '@clear-a11y/browser';
import type { ItemStyle } from './color-cues.js';
import type { SelectedMark } from '../rules/selected-color-only.js';
import type { RequiredLabel } from '../rules/required-color-only.js';
import type { CodedItem, ColoredControl } from '../rules/color-coded-content.js';

export interface SelectedRaw {
  selector: string;
  name: string;
  html: string;
  mark: SelectedMark;
  /** The attribute value or the class token that marks it. */
  markValue: string;
  style: ItemStyle;
  peers: ItemStyle[];
  peerSelectors: string[];
}

export interface RequiredFormRaw {
  form: string;
  labels: (RequiredLabel & { html: string })[];
}

export interface ListRaw {
  selector: string;
  html: string;
  nearbyText: string;
  /** The nearest `lang` (on the list or an ancestor), '' when none. */
  lang: string;
  items: CodedItem[];
}

export interface TextBlockRaw {
  selector: string;
  text: string;
  html: string;
  /** The nearest `lang` (on the block or an ancestor), '' when none. */
  lang: string;
}

export interface ColorCandidates {
  selected: SelectedRaw[];
  required: RequiredFormRaw[];
  lists: ListRaw[];
  texts: TextBlockRaw[];
  controls: ColoredControl[];
}

/**
 * Reads, on the default page, what the colour-only checks compare: selected or current items with
 * their peers, field labels per form, lists with the text around them, text blocks that may give
 * instructions, and the colours of visible controls. Nothing is clicked. Self-contained: runs in the
 * page.
 */
export function collectColorCandidates(args: {
  maxGroups: number;
  maxPeers: number;
}): ColorCandidates {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const SKIP = 'pre, code, kbd, samp, svg, [aria-hidden="true"], [inert]';
  const skipped = (el: Element) => Boolean(el.closest(SKIP));
  /**
   * Fully transparent. Computed colours are `rgb(r, g, b)` when opaque, `rgba(r, g, b, 0)` with
   * alpha 0, or a function with `/ 0)` in other colour spaces.
   */
  const transparent = (c: string) => {
    const t = c.split(' ').join('');
    return (
      t === '' ||
      t === 'transparent' ||
      (t.startsWith('rgba(') && t.endsWith(',0)')) ||
      t.endsWith('/0)')
    );
  };
  const px = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  /** Inline elements whose own look is content styling, not the item's look. */
  const INLINE = new Set([
    'A',
    'CODE',
    'KBD',
    'SAMP',
    'STRONG',
    'B',
    'EM',
    'I',
    'MARK',
    'ABBR',
    'SUP',
    'SUB',
    'SMALL',
    'Q',
    'CITE',
    'DFN',
    'TIME',
  ]);
  /** The element holding the item's first visible text. */
  const textElement = (item: Element, contentInline: boolean): Element => {
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.textContent ?? '').trim()) continue;
      const el = n.parentElement;
      if (!el || !visible(el)) continue;
      if (contentInline && el !== item && INLINE.has(el.tagName)) return item;
      return el;
    }
    return item;
  };
  const marker = (el: Element): string => {
    const parts: string[] = [];
    for (const pseudo of ['::before', '::after']) {
      const s = getComputedStyle(el, pseudo);
      const content = s.content;
      if (!content || content === 'none' || content === 'normal') continue;
      if (s.display === 'none' || s.visibility === 'hidden') continue;
      const text = content.replace(/^["']|["']$/g, '');
      if (text.trim()) parts.push(`${pseudo}:${text}`);
      else if (
        !transparent(s.backgroundColor) ||
        s.backgroundImage !== 'none' ||
        (s.maskImage && s.maskImage !== 'none') ||
        px(s.borderTopWidth) + px(s.borderBottomWidth) + px(s.borderLeftWidth) > 0
      )
        parts.push(`${pseudo}:box`);
    }
    return parts.join(' ');
  };
  const readStyle = (item: Element, contentInline = false): ItemStyle => {
    const text = textElement(item, contentInline);
    const cs = getComputedStyle(text);
    // The elements whose box is the item's box: from the text up to the item, and a wrapper around
    // the item that holds nothing else (an <li> around a link).
    const chain: Element[] = [];
    for (let e: Element | null = text; e; e = e.parentElement) {
      chain.push(e);
      if (e === item) break;
    }
    const parent = item.parentElement;
    if (parent && parent.children.length === 1 && parent !== document.body) chain.push(parent);
    let background = 'rgb(255, 255, 255)';
    for (let e: Element | null = text; e; e = e.parentElement) {
      const bg = getComputedStyle(e).backgroundColor;
      if (!transparent(bg)) {
        background = bg;
        break;
      }
    }
    const borders: [number, number, number, number] = [0, 0, 0, 0];
    const borderColors: [string, string, string, string] = ['', '', '', ''];
    let outline = 0;
    let shadow = '';
    let backgroundImage = false;
    let decorated = false;
    let opacity = 1;
    const markers: string[] = [];
    const sides = ['Top', 'Right', 'Bottom', 'Left'] as const;
    for (const e of chain) {
      const s = getComputedStyle(e);
      sides.forEach((side, i) => {
        const style = s.getPropertyValue(`border-${side.toLowerCase()}-style`);
        const width = px(s.getPropertyValue(`border-${side.toLowerCase()}-width`));
        const color = s.getPropertyValue(`border-${side.toLowerCase()}-color`);
        if (style !== 'none' && style !== 'hidden' && width > 0 && !transparent(color)) {
          if (width > borders[i]!) {
            borders[i] = width;
            borderColors[i] = color;
          }
        }
      });
      if (s.outlineStyle !== 'none' && px(s.outlineWidth) > 0 && !transparent(s.outlineColor))
        outline = Math.max(outline, px(s.outlineWidth));
      if (!shadow && s.boxShadow && s.boxShadow !== 'none') {
        const color = /rgba?\([^)]*\)/.exec(s.boxShadow)?.[0] ?? '';
        if (color && !transparent(color)) shadow = color;
      }
      if (s.backgroundImage && s.backgroundImage !== 'none') backgroundImage = true;
      if (s.textDecorationLine && s.textDecorationLine !== 'none') decorated = true;
      opacity *= Number(s.opacity) || 0;
      const m = marker(e);
      if (m) markers.push(m);
    }
    const icons = Array.from(item.querySelectorAll('img, svg, [role="img"]')).filter((i) =>
      visible(i),
    ).length;
    return {
      color: cs.color,
      background,
      fontWeight: Number(cs.fontWeight) || 400,
      fontStyle: cs.fontStyle,
      fontSize: px(cs.fontSize),
      fontFamily: cs.fontFamily,
      textTransform: cs.textTransform,
      decorated,
      borders,
      borderColors,
      outline,
      shadow,
      backgroundImage,
      marker: markers.join(' '),
      icons,
      opacity: Math.round(opacity * 100) / 100,
      height: Math.round(item.getBoundingClientRect().height),
    };
  };
  const nameOf = (el: Element) =>
    clean(el.getAttribute('aria-label')) ||
    clean((el as HTMLElement).innerText ?? el.textContent).slice(0, 80);

  // --- Selected and current items, with their peers ---
  const STATE_ATTRS = ['aria-selected', 'aria-current', 'aria-pressed'];
  const hasState = (el: Element) => STATE_ATTRS.some((a) => el.hasAttribute(a));
  const classMark = (el: Element): string => {
    for (const token of Array.from(el.classList)) {
      const t = token.toLowerCase();
      for (const w of ['active', 'selected', 'current']) {
        if (t === w || t.endsWith(`-${w}`) || t.endsWith(`_${w}`)) return token;
      }
    }
    return '';
  };
  /** The repeated item `el` belongs to (itself or an ancestor up to 3 levels), and its peers. */
  const peersOf = (el: Element): Element[] => {
    let a: Element = el;
    for (let depth = 0; depth < 4; depth++) {
      const parent = a.parentElement;
      if (!parent) return [];
      const same = Array.from(parent.children).filter((c) => c !== a && c.tagName === a.tagName);
      if (same.length > 0) {
        if (a === el) return same;
        const role = el.getAttribute('role');
        return same.flatMap((s) => {
          const match = Array.from(s.querySelectorAll(el.tagName)).find(
            (m) => (m.getAttribute('role') ?? '') === (role ?? ''),
          );
          return match ? [match] : [];
        });
      }
      a = parent;
    }
    return [];
  };
  const isOn = (el: Element): boolean =>
    el.getAttribute('aria-selected') === 'true' ||
    el.getAttribute('aria-pressed') === 'true' ||
    el.getAttribute('aria-pressed') === 'mixed' ||
    (el.hasAttribute('aria-current') && !['false', ''].includes(el.getAttribute('aria-current')!));
  const usablePeer = (p: Element) =>
    visible(p) &&
    !skipped(p) &&
    !p.matches(':disabled, [aria-disabled="true"], :focus, :hover') &&
    !isOn(p) &&
    !classMark(p);
  const selected: SelectedRaw[] = [];
  const seen = new Set<Element>();
  const addSelected = (el: Element, mark: SelectedMark, markValue: string) => {
    if (selected.length >= args.maxGroups || seen.has(el)) return;
    seen.add(el);
    if (!visible(el) || skipped(el) || el.matches(':focus, :hover')) return;
    if (!clean((el as HTMLElement).innerText ?? el.textContent)) return;
    const peers = peersOf(el).filter(usablePeer).slice(0, args.maxPeers);
    if (peers.length === 0) return;
    if (mark === 'class' && peers.some((p) => hasState(p) || p.querySelector('[aria-current]')))
      return;
    selected.push({
      selector: H.selector(el),
      name: nameOf(el),
      html: H.snippet(el),
      mark,
      markValue,
      style: readStyle(el),
      peers: peers.map((p) => readStyle(p)),
      peerSelectors: peers.map((p) => H.selector(p)),
    });
  };
  for (const el of Array.from(
    document.querySelectorAll('[aria-selected], [aria-current], [aria-pressed]'),
  )) {
    if (!isOn(el)) continue;
    const mark: SelectedMark =
      el.getAttribute('aria-selected') === 'true'
        ? 'aria-selected'
        : el.hasAttribute('aria-current') &&
            !['false', ''].includes(el.getAttribute('aria-current')!)
          ? 'aria-current'
          : 'aria-pressed';
    addSelected(el, mark, el.getAttribute(mark) ?? '');
  }
  for (const el of Array.from(
    document.querySelectorAll('li[class], a[href][class], button[class], [role="tab"][class]'),
  ).slice(0, 3000)) {
    const token = classMark(el);
    if (!token || hasState(el) || el.querySelector('[aria-current], [aria-selected]')) continue;
    if (el.closest('[aria-current], [aria-selected]')) continue;
    addSelected(el, 'class', token);
  }

  // --- Field labels, per form ---
  const required: RequiredFormRaw[] = [];
  const FIELD_TYPES = new Set([
    'text',
    'email',
    'tel',
    'url',
    'search',
    'password',
    'number',
    'date',
    'datetime-local',
    'month',
    'week',
    'time',
    'file',
  ]);
  const byForm = new Map<string, RequiredFormRaw>();
  for (const label of Array.from(document.querySelectorAll('label'))) {
    const control = label.control;
    if (!control || !visible(label) || skipped(label)) continue;
    if (control instanceof HTMLInputElement && !FIELD_TYPES.has(control.type.toLowerCase()))
      continue;
    if (control.matches(':disabled') || !visible(control)) continue;
    const form = (control as HTMLInputElement).form;
    const key = form ? H.selector(form) : 'document';
    let group = byForm.get(key);
    if (!group) {
      if (byForm.size >= args.maxGroups) continue;
      group = { form: key, labels: [] };
      byForm.set(key, group);
      required.push(group);
    }
    if (group.labels.some((l) => l.selector === H.selector(label))) continue;
    const pseudo: string[] = [];
    for (const e of [label, ...Array.from(label.querySelectorAll('*'))]) {
      for (const p of ['::before', '::after']) {
        const c = getComputedStyle(e, p).content;
        if (c && c !== 'none' && c !== 'normal') pseudo.push(c.replace(/^["']|["']$/g, ''));
      }
    }
    const hints = (control.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id))
      .filter((h): h is HTMLElement => !!h && visible(h))
      .map((h) => clean(h.innerText));
    group.labels.push({
      selector: H.selector(label),
      name: clean(label.innerText).slice(0, 80),
      required:
        control.hasAttribute('required') || control.getAttribute('aria-required') === 'true',
      invalid: control.getAttribute('aria-invalid') === 'true',
      text: clean([label.innerText, ...pseudo, ...hints].join(' ')).slice(0, 300),
      lang: (label.closest('[lang]')?.getAttribute('lang') ?? '').trim(),
      style: readStyle(label),
      html: H.snippet(label),
    });
  }

  // --- Lists, with the text around them ---
  const langOf = (el: Element) => (el.closest('[lang]')?.getAttribute('lang') ?? '').trim();
  const lists: ListRaw[] = [];
  const textOf = (el: Element | null) =>
    el && visible(el) && !skipped(el) ? clean((el as HTMLElement).innerText).slice(0, 400) : '';
  for (const list of Array.from(document.querySelectorAll('ul, ol'))) {
    if (lists.length >= args.maxGroups) break;
    if (!visible(list) || skipped(list) || list.closest('nav, [role="navigation"], menu')) continue;
    const items = Array.from(list.children).filter(
      (c) => c.tagName === 'LI' && visible(c) && clean((c as HTMLElement).innerText),
    );
    if (items.length < 2 || items.length > 50) continue;
    if (items.some((i) => hasState(i) || i.querySelector('[aria-current], [aria-selected]')))
      continue;
    const near: string[] = [];
    let prev = list.previousElementSibling;
    for (let i = 0; i < 2 && prev; i++, prev = prev.previousElementSibling) near.push(textOf(prev));
    near.push(textOf(list.nextElementSibling));
    if (!list.previousElementSibling)
      near.push(textOf(list.parentElement?.previousElementSibling ?? null));
    lists.push({
      selector: H.selector(list),
      html: H.snippet(list),
      nearbyText: near.filter(Boolean).join(' ').slice(0, 1200),
      lang: langOf(list),
      items: items.map((i) => ({
        selector: H.selector(i),
        text: clean((i as HTMLElement).innerText).slice(0, 120),
        style: readStyle(i, true),
      })),
    });
  }

  // --- Text blocks that may give instructions, and the colours of controls ---
  const texts: TextBlockRaw[] = [];
  for (const block of Array.from(
    document.querySelectorAll(
      'p, li, label, legend, dd, td, figcaption, caption, h1, h2, h3, h4, h5, h6',
    ),
  ).slice(0, 2000)) {
    if (texts.length >= 400) break;
    if (!visible(block) || skipped(block) || block.querySelector('p, li')) continue;
    // Words quoted as code ("the rule matches `press the green button`") are examples, not
    // instructions: leave them out.
    const parts: string[] = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.parentElement?.closest('code, kbd, samp')) parts.push(n.textContent ?? '');
    }
    const text = clean(parts.join('')).slice(0, 600);
    if (text.length < 8) continue;
    texts.push({ selector: H.selector(block), text, html: H.snippet(block), lang: langOf(block) });
  }
  const controls: ColoredControl[] = [];
  const KINDS: [string, ColoredControl['kind']][] = [
    [
      'button, [role="button"], input[type="submit"], input[type="button"], input[type="reset"]',
      'button',
    ],
    ['a[href]', 'link'],
    ['[role="tab"]', 'tab'],
    ['[role="option"]', 'option'],
  ];
  for (const [sel, kind] of KINDS) {
    for (const el of Array.from(document.querySelectorAll(sel)).slice(0, 300)) {
      if (controls.length >= 600) break;
      if (!visible(el) || skipped(el)) continue;
      const s = readStyle(el);
      const value = el instanceof HTMLInputElement ? el.value : '';
      controls.push({
        selector: H.selector(el),
        kind,
        name: clean(el.getAttribute('aria-label')) || clean(value) || nameOf(el),
        color: s.color,
        background: s.background,
      });
    }
  }
  return { selected, required, lists, texts, controls };
}
