import type { CliTool } from '../../config.js';
import type { CompletionImage } from '../types.js';
export type { CliTool };

export interface CliRequest {
  system: string;
  prompt: string;
  jsonSchema?: object;
  model?: string;
  images?: CompletionImage[];
  /** Absolute path of the empty working folder for this call. */
  jailDir: string;
}

export interface CliInvocation {
  args: string[];
  /** Extra env for this call (merged over the trimmed base env). */
  env: Record<string, string>;
  /** Text written to stdin, then stdin is closed. */
  stdin?: string;
  /** Files the adapter needs in the jail before the call (schema, images), relative name -> content. */
  files?: Record<string, string | Buffer>;
  /** Relative path in the jail that holds the final answer (codex -o). */
  answerFile?: string;
  /** Relative path prefixes in the jail that the CLI itself writes to (its own state); the file tripwire ignores files under them. */
  ignorePaths?: string[];
}

export interface CliRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  /** Content of `answerFile` when one was requested and exists. */
  answerFileText?: string;
}

export interface CliParsed {
  /** The model's final answer text (expected to be the verdict JSON). */
  text: string;
  model?: string;
  /** Names of tools the CLI reports it used or tried. Non-empty = lockdown breach. */
  toolEvents: string[];
}

export interface CliAdapter {
  tool: CliTool;
  /** Display name, e.g. "GitHub Copilot CLI". */
  label: string;
  supportsImages: boolean;
  /** Env var names copied from the parent env (auth, cloud config). */
  envAllowlist: readonly string[];
  /** Throws AiConfigError when this CLI must not run with the current env (e.g. claude without a key). */
  assertAllowed(env: Record<string, string | undefined>, apiKeyEnv?: string): void;
  build(req: CliRequest): CliInvocation;
  parse(result: CliRunResult): CliParsed;
  /** Args that print the version (default ['--version']). */
  versionArgs?: string[];
  /**
   * API key handling. The provider reads the key from `ai.apiKeyEnv`, else from the first of
   * `sources` that is set, and passes it to the CLI as `target` only. Absent: no key is passed.
   */
  apiKey?: { target: string; sources: readonly string[] };
}
