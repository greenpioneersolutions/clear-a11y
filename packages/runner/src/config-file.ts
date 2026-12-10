import { readFile } from 'node:fs/promises';
import type { ClearA11yConfigInput } from '@clear-a11y/core';

/**
 * Reads a Clear A11Y JSON config file (`--config <file>`) as config input. It is not validated
 * here: pass it (merged with any flags) to `resolveConfig`, which applies the defaults and throws
 * on invalid options. Shared by the CLI and the MCP server so both read the file the same way.
 */
export async function readConfigFile(file: string): Promise<ClearA11yConfigInput> {
  return JSON.parse(await readFile(file, 'utf-8')) as ClearA11yConfigInput;
}
