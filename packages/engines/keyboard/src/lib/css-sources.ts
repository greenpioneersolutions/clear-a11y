import { getCdpSession, type CDPSession, type Page } from '@clear-a11y/browser';
import {
  pickFocusStyleRules,
  type CdpRuleMatch,
  type CdpSheetHeader,
  type FocusStyleRule,
} from './focus-style.js';

/**
 * Reads the CSS rules behind the focused element's focus style through the Chrome DevTools
 * Protocol (#192 item 3), so a finding can name the rule that removes the outline: selector,
 * stylesheet and line. One CDP session per page state, opened on first use. Chromium only: on
 * other browsers, or when a call fails, it reads nothing.
 */
export class FocusStyleReader {
  private session: CDPSession | null = null;
  private failed = false;
  private readonly sheets = new Map<string, CdpSheetHeader>();

  constructor(private readonly page: Page) {}

  private async open(): Promise<CDPSession | null> {
    if (this.session || this.failed) return this.session;
    try {
      const s = await getCdpSession(this.page);
      s.on('CSS.styleSheetAdded', (e: { header: { styleSheetId: string } & CdpSheetHeader }) => {
        this.sheets.set(e.header.styleSheetId, {
          sourceURL: e.header.sourceURL,
          startLine: e.header.startLine,
        });
      });
      await s.send('DOM.enable');
      await s.send('CSS.enable');
      await s.send('DOM.getDocument', { depth: 0 });
      this.session = s;
    } catch {
      this.failed = true;
    }
    return this.session;
  }

  /**
   * The rules that style the outline, border or box shadow of the element that has focus now,
   * with `:focus` and `:focus-visible` forced on while they are read. Empty when it can't tell.
   */
  async readActive(): Promise<FocusStyleRule[]> {
    const s = await this.open();
    if (!s) return [];
    try {
      const { result } = await s.send('Runtime.evaluate', {
        expression: 'window.__clearA11y && window.__clearA11y.deepActive()',
      });
      if (!result.objectId) return [];
      const { nodeId } = await s.send('DOM.requestNode', { objectId: result.objectId });
      await s.send('CSS.forcePseudoState', {
        nodeId,
        forcedPseudoClasses: ['focus', 'focus-visible'],
      });
      try {
        const matched = await s.send('CSS.getMatchedStylesForNode', { nodeId });
        return pickFocusStyleRules(
          (matched.matchedCSSRules ?? []) as unknown as CdpRuleMatch[],
          this.sheets,
        );
      } finally {
        await s.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      }
    } catch {
      return [];
    }
  }

  async close(): Promise<void> {
    await this.session?.detach().catch(() => undefined);
    this.session = null;
  }
}
