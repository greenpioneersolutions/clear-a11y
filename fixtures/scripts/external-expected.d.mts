// Types for external-expected.mjs (a plain Node script so it runs without a build step).
export declare const EXTERNAL_DIR: string;
export declare const EXTERNAL_EXPECTED_DIR: string;
export declare const LAYER_BY_SC: Record<string, string>;
export declare const AAA: Set<string>;
export declare function parseBadReport(
  html: string,
): Array<{ sc: string; level: string; name: string; status: string; failures: string[] }>;
export declare function actScope(testcase: {
  ruleAccessibilityRequirements?: Record<string, { forConformance?: boolean }> | null;
}): string[];
/** Input aspects that mean a person must read for meaning, listen or watch (#187). */
export declare const JUDGMENT_ASPECTS: Set<string>;
/** The split-recall kind of every failed example of an ACT rule, keyed by rule id (#208). */
export declare const ACT_KINDS: Record<string, string>;
/** The layers a failed ACT example can be relabelled to in scoring.json (#400). */
export declare const ACT_LAYER_OVERRIDES: Set<string>;
/** The group ("objective" or "subjective") of an ACT rule from rule-groups.json; throws when it is inconsistent. */
export declare function actGroup(
  ruleId: string,
  groups: Record<string, { group: string; inputAspects?: string[]; override?: string }>,
): string;
/** The autocomplete value of the element with this id, or null when it has none (govuk-patterns). */
export declare function autocompleteOf(html: string, id: string): string | null;
/** The page with the element's autocomplete attribute removed (null) or set to another token. */
export declare function setAutocomplete(html: string, id: string, token: string | null): string;
/** Every govuk-patterns barrier copy as barriers.json describes it, keyed by page path. */
export declare function govukBarrierPages(dir?: string): Record<string, string>;
/** CSV text as rows of fields (RFC 4180 quoting, CRLF or LF, a leading BOM dropped). */
export declare function parseCsv(input: string): string[][];
/** The PACE sample rule: system instruction, request variant and repetition (#502). */
export declare const PACE_SAMPLE: { condition: string; variant: string; rep: number };
/** The scope of a PACE output from its WCAG-mapped checks and their scores (0, 1 or 2). */
export declare function paceScope(checks: Array<{ score: number; wcag: string[] }>): string[];
export declare const EXTERNAL_BUILDERS: Record<string, () => unknown>;
/** Every external suite, keyed by source id, as the JSON text it should have on disk. */
export declare function buildExternalExpected(): Record<string, string>;
