import { readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { resolveInside, startStaticServer } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { createScanner, type ScannerOptions } from '../../scan.js';
import {
  AuditMappingSchema,
  buildAuditMapping,
  matchAudit,
  scoreAudit,
  type AuditMapping,
  type AuditMatch,
  type AuditScore,
} from './match.js';
import { auditFormatOf, isUrlPage, pageKey, parseAudit, type AuditIssue } from './parse.js';

/**
 * Groups findings under the audit page they belong to. `urlOf` gives the URL a page was scanned
 * at; without it (findings from an earlier report), a saved page matches any finding whose URL
 * path ends with the saved file's path.
 */
export function groupFindingsByAuditPage(
  issues: readonly AuditIssue[],
  findings: readonly Finding[],
  urlOf?: (page: string) => string,
): Map<string, Finding[]> {
  const byPage = new Map<string, Finding[]>();
  const pages = [...new Set(issues.map((i) => i.page))];
  for (const page of pages) {
    const key = pageKey(page);
    const target = isUrlPage(page) ? key : urlOf ? pageKey(urlOf(page)) : undefined;
    const suffix = `/${key}`;
    byPage.set(
      key,
      findings.filter((f) => {
        const found = pageKey(f.page.url);
        if (target) return found === target;
        return decodeURIComponent(new URL(f.page.url).pathname).endsWith(suffix);
      }),
    );
  }
  return byPage;
}

export interface AuditBenchmarkOptions extends Omit<ScannerOptions, 'egress'> {
  /** The sanitized audit: .csv or .json (see docs/audit-import.md). */
  auditFile: string;
  /** A mapping file a person confirmed (from an earlier run). */
  mappingFile?: string;
  /**
   * Findings from an existing Clear A11Y report of the audited pages. When omitted, the pages are
   * scanned now: URLs as they are, saved pages from a local server rooted at the audit file's folder.
   */
  findings?: readonly Finding[];
  onPage?: (page: string, findings: number) => void;
  now?: Date;
}

export interface AuditBenchmarkResult {
  issues: AuditIssue[];
  matches: AuditMatch[];
  score: AuditScore;
  /** The mapping file to write back for a person to confirm (decisions so far kept). */
  mapping: AuditMapping;
}

/** Scores Clear A11Y against a sanitized human audit, entirely on this machine. */
export async function runAuditBenchmark(
  options: AuditBenchmarkOptions,
): Promise<AuditBenchmarkResult> {
  const issues = parseAudit(
    await readFile(options.auditFile, 'utf-8'),
    auditFormatOf(options.auditFile),
  );
  const name = basename(options.auditFile);
  const previous = options.mappingFile
    ? AuditMappingSchema.parse(JSON.parse(await readFile(options.mappingFile, 'utf-8')))
    : undefined;
  const root = dirname(options.auditFile);
  for (const page of new Set(issues.map((i) => i.page)))
    if (!isUrlPage(page) && !resolveInside(root, page))
      throw new Error(`Saved page "${page}" must be inside the audit file's folder`);

  let findingsByPage: Map<string, Finding[]>;
  if (options.findings) {
    findingsByPage = groupFindingsByAuditPage(issues, options.findings);
  } else {
    const pages = [...new Set(issues.map((i) => i.page))];
    const saved = pages.some((p) => !isUrlPage(p));
    const server = saved ? await startStaticServer({ root }) : undefined;
    const urlOf = (page: string) =>
      isUrlPage(page) ? page : (server as NonNullable<typeof server>).url(pageKey(page));
    const scanner = await createScanner({
      ...options,
      config: { ...options.config, output: { screenshots: false, ...options.config?.output } },
    });
    const all: Finding[] = [];
    try {
      for (const page of pages) {
        const { findings } = await scanner.scanUrl(urlOf(page));
        all.push(...findings);
        options.onPage?.(page, findings.length);
      }
    } finally {
      await scanner.close();
      await server?.close();
    }
    findingsByPage = groupFindingsByAuditPage(issues, all, urlOf);
  }
  const matches = matchAudit(issues, findingsByPage, previous);
  return {
    issues,
    matches,
    score: scoreAudit(name, matches, findingsByPage, options.now),
    mapping: buildAuditMapping(name, matches, previous),
  };
}
