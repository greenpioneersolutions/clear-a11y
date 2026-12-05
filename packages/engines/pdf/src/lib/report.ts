/**
 * Parsing veraPDF's machine-readable report (`verapdf --format json`). Pure: no files, no
 * processes, so it unit-tests against recorded reports.
 *
 * The shape (veraPDF 1.26 and later):
 *   { report: { jobs: [ { itemDetails: { name }, taskException?, validationResult: [ {
 *       profileName, compliant, details: { ruleSummaries: [ { specification, clause, testNumber,
 *         status, description, object, tags?, checks: [ { status, context, errorMessage? } ] } ] }
 *   } ] } ] } }
 *
 * Older releases give `validationResult` as one object instead of an array; both are read.
 */

/** One failed check of a rule: where in the PDF it failed. */
export interface PdfCheck {
  /** veraPDF's object path, e.g. `root/document[0]/pages[1](9 0 obj PDPage)/contentStream[0]...`. */
  context: string;
  message?: string;
}

/** One rule of the validation profile that failed. */
export interface PdfRuleFailure {
  /** "ISO 14289-1:2014" (PDF/UA-1), or "WCAG 2.2" style for the WCAG machine profile's own rules. */
  specification: string;
  clause: string;
  testNumber: number;
  description: string;
  /** veraPDF object type the rule tests, e.g. "SEFigure". */
  object: string;
  tags: string[];
  /** How many checks failed (can be more than `checks` lists). */
  failedChecks: number;
  checks: PdfCheck[];
}

/** The result for one PDF file. */
export interface PdfValidation {
  /** The file path veraPDF was given. */
  file: string;
  /** The profile veraPDF used, e.g. "PDF/UA-1 validation profile". */
  profile?: string;
  compliant: boolean;
  failures: PdfRuleFailure[];
  /** veraPDF could not read the file (not a PDF, damaged, encrypted). */
  error?: string;
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function parseRule(raw: unknown): PdfRuleFailure | undefined {
  const r = obj(raw);
  if (!r || (r['status'] !== undefined && r['status'] !== 'failed')) return undefined;
  const clause = str(r['clause']);
  if (!clause) return undefined;
  const checks = arr(r['checks'])
    .map(obj)
    .filter((c): c is Record<string, unknown> => !!c && c['status'] !== 'passed')
    .map((c) => {
      const message = str(c['errorMessage']);
      return { context: str(c['context']) ?? '', ...(message ? { message } : {}) };
    });
  const failed = Number(r['failedChecks']);
  return {
    specification: str(r['specification']) ?? '',
    clause,
    testNumber: Number(r['testNumber']) || 0,
    description: str(r['description']) ?? '',
    object: str(r['object']) ?? '',
    tags: arr(r['tags']).filter((t): t is string => typeof t === 'string'),
    failedChecks: Number.isFinite(failed) && failed > 0 ? failed : Math.max(1, checks.length),
    checks,
  };
}

function parseJob(raw: unknown): PdfValidation | undefined {
  const job = obj(raw);
  if (!job) return undefined;
  const file = str(obj(job['itemDetails'])?.['name']) ?? '';
  const exception = obj(job['taskException']);
  if (exception) {
    const message = str(exception['exceptionMessage']) ?? str(exception['type']) ?? 'unknown error';
    return { file, compliant: false, failures: [], error: message };
  }
  const results = arr(job['validationResult']).map(obj).filter(Boolean) as Record<
    string,
    unknown
  >[];
  if (!results.length)
    return { file, compliant: false, failures: [], error: 'no validation result' };
  const failures = results.flatMap((v) =>
    arr(obj(v['details'])?.['ruleSummaries'])
      .map(parseRule)
      .filter((f): f is PdfRuleFailure => !!f),
  );
  const profile = str(results[0]?.['profileName']);
  return {
    file,
    ...(profile ? { profile } : {}),
    compliant: results.every((v) => v['compliant'] === true),
    failures,
  };
}

/**
 * Reads a veraPDF JSON report into one result per file. Throws when the text isn't a veraPDF
 * report at all (the caller turns that into a skipped-PDF message).
 */
export function parseVeraPdfReport(text: string): PdfValidation[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`veraPDF did not return a JSON report: ${text.trim().slice(0, 200)}`);
  }
  const jobs = obj(obj(data)?.['report'])?.['jobs'];
  if (!Array.isArray(jobs)) throw new Error('veraPDF returned JSON without report.jobs');
  return jobs.map(parseJob).filter((j): j is PdfValidation => !!j);
}

/** The 1-based PDF page a check failed on, when its context names a page. */
export function pdfPageOf(context: string): number | undefined {
  const m = /(?:^|\/)pages\[(\d+)\]/.exec(context);
  return m ? Number(m[1]) + 1 : undefined;
}
