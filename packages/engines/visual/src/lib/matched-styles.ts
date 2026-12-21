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
}

/** A style sheet, from CDP `CSS.styleSheetAdded`. */
export interface SheetInfo {
  sourceURL: string;
  isInline: boolean;
  /** Line in the document where an inline `<style>` starts (0-based). */
  startLine: number;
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
 * The declaration that wins the cascade for each of `properties` (the clip properties by default),
 * from CDP's matched rules (pure). `matchedCSSRules` come lowest precedence first, so a later
 * declaration wins unless the one before it is `!important` and it isn't; the style attribute
 * comes after every rule. Browser (user-agent) rules are left out: they are not something the
 * page's author can change.
 */
export function winningDeclarations<P extends string = ClipProperty>(
  matched: MatchedStylesLike,
  sheets: ReadonlyMap<string, SheetInfo>,
  properties: readonly P[] = CLIP_PROPERTIES as unknown as readonly P[],
): Partial<Record<P, DeclaredValue>> {
  const props = new Set<string>(properties);
  const out: Partial<Record<P, DeclaredValue>> = {};
  const consider = (p: CssPropertyLike, selector: string, source: string | undefined) => {
    if (!props.has(p.name) || p.disabled || p.parsedOk === false) return;
    const name = p.name as P;
    const current = out[name];
    if (current?.important && !p.important) return;
    out[name] = {
      value: p.value,
      selector,
      ...(p.important ? { important: true } : {}),
      ...(source ? { source } : {}),
    };
  };
  for (const m of matched.matchedCSSRules ?? []) {
    if (m.rule.origin !== 'regular') continue;
    const sheet = m.rule.styleSheetId ? sheets.get(m.rule.styleSheetId) : undefined;
    for (const p of m.rule.style.cssProperties) {
      const line = p.range?.startLine ?? m.rule.style.range?.startLine;
      consider(p, m.rule.selectorList.text, sheetSource(sheet, line));
    }
  }
  for (const p of matched.inlineStyle?.cssProperties ?? [])
    consider(p, 'style attribute', undefined);
  return out;
}

/**
 * Reads the winning size, wrap and overflow declarations of probe elements (by id) through CDP
 * (`CSS.getMatchedStylesForNode`), so a finding can name the rule that fixes a box's size. Best
 * effort: an element CDP can't resolve, or a browser without CDP, gives no entry.
 */
export function declaredClipStyles(
  page: Page,
  ids: readonly number[],
): Promise<Map<number, Declarations>> {
  return declaredStyles(page, ids, CLIP_PROPERTIES);
}

/**
 * Reads the winning declarations of `properties` for probe elements (by id) through CDP
 * (`CSS.getMatchedStylesForNode`), with the rule's selector and its file and line. Best effort:
 * an element CDP can't resolve, or a browser without CDP, gives no entry.
 */
export async function declaredStyles<P extends string>(
  page: Page,
  ids: readonly number[],
  properties: readonly P[],
): Promise<Map<number, Partial<Record<P, DeclaredValue>>>> {
  const out = new Map<number, Partial<Record<P, DeclaredValue>>>();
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
    for (const id of ids) {
      try {
        const { result } = await session.send('Runtime.evaluate', {
          expression: `window.__ca11yVisual.element(${Number(id)})`,
        });
        if (!result.objectId) continue;
        const { nodeId } = await session.send('DOM.requestNode', { objectId: result.objectId });
        await session.send('Runtime.releaseObject', { objectId: result.objectId });
        if (!nodeId) continue;
        const matched = await session.send('CSS.getMatchedStylesForNode', { nodeId });
        out.set(id, winningDeclarations(matched as MatchedStylesLike, sheets, properties));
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
