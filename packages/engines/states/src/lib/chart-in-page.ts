import type { PageHelpers } from '@clear-a11y/browser';
import type { ChartSeries, LegendKey, MarkKind } from '../rules/chart-color-only.js';

export interface ChartRaw {
  /**
   * How the chart is drawn: `svg` and `html` (bars built from HTML elements) carry their series;
   * a `canvas` carries none, the engine reads its colours from a screenshot.
   */
  drawing: 'svg' | 'canvas' | 'html';
  selector: string;
  name: string;
  html: string;
  series: (ChartSeries & { sample: string })[];
  legend: LegendKey[];
  table: boolean;
  chartLike: boolean;
}

/**
 * Reads the charts on the default page for states/chart-color-only:
 *
 * - SVG charts: per chart, its series (the data marks that share one look and one colour) and
 *   whether text labels sit next to each series;
 * - bar charts built from HTML elements, inside an element whose class, id or label says chart,
 *   graph or plot: their bars (painted boxes with little or no text), as `bar` series;
 * - canvases of chart size: no series (a canvas is a bitmap; the engine reads its pixels).
 *
 * For each, the legend keys next to the chart (in the SVG or in HTML around it) and whether a data
 * table sits next to it. Nothing is clicked. Self-contained: runs in the page.
 */
