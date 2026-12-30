import type { Finding } from '@clear-a11y/core';
import {
  flowCounts,
  sentence,
  type FlowEngineGap,
  type FlowScanView,
  type FlowView,
} from '../flows.js';
import { escapeHtml, linkOrText } from './escape.js';
import { TIER_LABEL, type RenderedFinding } from './finding.js';

/** Most findings linked under one scan step; the rest are counted. */
export const MAX_FLOW_FINDING_LINKS = 10;
/** Most skipped controls listed under one scan step; the rest are counted. */
const MAX_CONTROLS = 20;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const fact = (term: string, value: string) =>
  `<div class="fact"><dt>${term}</dt><dd>${value}</dd></div>`;

const gapList = (gaps: readonly FlowEngineGap[]) =>
  `<ul class="flow-list">${gaps
    .map((g) => `<li><code>${escapeHtml(g.engine)}</code>: ${escapeHtml(sentence(g.reason))}</li>`)
    .join('')}</ul>`;

function findingLinks(scan: FlowScanView, rendered: ReadonlyMap<Finding, RenderedFinding>): string {
  if (!scan.findings.length) {
    return scan.coverage === 'partly-checked' ? 'None from the engines that ran.' : 'None.';
  }
  const shown = scan.findings.slice(0, MAX_FLOW_FINDING_LINKS);
  const more = scan.findings.length - shown.length;
  const lead =
    scan.coverage === 'partly-checked'
      ? `${scan.findings.length} from the engines that ran:`
      : `${scan.findings.length}:`;
  const items = shown
    .map((f) => {
      const item = rendered.get(f);
      const title = escapeHtml(item?.rule?.title ?? f.ruleId);
      return item
        ? `<li><a href="#finding-${item.n}">Finding ${item.n}: ${title}</a> (${TIER_LABEL[f.tier]})</li>`
        : `<li>${title} (${TIER_LABEL[f.tier]})</li>`;
    })
    .join('');
  const rest =
    more > 0
      ? `<p class="note">And ${more} more. Search the report for <code>${escapeHtml(scan.state)}</code> to find them all.</p>`
      : '';
  return `${lead}<ul class="flow-list">${items}</ul>${rest}`;
}

function renderScan(
  view: FlowView,
  scan: FlowScanView,
  rendered: ReadonlyMap<Finding, RenderedFinding>,
): string {
  const facts = [
    ...(scan.url !== undefined ? [fact('Page', linkOrText(scan.url))] : []),
    ...(scan.coverage !== 'not-scanned' ? [fact('Findings', findingLinks(scan, rendered))] : []),
    ...(scan.enginesNotRun.length
      ? [fact('Engines that did not run', gapList(scan.enginesNotRun))]
      : []),
    ...(scan.enginesIncomplete.length
      ? [fact('Engines that did not finish', gapList(scan.enginesIncomplete))]
      : []),
    ...(scan.errors.length
      ? [
          fact(
            'Errors',
            `<ul class="flow-list">${scan.errors
              .map(
                (e) =>
                  `<li><code>${escapeHtml(e.engine)}</code>: ${escapeHtml(sentence(e.message))}</li>`,
              )
              .join('')}</ul>`,
          ),
        ]
      : []),
    ...(scan.replaysSkipped !== undefined
      ? [fact('Replays skipped', escapeHtml(sentence(scan.replaysSkipped)))]
      : []),
    ...(scan.replaysSaid !== undefined
      ? [fact('Replays', escapeHtml(sentence(scan.replaysSaid)))]
      : []),
    ...(scan.skippedControls.length
      ? [
          fact(
            'Controls not pressed',
            `Their names look like they pay, order, delete or send something, so the scan left them alone:` +
              `<ul class="flow-list">${scan.skippedControls
                .slice(0, MAX_CONTROLS)
                .map(
                  (c) => `<li>“${escapeHtml(c.name)}” <code>${escapeHtml(c.selector)}</code></li>`,
                )
                .join('')}</ul>` +
              (scan.skippedControls.length > MAX_CONTROLS
                ? `<p class="note">And ${scan.skippedControls.length - MAX_CONTROLS} more.</p>`
                : ''),
          ),
        ]
      : []),
  ];
  const id = `flow-${view.n}-step-${scan.step}`;
  return (
    `<li class="flow-scan" data-coverage="${scan.coverage}">` +
    `<h5 id="${id}-h">Step ${scan.step}: <code>${escapeHtml(scan.state)}</code> <span class="flow-status">${scan.label}</span></h5>` +
    `<p class="flow-explain">${escapeHtml(scan.explanation)}</p>` +
    (facts.length ? `<dl class="facts">${facts.join('')}</dl>` : '') +
    `</li>`
  );
}

