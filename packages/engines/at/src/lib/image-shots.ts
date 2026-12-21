/**
 * Screenshot crops for alt text findings (#191 item 5). An `at/alt-text-suspicious` finding says
 * the alt text describes nothing; a reviewer, a fix pull request or an AI judge then needs to
 * see the image to say what the alt text should be. The engine crops the image itself, as it
 * crops violations, at most `MAX_IMAGE_SCREENSHOTS` per page view.
 */
import { captureElement, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';

/** Image crops per page view, on top of the engine's violation and reading-order crops. */
export const MAX_IMAGE_SCREENSHOTS = 5;

/** Rules whose findings are about what an image shows, so they carry a crop of it. */
export const IMAGE_CROP_RULES: ReadonlySet<string> = new Set(['at/alt-text-suspicious']);

/**
 * Pure: the findings to crop, in page order: image findings without a screenshot yet, one per
 * selector, at most `max`.
 */
export function imageCropTargets(findings: readonly Finding[], max = MAX_IMAGE_SCREENSHOTS) {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    if (out.length >= max) break;
    if (!IMAGE_CROP_RULES.has(f.ruleId) || f.evidence.screenshot) continue;
    if (seen.has(f.target.selector)) continue;
    seen.add(f.target.selector);
    out.push(f);
  }
  return out;
}

/**
 * Takes a crop of the image of each alt text finding and sets `evidence.screenshot`. Runs before
 * any probe changes the page. Does nothing when screenshots are off (`captureElement` checks).
 */
export async function addImageScreenshots(ctx: PageContext, findings: Finding[]): Promise<void> {
  if (!ctx.config.output.screenshots) return;
  for (const f of imageCropTargets(findings)) {
    const shot = await captureElement(ctx, f.target.selector, f.ruleId.replace('/', '-'));
    if (shot) f.evidence.screenshot = shot;
  }
}
