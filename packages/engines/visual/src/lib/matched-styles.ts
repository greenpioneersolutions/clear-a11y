import { getCdpSession, type CDPSession, type Page } from '@clear-a11y/browser';
import {
  CLIP_PROPERTIES,
  type ClipProperty,
  type DeclaredValue,
  type Declarations,
} from './clip-cause.js';

/** The parts of a CDP `CSS.CSSProperty` used here. */
export interface CssPropertyLike {
  name: string;
  value: string;
  important?: boolean;
  disabled?: boolean;
  parsedOk?: boolean;
  range?: { startLine: number };
}

/** The parts of a CDP `CSS.RuleMatch` used here. */
export interface RuleMatchLike {
  rule: {
    selectorList: { text: string };
    origin: string;
    styleSheetId?: string;
    style: { cssProperties: CssPropertyLike[]; range?: { startLine: number } };
  };
}

/** The parts of a CDP `CSS.getMatchedStylesForNode` response used here. */
export interface MatchedStylesLike {
  inlineStyle?: { cssProperties: CssPropertyLike[] };
  matchedCSSRules?: RuleMatchLike[];
  /** Rules of the node's pseudo-elements (`before`, `after`, ...). */
  pseudoElements?: { pseudoType: string; matches: RuleMatchLike[] }[];
  /** Rules of the ancestors, nearest first, for inherited properties. */
  inherited?: {
    inlineStyle?: { cssProperties: CssPropertyLike[] };
    matchedCSSRules?: RuleMatchLike[];
  }[];
}

/** A style sheet, from CDP `CSS.styleSheetAdded`. */
export interface SheetInfo {
  sourceURL: string;
  isInline: boolean;
  /** Line in the document where an inline `<style>` starts (0-based). */
  startLine: number;
}

const PROPS = new Set<string>(CLIP_PROPERTIES);

/** Longest style sheet URL kept in evidence: a `data:` sheet is its whole text. */
const MAX_SHEET_URL = 2048;

/**
 * The style sheet's URL and the 1-based line of a declaration in what that URL serves (the page's
 * document for its own `<style>`), for evidence a repo scan maps to source (#192). Undefined for
 * constructed sheets, sheets without a URL, very long (`data:`) URLs and unknown lines. Pure.
 */
export function sheetLocation(
  sheet: SheetInfo | undefined,
  ruleLine?: number,
): { url: string; line: number } | undefined {
  if (!sheet?.sourceURL || ruleLine === undefined) return undefined;
  if (sheet.sourceURL.length > MAX_SHEET_URL || sheet.sourceURL.startsWith('data:'))
    return undefined;
  return { url: sheet.sourceURL, line: sheet.startLine + ruleLine + 1 };
}

/** `shop.css line 14`, or `the page's <style> (line 9)`; undefined for constructed sheets. */
export function sheetSource(sheet: SheetInfo | undefined, ruleLine?: number): string | undefined {
  if (!sheet) return undefined;
  if (sheet.isInline) {
    const line = ruleLine === undefined ? '' : ` (line ${sheet.startLine + ruleLine + 1})`;
    return `the page's <style>${line}`;
  }
  if (!sheet.sourceURL) return undefined;
  let file = sheet.sourceURL;
  try {
    const url = new URL(sheet.sourceURL);
    file = url.pathname.split('/').filter(Boolean).pop() ?? url.host;
  } catch {
    // Not a URL: keep it as it is.
  }
  return ruleLine === undefined ? file : `${file} line ${ruleLine + 1}`;
}

/**
 * The declaration that wins the cascade for each of `props` among `rules` (lowest precedence
 * first) and the style attribute (pure). A later declaration wins unless the one before it is
 * `!important` and it isn't; the style attribute comes after every rule. Browser (user-agent)
 * rules are left out: they are not something the page's author can change.
 */
function winningAmong(
  rules: readonly RuleMatchLike[] | undefined,
  inline: { cssProperties: CssPropertyLike[] } | undefined,
  sheets: ReadonlyMap<string, SheetInfo>,
  props: ReadonlySet<string>,
): Record<string, DeclaredValue> {
  const out: Record<string, DeclaredValue> = {};
  const consider = (
    p: CssPropertyLike,
    selector: string,
    source: string | undefined,
    sheet?: { url: string; line: number },
  ) => {
    if (!props.has(p.name) || p.disabled || p.parsedOk === false) return;
    const current = out[p.name];
    if (current?.important && !p.important) return;
    out[p.name] = {
      value: p.value,
      selector,
      ...(p.important ? { important: true } : {}),
      ...(source ? { source } : {}),
      ...(sheet ? { sheet } : {}),
    };
  };
  // CDP lists each declaration as written (with a source range) and again as the parsed longhand
  // without one (`#c4c4c4` and then `rgb(196, 196, 196)`): the written one is kept.
  const asWritten = (props: readonly CssPropertyLike[]) => {
    const written = new Set(props.filter((p) => p.range).map((p) => p.name));
    return props.filter((p) => p.range || !written.has(p.name));
  };
  for (const m of rules ?? []) {
    if (m.rule.origin !== 'regular') continue;
    const sheet = m.rule.styleSheetId ? sheets.get(m.rule.styleSheetId) : undefined;
    for (const p of asWritten(m.rule.style.cssProperties)) {
      const line = p.range?.startLine ?? m.rule.style.range?.startLine;
      consider(p, m.rule.selectorList.text, sheetSource(sheet, line), sheetLocation(sheet, line));
    }
  }
  for (const p of asWritten(inline?.cssProperties ?? [])) consider(p, 'style attribute', undefined);
  return out;
}

