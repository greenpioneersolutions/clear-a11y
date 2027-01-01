/**
 * The virtual screen reader's `at/reading-order` check on its own, for callers that run it in
 * another layout than the scan's (the runner's pass at 320 CSS px, #199 lead 2). It reads the page
 * as engine-at does and keeps only the reading-order findings, with their screenshot crops taken
 * in the layout the page is in. Import from `@clear-a11y/engine-at/reading-order`.
 */
import type { PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { parseAtConfig } from './lib/config.js';
import { addOrderScreenshots } from './lib/order-shots.js';
import { virtualFindings } from './lib/virtual-checks.js';
import type { VirtualReading } from './lib/spoken.js';
import { readWithVirtualScreenReader } from './lib/virtual-reader.js';
import { readingOrderRule } from './rules/reading-order.js';

export const READING_ORDER_RULE_ID = readingOrderRule.id;

/**
 * Reads the page in `ctx` with the virtual screen reader and returns its `at/reading-order`
 * findings, named after `ctx.viewport`. Nothing when `at.virtualScreenReader` is off. A read that
 * fails or stops at `at.virtualMaxStops` is reported with `ctx.reportIncomplete` for this rule.
 */
export async function readReadingOrder(ctx: PageContext): Promise<Finding[]> {
  const config = parseAtConfig(ctx.config.at);
  if (!config.virtualScreenReader) return [];
  let reading: VirtualReading;
  try {
    reading = await readWithVirtualScreenReader(ctx.page, { maxStops: config.virtualMaxStops });
  } catch (e) {
    ctx.log.warn(`engine-at: the virtual screen reader could not read ${ctx.url}: ${String(e)}`);
    ctx.reportIncomplete?.('incomplete', { ruleId: READING_ORDER_RULE_ID });
    return [];
  }
  if (reading.truncated) ctx.reportIncomplete?.('cap', { ruleId: READING_ORDER_RULE_ID });
  const findings = virtualFindings(ctx, reading).filter((f) => f.ruleId === READING_ORDER_RULE_ID);
  await addOrderScreenshots(ctx, findings);
  return findings;
}
