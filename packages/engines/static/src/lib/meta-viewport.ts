import { createFinding, type Finding, type PageRef } from '@clear-a11y/core';
import {
  metaViewportZoomBlockedRule,
  viewportBlocksZoom,
} from '../rules/meta-viewport-zoom-blocked.js';
import { ENGINE_NAME } from './map-axe.js';

/** A `<meta name="viewport">` of the top-level document. */
export interface MetaViewport {
  selector: string;
  content: string;
  html: string;
}

/**
 * Runs inside the page (Playwright `page.evaluate`, or directly in an extension). Must be
 * self-contained. Requires `window.__clearA11y`. Lists the viewport meta tags that have content.
 */
export function collectMetaViewports(): MetaViewport[] {
  return Array.from(document.querySelectorAll('meta[name="viewport" i][content]')).map((el) => ({
    selector: window.__clearA11y ? window.__clearA11y.selector(el) : 'meta[name="viewport"]',
    content: el.getAttribute('content') ?? '',
    html: el.outerHTML.slice(0, 300),
  }));
}

/** axe-core's own rule for the same check (it reads numbers, `no` and `yes`, not unknown values). */
const AXE_RULE = 'static/meta-viewport';

/**
 * Pure: findings for viewport meta tags that block zooming to 200%, for the forms axe-core does
 * not report (unknown values such as `user-scalable=invalid` or `maximum-scale=no`). A tag axe
 * already reported is left to axe, so one tag gives one finding.
 */
export function metaViewportFindings(
  metas: readonly MetaViewport[],
  page: PageRef,
  axeFindings: readonly Finding[],
): Finding[] {
  const byAxe = new Set(
    axeFindings
      .filter((f) => f.ruleId === AXE_RULE)
      .flatMap((f) => [f.target.selector, String(f.evidence.data?.['axeSelector'] ?? '')]),
  );
  // axe names the tag by its own selector; when it couldn't be mapped, any axe result on the page
  // is about the same (usually only) viewport tag.
  const axeOnPage = axeFindings.some((f) => f.ruleId === AXE_RULE);
  const out: Finding[] = [];
  for (const meta of metas) {
    const block = viewportBlocksZoom(meta.content);
    if (!block) continue;
    if (byAxe.has(meta.selector) || (axeOnPage && metas.length === 1)) continue;
    const what =
      block.property === 'user-scalable'
        ? `\`user-scalable=${block.value}\` turns pinch zoom off (browsers treat values they don't recognize as "no")`
        : `\`maximum-scale=${block.value}\` limits zoom to ${Math.round(block.scale * 100)}%${block.scale === 0 ? " (browsers treat values they don't recognize as 0)" : ''}`;
    out.push(
      createFinding({
        ruleId: metaViewportZoomBlockedRule.id,
        wcag: metaViewportZoomBlockedRule.wcag,
        tier: metaViewportZoomBlockedRule.tier,
        confidence: 0.95,
        engine: ENGINE_NAME,
        page,
        target: { selector: meta.selector },
        message: `The viewport meta tag stops people zooming in: ${what}. People with low vision on phones and tablets cannot enlarge text to 200%.`,
        fix: metaViewportZoomBlockedRule.fix,
        evidence: {
          html: meta.html,
          data: { content: meta.content, property: block.property, value: block.value },
        },
      }),
    );
  }
  return out;
}