/**
 * The declaration that wins the cascade for each of `properties` (the clip properties by default),
 * from CDP's matched rules (pure). See `winningAmong` for the order.
 */
export function winningDeclarations<P extends string = ClipProperty>(
  matched: MatchedStylesLike,
  sheets: ReadonlyMap<string, SheetInfo>,
  properties?: readonly P[],
): Partial<Record<P, DeclaredValue>> {
  const props = properties ? new Set<string>(properties) : PROPS;
  return winningAmong(matched.matchedCSSRules, matched.inlineStyle, sheets, props) as Partial<
    Record<P, DeclaredValue>
  >;
}

/** The properties that set the color glyphs are painted with. */
const COLOR_PROPS = new Set(['color', '-webkit-text-fill-color']);

/** The declaration that sets an element's (or pseudo-element's) text color. */
export interface ColorSource extends DeclaredValue {
  property: 'color' | '-webkit-text-fill-color';
  /** Set on an ancestor (or, for a pseudo-element, on its element) and inherited. */
  inherited?: boolean;
}

/** Values that take the color from the parent, so the search goes on up the tree. */
const DEFERS = /^(inherit|unset|currentcolor)$/i;

/**
 * Pure: the author declaration that sets the text color of the node, or of its `::before` /
 * `::after` (`pseudo`), from CDP's matched rules: the node's own rules first, then its ancestors'
 * (color is inherited). `-webkit-text-fill-color` wins over `color` when it is set to a color.
 * Undefined when only the browser's own styles set it.
 */
export function colorSource(
  matched: MatchedStylesLike,
  sheets: ReadonlyMap<string, SheetInfo>,
  pseudo?: 'before' | 'after',
): ColorSource | undefined {
  const levels: {
    rules?: readonly RuleMatchLike[];
    inline?: { cssProperties: CssPropertyLike[] };
    inherited: boolean;
  }[] = [];
  if (pseudo)
    levels.push({
      rules: matched.pseudoElements?.find((p) => p.pseudoType === pseudo)?.matches,
      inherited: false,
    });
  levels.push({ rules: matched.matchedCSSRules, inline: matched.inlineStyle, inherited: !!pseudo });
  for (const a of matched.inherited ?? [])
    levels.push({ rules: a.matchedCSSRules, inline: a.inlineStyle, inherited: true });
  for (const level of levels) {
    const won = winningAmong(level.rules, level.inline, sheets, COLOR_PROPS);
    const flag = level.inherited ? { inherited: true } : {};
    const fill = won['-webkit-text-fill-color'];
    if (fill && !DEFERS.test(fill.value.trim()))
      return { ...fill, property: '-webkit-text-fill-color', ...flag };
    const color = won['color'];
    if (color && !DEFERS.test(color.value.trim())) return { ...color, property: 'color', ...flag };
  }
  return undefined;
}

/** A side of a box, for `borderColorSource`. */
export type BoxSide = 'top' | 'right' | 'bottom' | 'left';

/** The declaration that sets a control's border color on one side, or its `box-shadow` ring. */
export interface BoundaryColorSource extends DeclaredValue {
  /** The property as written: `border`, `border-color`, `border-bottom-color`, `box-shadow`... */
  property: string;
}

/**
 * Pure: the property names that can set the border color of `side`, shorthands included. Logical
 * properties are mapped for a horizontal, left-to-right writing mode (the common case).
 */
export function borderColorProperties(side: BoxSide): string[] {
  const logical =
    side === 'top'
      ? ['border-block', 'border-block-color', 'border-block-start', 'border-block-start-color']
      : side === 'bottom'
        ? ['border-block', 'border-block-color', 'border-block-end', 'border-block-end-color']
        : side === 'left'
          ? [
              'border-inline',
              'border-inline-color',
              'border-inline-start',
              'border-inline-start-color',
            ]
          : [
              'border-inline',
              'border-inline-color',
              'border-inline-end',
              'border-inline-end-color',
            ];
  return ['border', 'border-color', `border-${side}`, `border-${side}-color`, ...logical];
}