export function collectCharts(args: { maxCharts: number; maxMarks: number }): ChartRaw[] {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  };
  const transparent = (c: string) => {
    const t = c.split(' ').join('');
    return (
      t === '' ||
      t === 'none' ||
      t === 'transparent' ||
      (t.startsWith('rgba(') && t.endsWith(',0)')) ||
      t.endsWith('/0)')
    );
  };
  const px = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  const NOT_DRAWN = 'defs, clipPath, mask, pattern, marker, symbol, linearGradient, radialGradient';
  const LEGEND = /legend/i;
  const AXIS = /axis|grid|tick|domain|guide/i;
  const CHART = /chart|graph|plot/i;
  /** An element from `el` up to `stop` whose class or id matches `re`. */
  const hinted = (el: Element, re: RegExp, stop: Element): Element | undefined => {
    for (let e: Element | null = el; e && e !== stop; e = e.parentElement) {
      if (re.test(`${e.getAttribute('class') ?? ''} ${e.id}`)) return e;
    }
    return undefined;
  };
  /** Two letters in a row: a word, not a number like "12k". */
  const wordy = (t: string) => /\p{L}\p{L}/u.test(t);
  const letters = (d: string | null) => (d ?? '').replace(/[^A-Za-z]/g, '').slice(0, 40);
  /** The shapes a marker draws, as a key (marker ids differ per series, their shapes may not). */
  const markerKey = (ref: string): string => {
    if (!ref || ref === 'none') return '';
    const start = ref.indexOf('#');
    const end = ref.indexOf(')', start);
    if (start < 0) return 'marker';
    const id = ref.slice(start + 1, end < 0 ? undefined : end).replace(/["']/g, '');
    const marker = document.getElementById(id);
    if (!marker) return 'marker';
    return Array.from(marker.querySelectorAll('path, circle, rect, polygon, line, ellipse'))
      .map((s) => `${s.tagName}${letters(s.getAttribute('d'))}`)
      .join('+');
  };
  const dashKey = (s: CSSStyleDeclaration) =>
    s.strokeDasharray && s.strokeDasharray !== 'none'
      ? s.strokeDasharray
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((v) => Math.round(px(v)))
          .join(',')
      : '';
  /** Paint of a shape: its colour (or url(...)), and the key of its look without colour. */
  const paint = (el: Element) => {
    const s = getComputedStyle(el);
    const fillOn = !transparent(s.fill) && Number(s.fillOpacity || '1') > 0;
    const strokeOn =
      !transparent(s.stroke) && px(s.strokeWidth) > 0 && Number(s.strokeOpacity || '1') > 0;
    return { s, fillOn, strokeOn };
  };

  /** Big enough to be a chart (swatches drawn as small SVGs don't count). */
  const chartSized = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width >= 120 && r.height >= 80;
  };
  /**
   * A class, id or label that says chart, graph or plot ("bar-chart", "salesGraph"), not
   * "paragraph", "photograph" or "graphic".
   */
  const CHART_NAME = /chart|plot|(?<!para|photo|auto|tele)graph(?!ic)/i;
  const nameOf = (e: Element) =>
    [
      e.getAttribute('class'),
      e.id,
      e.getAttribute('aria-label'),
      e.getAttribute('aria-roledescription'),
    ].join(' ');
  const hidden = (e: Element) =>
    !!e.closest('[aria-hidden="true"]') ||
    ['none', 'presentation'].includes(e.getAttribute('role') ?? '');

  // Bar charts built from HTML elements: the elements named as a chart that hold no SVG or canvas
  // chart (those are read as such), and aren't a legend.
  const htmlRoots: Element[] = [];
  for (const el of Array.from(document.body?.querySelectorAll('*') ?? []).slice(0, 5000)) {
    if (htmlRoots.length >= args.maxCharts) break;
    if (el instanceof SVGElement || el.tagName === 'CANVAS') continue;
    const name = nameOf(el);
    if (!CHART_NAME.test(name) || LEGEND.test(name)) continue;
    if (htmlRoots.some((r) => r.contains(el))) continue; // the outermost one
    if (Array.from(el.querySelectorAll('svg, canvas')).some(chartSized)) continue;
    if (!visible(el) || hidden(el)) continue;
    htmlRoots.push(el);
  }
  /** Charts in an element: SVGs and canvases of chart size, and HTML bar charts. */
  const chartsIn = (e: Element) =>
    Array.from(e.querySelectorAll('svg, canvas')).filter(chartSized).length +
    htmlRoots.filter((r) => r !== e && e.contains(r)).length;
  const holdsChart = (e: Element) => chartsIn(e) > 0;

  /** The block a chart sits in: its figure, or up to two wrappers with little text. */
  const containerOf = (chartEl: Element): { container: Element; figure: Element | null } => {
    let container: Element = chartEl;
    const figure = chartEl.closest('figure');
    if (figure) return { container: figure, figure };
    for (let e = chartEl.parentElement, i = 0; e && i < 2; e = e.parentElement, i++) {
      if (e === document.body || e.tagName === 'MAIN') break;
      if (clean((e as HTMLElement).innerText).length > 2000 || chartsIn(e) > 1) break;
      container = e;
    }
    return { container, figure: null };
  };
  const distance = (p: { x: number; y: number }, r: DOMRect) =>
    Math.hypot(Math.max(0, r.left - p.x, p.x - r.right), Math.max(0, r.top - p.y, p.y - r.bottom));

  // --- Legend keys ---
  const SHAPES = 'rect, circle, ellipse, path, line, polyline, polygon';
  const shapeKey = (el: Element) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return [
      el.tagName.toLowerCase(),
      letters(el.getAttribute('d')),
      Math.round(r.width / 2) * 2,
      Math.round(r.height / 2) * 2,
      dashKey(s),
      markerKey(s.markerStart) + markerKey(s.markerMid) + markerKey(s.markerEnd),
    ].join('|');
  };
  const shapeSwatch = (el: Element): { color: string; look: string } | undefined => {
    if (!visible(el)) return undefined;
    const r = el.getBoundingClientRect();
    if (r.width > 40 || r.height > 24) return undefined;
    const { s, fillOn, strokeOn } = paint(el);
    if (!fillOn && !strokeOn) return undefined;
    return { color: fillOn ? s.fill : s.stroke, look: shapeKey(el) };
  };
  /** The swatch of one HTML legend item; `bars` (the chart's own bars) are never swatches. */
  const htmlSwatch = (
    item: Element,
    bars: ReadonlySet<Element>,
  ): { color: string; look: string } | undefined => {
    for (const el of Array.from(item.querySelectorAll('*')).slice(0, 20)) {
      if (bars.has(el)) continue;
      if (el instanceof SVGElement) {
        if (el.tagName.toLowerCase() !== 'svg') continue;
        for (const shape of Array.from(el.querySelectorAll(SHAPES))) {
          const sw = shapeSwatch(shape);
          if (sw) return sw;
        }
        continue;
      }
      if (clean(el.textContent) || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.width > 32 || r.height > 32) continue;
      const s = getComputedStyle(el);
      const border =
        transparent(s.borderTopColor) || px(s.borderTopWidth) === 0 ? '' : s.borderTopColor;
      const color = !transparent(s.backgroundColor) ? s.backgroundColor : border;
      if (!color) continue;
      return {
        color,
        look: [
          Math.round(r.width),
          Math.round(r.height),
          s.borderRadius,
          s.backgroundImage !== 'none',
          s.borderTopStyle,
        ].join('|'),
      };
    }
    const before = getComputedStyle(item, '::before');
    if (
      before.content &&
      before.content !== 'none' &&
      before.content !== 'normal' &&
      !transparent(before.backgroundColor)
    ) {
      return {
        color: before.backgroundColor,
        look: [
          'before',
          before.width,
          before.height,
          before.borderRadius,
          before.backgroundImage !== 'none',
          before.content,
        ].join('|'),
      };
    }
    return undefined;
  };
  /**
   * Legend keys in HTML around a chart: lists, and elements named "legend", in the chart's block
   * and right before or after it (not in a sibling that holds another chart).
   */
  const htmlLegend = (
    chartEl: Element,
    container: Element,
    bars: ReadonlySet<Element> = new Set(),
    max = 20,
  ): LegendKey[] => {
    const legend: LegendKey[] = [];
    const roots = new Set<Element>();
    for (const scope of [
      container,
      container.nextElementSibling,
      container.previousElementSibling,
    ]) {
      if (!scope) continue;
      // A sibling that holds another chart has that chart's legend, not this one's.
      if (scope !== container && (scope.contains(chartEl) || holdsChart(scope))) continue;
      const candidates = [scope, ...Array.from(scope.querySelectorAll('*')).slice(0, 400)];
      for (const el of candidates) {
        if (el instanceof SVGElement || el.contains(chartEl)) continue;
        const named = LEGEND.test(`${el.getAttribute('class') ?? ''} ${el.id}`);
        if (named || ['UL', 'OL', 'DL'].includes(el.tagName)) roots.add(el);
      }
    }
    for (const root of roots) {
      if (legend.length >= max) break;
      const list = root.querySelector(':scope > ul, :scope > ol, :scope > dl');
      const items = Array.from((list ?? root).children).slice(0, 20);
      const keys = items.flatMap((item) => {
        const sw = htmlSwatch(item, bars);
        return sw ? [{ ...sw, text: clean((item as HTMLElement).innerText).slice(0, 80) }] : [];
      });
      if (keys.length >= 2) legend.push(...keys);
    }
    return legend;
  };
  /** A data table next to the chart: in its block, or one of the next two elements. */
  const tableNear = (container: Element): boolean =>
    !!container.querySelector('table') ||
    [container.nextElementSibling, container.nextElementSibling?.nextElementSibling].some(
      (e) => !!e && (e.tagName === 'TABLE' || (!!e.querySelector('table') && !holdsChart(e))),
    );
  /** The shortest name people see: the figure's caption, then the chart's label. */
  const chartName = (chartEl: Element, figure: Element | null, title = '') =>
    (
      clean(figure?.querySelector('figcaption')?.textContent) ||
      title ||
      clean(chartEl.getAttribute('aria-label'))
    ).slice(0, 80);

  const charts: ChartRaw[] = [];

  // --- SVG charts ---
  for (const svg of Array.from(document.querySelectorAll('svg'))) {
    if (charts.length >= args.maxCharts) break;
    if (svg.parentElement?.closest('svg') || !visible(svg)) continue;
    const box = svg.getBoundingClientRect();
    if (box.width < 120 || box.height < 80) continue;
    const { container, figure } = containerOf(svg);

    // --- Text in the chart ---
    const texts = Array.from(svg.querySelectorAll('text'))
      .filter((t) => visible(t) && !hinted(t, LEGEND, svg))
      .slice(0, 300)
      .map((t) => ({
        text: clean(t.textContent),
        rect: t.getBoundingClientRect(),
        axis: !!hinted(t, AXIS, svg),
      }));
    const chartLike = texts.length >= 3 || [svg, container].some((e) => CHART.test(nameOf(e)));

    // --- Data marks, grouped into series ---
    interface Acc {
      kind: MarkKind;
      color: string;
      look: string;
      pattern: boolean;
      marks: number;
      sample: string;
      rects: DOMRect[];
      ends: { x: number; y: number }[];
    }
    const series = new Map<string, Acc>();
    const area = box.width * box.height;
    const marks = Array.from(
      svg.querySelectorAll('path, line, polyline, polygon, rect, circle, ellipse'),
    ).slice(0, args.maxMarks);
    for (const el of marks) {
      if (el.closest(NOT_DRAWN) || hinted(el, LEGEND, svg) || hinted(el, AXIS, svg)) continue;
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const { s, fillOn, strokeOn } = paint(el);
      if (!fillOn && !strokeOn) continue;
      const tag = el.tagName.toLowerCase();
      const small = r.width <= 24 && r.height <= 24;
      let kind: MarkKind;
      if (tag === 'line' || tag === 'polyline' || (tag === 'path' && !fillOn)) {
        // A line series runs across the plot; straight rules are axes or grid lines.
        if (r.width < 2 || r.height < 2) continue;
        if (r.width < box.width * 0.25 && r.height < box.height * 0.25) continue;
        kind = 'line';
      } else if (small) kind = 'point';
      else if (tag === 'rect') kind = 'bar';
      else kind = 'area';
      if (kind !== 'line' && r.width * r.height >= area * 0.6) continue; // the plot's background
      const color = kind === 'line' || !fillOn ? s.stroke : s.fill;
      const opacity =
        Math.round(
          Number(s.opacity || '1') *
            Number((kind === 'line' ? s.strokeOpacity : s.fillOpacity) || '1') *
            10,
        ) / 10;
      const shape =
        kind === 'point'
          ? `${tag}${tag === 'path' ? letters(el.getAttribute('d')) : ''}${
              tag === 'polygon' ? (el.getAttribute('points') ?? '').split(/[\s,]+/).length : ''
            }@${Math.round(Math.max(r.width, r.height) / 2) * 2}`
          : kind === 'bar'
            ? `rx${el.getAttribute('rx') ?? 0}`
            : '';
      const look = [
        dashKey(s),
        kind === 'line' || strokeOn ? Math.round(px(s.strokeWidth) * 2) / 2 : 0,
        kind !== 'line' && strokeOn && fillOn ? 'outlined' : '',
        markerKey(s.markerStart),
        markerKey(s.markerMid),
        markerKey(s.markerEnd),
        shape,
        opacity,
      ].join('|');
      const key = `${kind}|${look}|${color}`;
      let acc = series.get(key);
      if (!acc) {
        if (series.size >= 30) continue;
        acc = {
          kind,
          color,
          look,
          pattern: color.startsWith('url('),
          marks: 0,
          sample: H.selector(el),
          rects: [],
          ends: [],
        };
        series.set(key, acc);
      }
      acc.marks++;
      if (acc.rects.length < 60) acc.rects.push(r);
      if (kind === 'line' && acc.ends.length < 20) {
        try {
          const g = el as SVGGeometryElement;
          const total = g.getTotalLength();
          const m = g.getScreenCTM();
          if (m) {
            for (const at of [0, total]) {
              const p = g.getPointAtLength(at);
              const q = new DOMPoint(p.x, p.y).matrixTransform(m);
              acc.ends.push({ x: q.x, y: q.y });
            }
          }
        } catch {
          // not a geometry element in this browser: no end points, so no direct label is found
        }
      }
    }
    if (series.size < 2) continue;

    // --- Direct labels: text at the end of a line, or on a bar, point or slice ---
    // Axis labels (months, categories) name the scale, not a series.
    const words = texts.filter((t) => !t.axis && wordy(t.text));
    const labelled = (acc: Acc): boolean =>
      acc.kind === 'line'
        ? words.some((t) => acc.ends.some((p) => distance(p, t.rect) <= 24))
        : words.some((t) => {
            const c = { x: t.rect.left + t.rect.width / 2, y: t.rect.top + t.rect.height / 2 };
            return acc.rects.some((r) => distance(c, r) <= 4);
          });

    // --- Legend keys: in the SVG, or in HTML around the chart ---
    const legend: LegendKey[] = [];
    for (const group of Array.from(svg.querySelectorAll('g, svg > *'))) {
      if (!LEGEND.test(`${group.getAttribute('class') ?? ''} ${group.id}`)) continue;
      if (group.parentElement && hinted(group.parentElement, LEGEND, svg)) continue; // outermost
      const keyTexts = Array.from(group.querySelectorAll('text')).filter((t) => visible(t));
      for (const shape of Array.from(group.querySelectorAll(SHAPES))) {
        const sw = shapeSwatch(shape);
        if (!sw) continue;
        const r = shape.getBoundingClientRect();
        const near = keyTexts
          .map((t) => ({
            t,
            d: distance({ x: r.right, y: r.top + r.height / 2 }, t.getBoundingClientRect()),
          }))
          .sort((a, b) => a.d - b.d)[0];
        legend.push({ ...sw, text: clean(near?.t.textContent).slice(0, 80) });
      }
    }
    if (legend.length < 20)
      legend.push(...htmlLegend(svg, container, new Set(), 20 - legend.length));

    charts.push({
      drawing: 'svg',
      selector: H.selector(svg),
      name: chartName(svg, figure, clean(svg.querySelector('title')?.textContent)),
      html: H.snippet(svg),
      series: [...series.values()].map((a) => ({
        kind: a.kind,
        color: a.color,
        look: a.look,
        pattern: a.pattern,
        labelled: labelled(a),
        marks: a.marks,
        sample: a.sample,
      })),
      legend,
      table: tableNear(container),
      chartLike,
    });
  }

  // --- Canvases of chart size: the engine reads their colours from a screenshot ---
  for (const canvas of Array.from(document.querySelectorAll('canvas'))) {
    if (charts.length >= args.maxCharts) break;
    if (!visible(canvas) || !chartSized(canvas) || hidden(canvas)) continue;
    const { container, figure } = containerOf(canvas);
    charts.push({
      drawing: 'canvas',
      selector: H.selector(canvas),
      name: chartName(canvas, figure),
      html: H.snippet(canvas),
      series: [],
      legend: htmlLegend(canvas, container),
      table: tableNear(container),
      chartLike: [canvas, container].some((e) => CHART_NAME.test(nameOf(e))),
    });
  }

  // --- Bar charts built from HTML elements ---
  for (const root of htmlRoots) {
    if (charts.length >= args.maxCharts) break;
    const rootBox = root.getBoundingClientRect();
    const rootArea = rootBox.width * rootBox.height;
    // A bar: a painted box with little or no text, not a control, not in a legend or a chart
    // inside this one. A box that holds another painted box is a track or a panel, not a bar.
    const painted: Element[] = [];
    for (const el of Array.from(root.querySelectorAll('*')).slice(0, args.maxMarks)) {
      if (el instanceof SVGElement || el.tagName === 'CANVAS' || el.tagName === 'TABLE') continue;
      if (el.closest('table, svg')) continue;
      if (el.matches('a, button, input, select, textarea, label, [role="button"], [tabindex]'))
        continue;
      if (hinted(el, LEGEND, root)) continue;
      if (htmlRoots.some((r) => r !== root && r.contains(el))) continue;
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.width * r.height >= rootArea * 0.6) continue;
      const s = getComputedStyle(el);
      if (transparent(s.backgroundColor) && s.backgroundImage === 'none') continue;
      if (clean((el as HTMLElement).innerText).length > 40) continue;
      // A small box next to a word is a legend swatch ("■ Online"), not a bar.
      const parentText = clean((el.parentElement as HTMLElement | null)?.innerText);
      if (r.width <= 32 && r.height <= 32 && wordy(parentText)) continue;
      painted.push(el);
    }
    const bars = painted.filter((b) => !painted.some((o) => o !== b && b.contains(o)));
    const series = new Map<string, ChartRaw['series'][number]>();
    for (const el of bars) {
      const s = getComputedStyle(el);
      const pattern = s.backgroundImage !== 'none';
      const color = pattern ? s.backgroundImage.slice(0, 80) : s.backgroundColor;
      const outlined = px(s.borderTopWidth) > 0 && !transparent(s.borderTopColor);
      const look = [
        Math.round(px(s.borderTopLeftRadius)),
        outlined ? `outlined-${s.borderTopStyle}` : '',
        Math.round(Number(s.opacity || '1') * 10) / 10,
      ].join('|');
      const key = `${look}|${color}`;
      // Words on a bar (not a value like "120" or "Q1") name its series.
      const words = wordy(clean((el as HTMLElement).innerText));
      const acc = series.get(key);
      if (acc) {
        acc.marks++;
        acc.labelled ||= words;
        continue;
      }
      if (series.size >= 30) continue;
      series.set(key, {
        kind: 'bar',
        color,
        look,
        pattern,
        labelled: words,
        marks: 1,
        sample: H.selector(el),
      });
    }
    if (series.size < 2) continue;
    const { container, figure } = containerOf(root);
    charts.push({
      drawing: 'html',
      selector: H.selector(root),
      name: chartName(root, figure),
      html: H.snippet(root),
      series: [...series.values()],
      legend: htmlLegend(root, container, new Set(bars)),
      table: tableNear(container),
      chartLike: true,
    });
  }
  return charts;
}
