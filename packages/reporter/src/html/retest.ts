import type { FixCheck, LocateMethod, RetestItem, RetestSummary } from '@clear-a11y/core';
import {
  previousLabel,
  RETEST_LABEL,
  RETEST_MARK,
  RETEST_MEANING,
  RETEST_ORDER,
  retestHeadline,
} from '../retest/labels.js';
import type { RuleInfo } from '../rules.js';
import { escapeHtml, linkOrText } from './escape.js';
import type { RenderedFinding } from './finding.js';

const LOCATED: Record<LocateMethod, string> = {
  selector: 'its selector',
  source: 'its source file and line',
  'role-name': 'its role and accessible name',
  text: 'its text',
  none: 'not found',
};

/**
 * A decorative check mark or cross. Drawn with CSS generated content on an empty, aria-hidden
 * span: the label next to it carries the meaning, and contrast checkers see no text to measure.
 */
const mark = (text: string) =>
  `<span class="rt-mark" aria-hidden="true" data-mark="${text}"></span>`;

function checkLine(c: FixCheck): string {
  const [sym, word] =
    c.passed === true
      ? ['✓', 'Pass']
      : c.passed === false
        ? ['✗', 'Fail']
        : ['?', 'Could not decide'];
  return `<li>${mark(sym)}<strong>${word}:</strong> ${escapeHtml(c.label)}${c.detail ? ` <span class="note">${escapeHtml(c.detail)}</span>` : ''}</li>`;
}

function fact(term: string, value: string): string {
  return `<div><dt>${term}</dt><dd>${value}</dd></div>`;
}

function renderItem(
  item: RetestItem,
  rules: ReadonlyMap<string, RuleInfo>,
  anchors: ReadonlyMap<string, number>,
): string {
  const p = item.previous;
  const title = rules.get(p.ruleId)?.title ?? p.ruleId;
  const state = p.page.state !== 'default' ? ` · State: ${escapeHtml(p.page.state)}` : '';
  const moved =
    item.currentSelector && item.currentSelector !== p.target.selector
      ? `<br>Now: <code>${escapeHtml(item.currentSelector)}</code>`
      : '';
  const now = item.currentFindingIds
    .map((id) => anchors.get(id))
    .filter((n): n is number => n !== undefined)
    .map((n) => `<a href="#finding-${n}">finding ${n}</a>`);
  const facts = [
    fact(
      'Element',
      `<code>${escapeHtml(p.source ? `${p.source.file}:${p.source.line}` : p.target.selector)}</code>${moved}<br>${linkOrText(p.page.url)}${state} · Viewport: ${escapeHtml(p.page.viewport)}`,
    ),
    fact('Found again by', escapeHtml(LOCATED[item.locatedBy])),
    fact('What happened', escapeHtml(item.note)),
    item.checks.length
      ? fact('Fix checks', `<ul class="rt-checks">${item.checks.map(checkLine).join('')}</ul>`)
      : '',
    now.length ? fact('In this report', now.join(', ')) : '',
    item.question ? fact('Question for you', escapeHtml(item.question)) : '',
  ].join('');
  return (
    `<li class="rt-item" data-status="${item.status}">` +
    `<p class="rt-head"><span class="rt-status">${mark(RETEST_MARK[item.status])}${RETEST_LABEL[item.status]}</span> ` +
    `<span class="rt-title">${escapeHtml(title)}</span>${item.manual ? ' <span class="note">(logged by a tester)</span>' : ''}</p>` +
    `<p class="message">${escapeHtml(p.message)}</p>` +
    `<dl class="facts">${facts}</dl></li>`
  );
}

/**
 * The "Since your last report" section (ADR 0008): counts per retest status with check marks,
 * every previous finding with what happened to it, and the findings that are new in this report.
 */
export function renderRetest(
  retest: RetestSummary,
  items: readonly RenderedFinding[],
  rules: ReadonlyMap<string, RuleInfo>,
): string {
  const anchors = new Map(items.map((i) => [i.finding.id, i.n]));
  const p = retest.previous;
  const review = p.review
    ? ` and ${escapeHtml(String(p.manualFindings ?? 0))} manual finding(s) from the guided review ${escapeHtml(p.review)}`
    : '';
  const counts = RETEST_ORDER.map(
    (s) =>
      `<li data-status="${s}"><span class="rt-status">${mark(RETEST_MARK[s])}${RETEST_LABEL[s]}: ${retest.counts[s] ?? 0}</span> <span class="note">${escapeHtml(RETEST_MEANING[s])}</span></li>`,
  ).join('');
  const order = (i: RetestItem) => RETEST_ORDER.indexOf(i.status);
  const sorted = [...retest.items].sort(
    (a, b) =>
      order(a) - order(b) ||
      a.previous.ruleId.localeCompare(b.previous.ruleId) ||
      a.previous.target.selector.localeCompare(b.previous.target.selector),
  );
  const list = sorted.length
    ? `<ol class="rt-items">${sorted.map((i) => renderItem(i, rules, anchors)).join('')}</ol>`
    : '<p>The previous report had no findings.</p>';
  const fresh = retest.newFindingIds
    .map((id) => items.find((i) => i.finding.id === id))
    .filter((i): i is RenderedFinding => !!i)
    .map(
      (i) =>
        `<li><a href="#finding-${i.n}">${escapeHtml(i.rule?.title ?? i.finding.ruleId)}</a> on <code>${escapeHtml(i.finding.target.selector)}</code></li>`,
    );
  return (
    `<section id="since-last" aria-labelledby="since-last-h">` +
    `<h2 id="since-last-h">Since your last report</h2>` +
    `<p>${escapeHtml(retestHeadline(retest))} Compared with ${escapeHtml(previousLabel(retest))}${review}.</p>` +
    `<ul class="rt-counts">${counts}</ul>` +
    `<h3 id="since-last-items-h">Previous findings (${retest.items.length})</h3>` +
    list +
    `<h3 id="since-last-new-h">New since your last report (${fresh.length})</h3>` +
    (fresh.length ? `<ul class="rt-new">${fresh.join('')}</ul>` : '<p>No new findings.</p>') +
    `</section>`
  );
}