/**
 * Pure (#194 item 5): the author declaration that wins the cascade for the border color of `side`
 * (or, with `'ring'`, for `box-shadow`), as written: a shorthand such as `border: 1px solid #ddd`
 * and the longhand `border-bottom-color` compete for the same color, so they are one slot here. A
 * later declaration wins unless the one before it is `!important` and it isn't; the style
 * attribute comes after every rule. CDP lists each declaration as written (with a source range)
 * and again as parsed longhands without one; in a rule that has written ones, only those count.
 * Browser rules are left out. Undefined when only the browser's own styles set it.
 */
export function borderColorSource(
  matched: MatchedStylesLike,
  sheets: ReadonlyMap<string, SheetInfo>,
  side: BoxSide | 'ring',
): BoundaryColorSource | undefined {
  const names = new Set(side === 'ring' ? ['box-shadow'] : borderColorProperties(side));
  let out: BoundaryColorSource | undefined;
  const consider = (
    list: readonly CssPropertyLike[],
    selector: string,
    sheet?: SheetInfo,
    ruleLine?: number,
  ) => {
    const written = list.some((p) => p.range) ? list.filter((p) => p.range) : list;
    for (const p of written) {
      if (!names.has(p.name) || p.disabled || p.parsedOk === false) continue;
      if (out?.important && !p.important) continue;
      const line = p.range?.startLine ?? ruleLine;
      const source = sheetSource(sheet, line);
      const at = sheetLocation(sheet, line);
      out = {
        property: p.name,
        value: p.value,
        selector,
        ...(p.important ? { important: true } : {}),
        ...(source ? { source } : {}),
        ...(at ? { sheet: at } : {}),
      };
    }
  };
  for (const m of matched.matchedCSSRules ?? []) {
    if (m.rule.origin !== 'regular') continue;
    const sheet = m.rule.styleSheetId ? sheets.get(m.rule.styleSheetId) : undefined;
    consider(
      m.rule.style.cssProperties,
      m.rule.selectorList.text,
      sheet,
      m.rule.style.range?.startLine,
    );
  }
  consider(matched.inlineStyle?.cssProperties ?? [], 'style attribute');
  return out;
}

/**
 * Reads the winning size, wrap and overflow declarations of probe elements (by id) through CDP
 * (`CSS.getMatchedStylesForNode`), so a finding can name the rule that fixes a box's size. Best
 * effort: an element CDP can't resolve, or a browser without CDP, gives no entry.
 */
export async function declaredClipStyles(
  page: Page,
  ids: readonly number[],
): Promise<Map<number, Declarations>> {
  return readMatchedStyles(page, ids, (matched, sheets) => winningDeclarations(matched, sheets));
}

/**
 * Reads the winning declarations of `properties` for probe elements (by id) through CDP, with the
 * rule's selector and its file and line. Best effort, like `declaredClipStyles`.
 */
export async function declaredStyles<P extends string>(
  page: Page,
  ids: readonly number[],
  properties: readonly P[],
): Promise<Map<number, Partial<Record<P, DeclaredValue>>>> {
  return readMatchedStyles(page, ids, (matched, sheets) =>
    winningDeclarations(matched, sheets, properties),
  );
}

/**
 * Reads probe elements' (by id) matched styles through CDP (`CSS.getMatchedStylesForNode`) and
 * turns each into what `read` returns. Best effort: an element CDP can't resolve, or a browser
 * without CDP, gives no entry; `read` returning undefined gives none either.
 */
export async function readMatchedStyles<T>(
  page: Page,
  ids: readonly number[],
  read: (
    matched: MatchedStylesLike,
    sheets: ReadonlyMap<string, SheetInfo>,
    id: number,
  ) => T | undefined,
): Promise<Map<number, T>> {
  const out = new Map<number, T>();
  if (!ids.length) return out;
  let session: CDPSession;
  try {
    session = await getCdpSession(page);
  } catch {
    return out;
  }
  const sheets = new Map<string, SheetInfo>();
  session.on('CSS.styleSheetAdded', ({ header }) => {
    sheets.set(header.styleSheetId, {
      sourceURL: header.sourceURL,
      isInline: header.isInline,
      startLine: header.startLine,
    });
  });
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    await session.send('DOM.getDocument', { depth: 0 });
    for (const id of new Set(ids)) {
      try {
        const { result } = await session.send('Runtime.evaluate', {
          expression: `window.__ca11yVisual.element(${Number(id)})`,
        });
        if (!result.objectId) continue;
        const { nodeId } = await session.send('DOM.requestNode', { objectId: result.objectId });
        await session.send('Runtime.releaseObject', { objectId: result.objectId });
        if (!nodeId) continue;
        const matched = await session.send('CSS.getMatchedStylesForNode', { nodeId });
        const value = read(matched as MatchedStylesLike, sheets, id);
        if (value !== undefined) out.set(id, value);
      } catch {
        // This element only: it may be gone, or in a frame CDP can't reach from this session.
      }
    }
  } catch {
    // No DOM or CSS domain: the findings keep the general fix.
  } finally {
    await session.send('CSS.disable').catch(() => undefined);
    await session.send('DOM.disable').catch(() => undefined);
    await session.detach().catch(() => undefined);
  }
  return out;
}
