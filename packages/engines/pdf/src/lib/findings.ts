import { createFinding, type Finding, type SourceLocation } from '@clear-a11y/core';
import { RULES_BY_ID } from '../rules/index.js';
import { ENGINE_NAME } from './engine-name.js';
import { mapRule, veraRuleId } from './mapping.js';
import { pdfPageOf, type PdfRuleFailure, type PdfValidation } from './report.js';

/** Findings about a PDF are reported on the PDF itself: one "page" per document. */
export const PDF_STATE = 'document';
export const PDF_VIEWPORT = 'none';

/** Contexts kept per veraPDF rule in a finding's evidence. */
const MAX_CONTEXTS = 5;

const CONFIDENCE: Record<string, number> = { violation: 0.95, likely: 0.8 };

export interface PdfFindingOptions {
  /** The PDF's URL, or `repo:<path>` for a PDF in a repo. Findings are reported on it. */
  url: string;
  /** The page that links to the PDF, for evidence. */
  linkedFrom?: string;
  /** Repo PDFs: the file, so findings show up at a source location. */
  source?: SourceLocation;
}

export interface PdfFindingsResult {
  findings: Finding[];
  /** veraPDF rules that failed but have no sound WCAG mapping (e.g. "7.21.4.1-1"). */
  unmapped: string[];
}

interface Group {
  ruleId: string;
  wcag: Set<string>;
  pdfPage?: number;
  checks: Array<{
    rule: string;
    specification: string;
    description: string;
    failed: number;
    contexts: string[];
    messages: string[];
  }>;
}

const fileName = (url: string) => {
  const path = url.replace(/^repo:/, '').split(/[?#]/)[0] ?? url;
  try {
    return decodeURIComponent(path.split('/').pop() || path);
  } catch {
    return path.split('/').pop() || path;
  }
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sentence = (s: string) => (s && !/[.!?]$/.test(s.trim()) ? `${s.trim()}.` : s.trim());

/**
 * Turns one PDF's veraPDF result into findings: one per Clear A11Y rule and location (a PDF page
 * when veraPDF names one, otherwise the whole document), each listing the veraPDF rules behind it.
 * Pure: unit-tested without veraPDF.
 */
export function toPdfFindings(
  validation: PdfValidation,
  options: PdfFindingOptions,
): PdfFindingsResult {
  const groups = new Map<string, Group>();
  const unmapped = new Set<string>();
  const add = (failure: PdfRuleFailure, contexts: string[], pdfPage?: number) => {
    const mapping = mapRule(failure, contexts[0] ?? '');
    if (!mapping) {
      unmapped.add(veraRuleId(failure));
      return;
    }
    const key = `${mapping.ruleId}|${pdfPage ?? ''}`;
    const group = groups.get(key) ?? {
      ruleId: mapping.ruleId,
      wcag: new Set<string>(),
      ...(pdfPage ? { pdfPage } : {}),
      checks: [],
    };
    for (const sc of mapping.wcag) group.wcag.add(sc);
    const messages = [
      ...new Set(
        failure.checks
          .filter((c) => contexts.includes(c.context))
          .map((c) => c.message)
          .filter((m): m is string => !!m),
      ),
    ];
    group.checks.push({
      rule: veraRuleId(failure),
      specification: failure.specification,
      description: failure.description,
      // veraPDF lists at most 100 failed checks per rule; without a list, use its count.
      failed: contexts.length || failure.failedChecks,
      contexts: contexts.slice(0, MAX_CONTEXTS),
      messages: messages.slice(0, MAX_CONTEXTS),
    });
    groups.set(key, group);
  };

  for (const failure of validation.failures) {
    // Split a rule's failed checks by PDF page; checks with no page are about the document.
    const byPage = new Map<number | undefined, string[]>();
    for (const check of failure.checks) {
      const page = pdfPageOf(check.context);
      byPage.set(page, [...(byPage.get(page) ?? []), check.context]);
    }
    if (!byPage.size) byPage.set(undefined, []);
    for (const [page, contexts] of byPage) add(failure, contexts, page);
  }

  const name = fileName(options.url);
  const findings = [...groups.values()]
    .sort((a, b) => (a.pdfPage ?? 0) - (b.pdfPage ?? 0) || a.ruleId.localeCompare(b.ruleId))
    .map((g) => {
      const meta = RULES_BY_ID.get(g.ruleId);
      const tier = meta?.tier ?? 'likely';
      const where = g.pdfPage ? `page ${g.pdfPage}` : 'document';
      const failed = g.checks.reduce((n, c) => n + c.failed, 0);
      const first = g.checks[0];
      return createFinding({
        ruleId: g.ruleId,
        wcag: [...g.wcag],
        tier,
        confidence: CONFIDENCE[tier] ?? 0.8,
        engine: ENGINE_NAME,
        page: { url: options.url, state: PDF_STATE, viewport: PDF_VIEWPORT },
        target: { selector: where, name },
        evidence: {
          data: {
            pdf: options.url,
            ...(g.pdfPage ? { pdfPage: g.pdfPage } : {}),
            ...(options.linkedFrom ? { linkedFrom: options.linkedFrom } : {}),
            ...(validation.profile ? { profile: validation.profile } : {}),
            verapdf: g.checks,
          },
        },
        ...(options.source ? { source: options.source } : {}),
        message: `${meta?.title ?? g.ruleId} (${name}, ${where}): ${sentence(first?.description ?? '')} veraPDF rule${g.checks.length === 1 ? '' : 's'} ${g.checks.map((c) => c.rule).join(', ')} failed ${plural(failed, 'time')}.`,
        ...(meta ? { fix: meta.fix } : {}),
      });
    });
  return { findings, unmapped: [...unmapped].sort() };
}