function renderFlow(view: FlowView, rendered: ReadonlyMap<Finding, RenderedFinding>): string {
  const id = `flow-${view.n}`;
  const result =
    view.status === 'completed'
      ? '<strong>Finished</strong>: every step ran.'
      : `<strong>${escapeHtml(view.statusLabel)}</strong>: ${escapeHtml(sentence(view.reason ?? 'no reason given'))}`;
  const scanned = `${view.scanned} of ${plural(view.scans.length, 'scan step')} scanned${view.partly ? `, ${view.partly} of them only partly checked` : ''}.`;
  const steps = view.steps.length
    ? `<h4 id="${id}-steps-h">Steps that ran (${view.steps.length})</h4>` +
      `<ol class="flow-steps" aria-labelledby="${id}-steps-h">${view.steps
        .map((s) => `<li value="${s.step}">${escapeHtml(s.description)}</li>`)
        .join('')}</ol>`
    : `<h4 id="${id}-steps-h">Steps that ran (0)</h4><p>No step ran.</p>`;
  const scans = view.scans.length
    ? `<h4 id="${id}-scans-h">Scan steps (${view.scans.length})</h4>` +
      `<ul class="flow-scans" aria-labelledby="${id}-scans-h">${view.scans
        .map((s) => renderScan(view, s, rendered))
        .join('')}</ul>`
    : '';
  return (
    `<section class="flow" id="${id}" data-status="${view.status}" aria-labelledby="${id}-h">` +
    `<h3 id="${id}-h">${escapeHtml(view.name)} <span class="count">· ${escapeHtml(view.viewport)}</span></h3>` +
    `<dl class="facts">` +
    fact('Result', result) +
    fact('Scan steps', scanned) +
    fact('Flow id', `<code>${escapeHtml(view.id)}</code>`) +
    (view.file !== undefined ? fact('File', `<code>${escapeHtml(view.file)}</code>`) : '') +
    `</dl>${steps}${scans}</section>`
  );
}

/**
 * The "Recorded flows" section (ADR 0035): each flow, how it ended, the steps that ran in plain
 * words, and for each scan step its findings (linked), the engines that didn't run or finish and
 * why, why replays were skipped and which controls were left alone. A step where an engine didn't
 * run says "Partly checked" in words, never just by colour. Empty when no flow ran.
 */
export function renderFlows(views: readonly FlowView[], items: readonly RenderedFinding[]): string {
  if (!views.length) return '';
  const rendered = new Map(items.map((i) => [i.finding, i]));
  return (
    `<section id="flows" aria-labelledby="flows-h">` +
    `<h2 id="flows-h">Recorded flows (${views.length})</h2>` +
    `<p class="lead">Each recorded flow was replayed in a browser, step by step, and scanned at its scan steps. ` +
    `A step marked “Partly checked” has findings only from the engines that ran there, so barriers the others look for may be missing.</p>` +
    `<p>${plural(views.length, 'flow run')}: ${flowCounts(views)}.</p>` +
    views.map((v) => renderFlow(v, rendered)).join('') +
    `</section>`
  );
}
