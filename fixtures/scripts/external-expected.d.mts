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
export declare const EXTERNAL_BUILDERS: Record<string, () => unknown>;
/** Every external suite, keyed by source id, as the JSON text it should have on disk. */
export declare function buildExternalExpected(): Record<string, string>;
