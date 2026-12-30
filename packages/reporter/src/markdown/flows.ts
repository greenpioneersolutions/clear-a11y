import type { ScanResult } from '@clear-a11y/core';
import { flowCounts, flowViews, sentence, type FlowScanView } from '../flows.js';
import { escapeMarkdown, markdownCode } from './escape.js';

export interface FlowsMarkdownOptions {
  /** Heading level of the section (2 to 5, default 3); each flow is one level below. */
  level?: number;
  /** Most steps listed per flow (default 50). The rest are counted. */
  maxSteps?: number;
  /** Most skipped controls listed per scan step (default 20). */
  maxControls?: number;
}

function scanLines(scan: FlowScanView, maxControls: number): string[] {
  const out = [
    `- Step ${scan.step}, state ${markdownCode(scan.state, 120, false)}: ${escapeMarkdown(scan.explanation, 500)}`,
  ];
  for (const e of scan.enginesNotRun)
    out.push(
      `  - Did not run: ${markdownCode(e.engine, 40, false)}, because ${escapeMarkdown(sentence(e.reason), 300)}`,
    );
  for (const e of scan.enginesIncomplete)
    out.push(
      `  - Did not finish: ${markdownCode(e.engine, 40, false)}, because ${escapeMarkdown(sentence(e.reason), 300)}`,
    );
  for (const e of scan.errors)
    out.push(
      `  - Error: ${markdownCode(e.engine, 40, false)}: ${escapeMarkdown(sentence(e.message), 300)}`,
    );
  if (scan.replaysSkipped !== undefined)
    out.push(`  - Replays skipped: ${escapeMarkdown(sentence(scan.replaysSkipped), 500)}`);
  if (scan.replaysSaid !== undefined)
    out.push(`  - Replays: ${escapeMarkdown(sentence(scan.replaysSaid), 300)}`);
  if (scan.skippedControls.length) {
    const shown = scan.skippedControls.slice(0, maxControls);
    const more = scan.skippedControls.length - shown.length;
    out.push(
      `  - Controls not pressed (their names look like they pay, order, delete or send something): ${shown
        .map((c) => `"${escapeMarkdown(c.name, 80)}" (${markdownCode(c.selector, 80, false)})`)
        .join(', ')}${more > 0 ? `, and ${more} more` : ''}.`,
    );
  }
  return out;
}

/**
 * The recorded flows of a scan as Markdown (ADR 0035): for each flow, how it ended, the steps
 * that ran and what each scan step checked. Empty when no flow ran. Every value is escaped like
 * page text; typed values were redacted before the report saw them (ADR 0036).
 */
export function flowsMarkdown(result: ScanResult, options: FlowsMarkdownOptions = {}): string[] {
  const views = flowViews(result);
  if (!views.length) return [];
  const level = Math.min(5, Math.max(2, options.level ?? 3));
  const maxSteps = Math.max(0, options.maxSteps ?? 50);
  const maxControls = Math.max(0, options.maxControls ?? 20);
  const h = '#'.repeat(level);
  const out = [
    `${h} Recorded flows (${views.length}: ${flowCounts(views)})`,
    '',
    'Each flow was replayed in a browser and scanned at its scan steps. A partly checked step has findings only from the engines that ran there.',
    '',
  ];
  for (const v of views) {
    out.push(
      `${h}# ${escapeMarkdown(v.name, 200)} (${markdownCode(v.id, 60, false)}, ${escapeMarkdown(v.viewport, 40)})`,
      '',
      escapeMarkdown(v.summary, 800),
      '',
    );
    if (v.steps.length) {
      out.push('Steps that ran:', '');
      for (const s of v.steps.slice(0, maxSteps))
        out.push(`- Step ${s.step}: ${escapeMarkdown(s.description, 300)}`);
      if (v.steps.length > maxSteps) out.push(`- … and ${v.steps.length - maxSteps} more.`);
      out.push('');
    }
    if (v.scans.length) {
      out.push('Scan steps:', '');
      for (const scan of v.scans) out.push(...scanLines(scan, maxControls));
      out.push('');
    }
  }
  return out;
}
