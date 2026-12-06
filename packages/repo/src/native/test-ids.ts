import type { Finding, SourceLocation } from '@clear-a11y/core';

export interface TestIdOptions {
  /** Glob patterns to skip, like `repo.exclude`. */
  exclude?: readonly string[];
  /** Upper limit on files read. */
  maxFiles?: number;
}

/**
 * Maps React Native `testID` (and `nativeID`) values to the file and line that set them, from
 * literal JSX attributes in .js/.jsx/.ts/.tsx files. Ids set more than once are left out
 * (ambiguous). Implemented in Task 12.
 */
export async function mapTestIds(
  _root: string,
  _options?: TestIdOptions,
): Promise<Map<string, SourceLocation>> {
  return new Map();
}

/**
 * Adds `source` to native findings whose selector is `id=<testID>` and whose id is in `ids`.
 * Findings that already have a source are kept as they are. Implemented in Task 12.
 */
export function mapNativeFindingsToSource(
  findings: readonly Finding[],
  _ids: ReadonlyMap<string, SourceLocation>,
): Finding[] {
  return [...findings];
}
