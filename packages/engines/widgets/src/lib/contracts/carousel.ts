import {
  carouselKeyboardRule,
  evaluateCarousel,
  type CarouselKeyTry,
} from '../../rules/carousel-keyboard.js';
import type { Driver } from '../driver.js';
import { PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Slide transitions (a slide or fade of about half a second) finish before the slide is read. */
const SLIDE_WAIT_MS = 700;
/** Keys tried on a carousel control, each on a fresh page. */
const CONTROL_KEYS = ['Enter', 'Space'] as const;
const ARROW_KEY = 'ArrowRight';

/** A carousel as its markup suggests: the root, its slides, next control and slide pickers. */
export interface RawCarousel {
  root: string;
  visible: boolean;
  slides: string[];
  next: string | null;
  pickers: string[];
  /** The pickers are role="tab": the tabs contract tests them. */
  pickerTabs: boolean;
}

/** Pure: carousels with at least two slides, shown. */
export function classifyCarousels(raw: readonly RawCarousel[]): Widget[] {
  return raw
    .filter((c) => c.visible && c.slides.length >= 2 && (c.next !== null || c.pickers.length >= 2))
    .map((c) => ({
      kind: 'carousel' as const,
      selector: c.root,
      carousel: {
        slides: c.slides,
        next: c.next,
        pickers: c.pickerTabs ? [] : c.pickers,
      },
    }));
}

/** Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope. */
export function collectCarousels(): RawCarousel[] {
  const h = window.__clearA11y!;
  const MAX = 10;
  const ROOTS =
    '[aria-roledescription], .carousel, .swiper, .swiper-container, .slick-slider, .splide, .glide, .flickity-enabled, .owl-carousel, .keen-slider, .embla, [data-ride="carousel"], [data-bs-ride="carousel"]';
  const SLIDES =
    '[aria-roledescription], .carousel-item, .swiper-slide:not(.swiper-slide-duplicate), .slick-slide:not(.slick-cloned), .splide__slide:not(.splide__slide--clone), .glide__slide:not(.glide__slide--clone), .owl-item:not(.cloned), .keen-slider__slide, .embla__slide, .flickity-cell';
  const NEXT_MARKUP =
    '[data-bs-slide="next"], [data-slide="next"], .carousel-control-next, .swiper-button-next, .slick-next, .splide__arrow--next, .glide__arrow--right, .flickity-prev-next-button.next, .owl-next';
  const PICKERS =
    '[data-bs-slide-to], [data-slide-to], .swiper-pagination-bullet, .slick-dots button, .splide__pagination__page, .glide__bullet, .owl-dot, .flickity-page-dot, [role~="tab"]';
  const NEXT_NAME = /\bnext\b|^[›»→>]$/i;
  const described = (el: Element, word: string) =>
    (el.getAttribute('aria-roledescription') ?? '').toLowerCase().includes(word);
  const roots = Array.from(document.querySelectorAll(ROOTS)).filter((el) =>
    el.hasAttribute('aria-roledescription') ? described(el, 'carousel') : true,
  );
  const outer = roots.filter((el) => !roots.some((o) => o !== el && o.contains(el)));
  const out: RawCarousel[] = [];
  for (const root of outer.slice(0, MAX)) {
    const slides = Array.from(root.querySelectorAll(SLIDES)).filter((el) =>
      el.hasAttribute('aria-roledescription') ? described(el, 'slide') : true,
    );
    const nameOf = (el: Element) =>
      (el.getAttribute('aria-label') ?? el.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
    const controls = Array.from(root.querySelectorAll('button, a, [role~="button"], [class]'));
    const next =
      controls.find((el) => el.matches(NEXT_MARKUP)) ??
      controls.find(
        (el) => el.matches('button, a, [role~="button"]') && NEXT_NAME.test(nameOf(el)),
      ) ??
      null;
    const pickers = Array.from(root.querySelectorAll(PICKERS)).filter(
      (el) => !slides.some((s) => s.contains(el)),
    );
    out.push({
      root: h.selector(root),
      visible: h.isVisible(root),
      slides: slides.map((s) => h.selector(s)),
      next: next ? h.selector(next) : null,
      pickers: pickers.map((p) => h.selector(p)),
      pickerTabs: pickers.length > 0 && pickers.every((p) => p.matches('[role~="tab"]')),
    });
  }
  return out;
}

interface CarouselRead {
  /** Index of the slide shown in the carousel's box, or null when none is. */
  shown: number | null;
  /** Per picker: marked current with aria-current, aria-selected or aria-pressed. */
  marked: boolean[];
  /** Any picker carries one of those attributes. */
  pickerState: boolean;
  /** Tab or a script can focus it (tabIndex >= 0). */
  nextFocusable: boolean;
  pickersFocusable: boolean[];
}

/** Runs in the page: which slide is shown and what the pickers say. */
function readCarousel(arg: {
  root: string;
  slides: string[];
  next: string | null;
  pickers: string[];
}): CarouselRead | null {
  const h = window.__clearA11y!;
  const root = document.querySelector(arg.root);
  if (!root) return null;
  const box = root.getBoundingClientRect();
  const opaque = (el: Element) => {
    for (let e: Element | null = el; e && e !== root; e = e.parentElement)
      if (Number(getComputedStyle(e).opacity) < 0.5) return false;
    return true;
  };
  let shown: number | null = null;
  let best = 0;
  arg.slides.forEach((sel, i) => {
    const el = document.querySelector(sel);
    if (!el || !h.isVisible(el) || !opaque(el)) return;
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, box.right) - Math.max(r.left, box.left);
    const hgt = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
    const area = w > 0 && hgt > 0 ? w * hgt : 0;
    if (area > best) {
      best = area;
      shown = i;
    }
  });
  const pickers = arg.pickers.map((s) => document.querySelector(s));
  const current = (p: Element | null) =>
    !!p &&
    ((p.hasAttribute('aria-current') && p.getAttribute('aria-current') !== 'false') ||
      p.getAttribute('aria-selected') === 'true' ||
      p.getAttribute('aria-pressed') === 'true');
  const focusable = (el: Element | null) =>
    !!el && (el as HTMLElement).tabIndex >= 0 && h.isVisible(el);
  return {
    shown,
    marked: pickers.map(current),
    pickerState: pickers.some(
      (p) =>
        !!p &&
        (p.hasAttribute('aria-current') ||
          p.hasAttribute('aria-selected') ||
          p.hasAttribute('aria-pressed')),
    ),
    nextFocusable: focusable(arg.next ? document.querySelector(arg.next) : null),
    pickersFocusable: pickers.map(focusable),
  };
}

/**
 * Carousel (APG carousel pattern), under the press guard, each on a fresh page:
 *
 * 1. Read the shown slide and the pickers.
 * 2. Click the next control, else the first picker of another slide, and read again.
 * 3. If the click changed the slide: Enter and Space on that control (when it can take focus),
 *    and Right Arrow from it (or from the carousel), each reading whether the slide changed.
 */
export async function runCarousel(drv: Driver, widget: Widget): Promise<Problem[]> {
  const info = widget.carousel;
  if (!info) return [];
  const arg = { root: widget.selector, ...info };
  const guard = await PressGuard.install(drv);
  try {
    const read = async () => {
      await drv.page.waitForTimeout(SLIDE_WAIT_MS);
      return drv.evaluate(readCarousel, arg);
    };
    const initial = await read();
    if (!initial || initial.shown === null) return [];

    const candidates = [
      ...(info.next ? [info.next] : []),
      ...info.pickers.filter((_, i) => i !== initial.shown),
    ].slice(0, 2);
    let clicked: { control: string; before: number; after: number; marked: boolean[] } | null =
      null;
    for (const control of candidates) {
      await guard.fresh();
      const before = await read();
      if (before?.shown === null || before?.shown === undefined) continue;
      if (!(await drv.click(control))) continue;
      const after = await read();
      if (after?.shown !== null && after?.shown !== undefined && after.shown !== before.shown) {
        clicked = { control, before: before.shown, after: after.shown, marked: after.marked };
        break;
      }
    }

    const keys: CarouselKeyTry[] = [];
    if (clicked) {
      const control = clicked.control;
      const index = info.pickers.indexOf(control);
      const focusable = index >= 0 ? initial.pickersFocusable[index] : initial.nextFocusable;
      const attempt = async (target: string, key: string): Promise<boolean> => {
        await guard.fresh();
        const before = await read();
        await drv.focus(target);
        await drv.press(key);
        const after = await read();
        return (
          before?.shown !== null &&
          after?.shown !== null &&
          after?.shown !== undefined &&
          after.shown !== before?.shown
        );
      };
      if (focusable) {
        for (const key of CONTROL_KEYS) {
          const changed = await attempt(control, key);
          keys.push({ control, key, changed });
          if (changed) break;
        }
      }
      if (!keys.some((k) => k.changed)) {
        const target = focusable ? control : widget.selector;
        keys.push({ control: target, key: ARROW_KEY, changed: await attempt(target, ARROW_KEY) });
      }
    }
    return evaluateCarousel({
      carousel: widget.selector,
      slideCount: info.slides.length,
      initial: { shown: initial.shown, marked: initial.marked },
      clicked,
      keys,
      pickers: info.pickers,
      pickerState: initial.pickerState,
    });
  } finally {
    await guard.dispose();
  }
}

export const CAROUSEL_CONTRACT: KeyboardContract = {
  kind: 'carousel',
  title: 'Carousel (slide show)',
  roles: [
    'aria-roledescription="carousel" with slides (aria-roledescription="slide")',
    'carousel library markup: Bootstrap .carousel, Swiper, Slick, Splide, Glide, Flickity, Owl, Keen, Embla',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/carousel/',
  ruleIds: [carouselKeyboardRule.id],
  checks: [
    {
      keys: ['click'],
      expect:
        'A click on the next control (or a slide picker) shows another slide. Requests other than GET are blocked and navigations are stopped while testing.',
    },
    {
      keys: [...CONTROL_KEYS, ARROW_KEY],
      expect:
        'If a click changes the slide, a key does too: Enter or Space on the same control, or Right Arrow.',
    },
    {
      keys: [],
      expect:
        'Slide pickers that mark the current slide with aria-current, aria-selected or aria-pressed mark the slide that is shown, at load and after it changes. Auto-rotation is checked by visual/motion-without-pause.',
    },
  ],
};
