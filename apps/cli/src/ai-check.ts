import { readFile } from 'node:fs/promises';
import { CLI_TOOLS, checkCli, type CliCheckResult, type CliTool } from '@clear-a11y/runner';
import type { ClearA11yConfigInput } from '@clear-a11y/core';
import type { Command } from 'commander';
import { parseAiTool } from './options.js';
import type { Io } from './program.js';

export interface AiCheckFlags {
  cli?: string;
  model?: string;
  config?: string;
  json?: boolean;
}

/** Same shape as `checkCli` in @clear-a11y/runner; injectable so tests need no real tool. */
export type CheckFn = (tool: CliTool, ai: unknown) => Promise<CliCheckResult>;

/** "copilot,claude" -> tools. Throws on an unknown name. */
function parseToolList(value: string | undefined): CliTool[] {
  if (!value) return [...CLI_TOOLS];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseAiTool);
}

/**
 * The ai section for one tool. `cliCommand` and `apiKeyEnv` name one tool's binary and key, so only
 * the tool the section is for (`provider: "cli"`, `cli: <tool>`) gets them; the others are checked
 * with their defaults.
 */
function sectionFor(tool: CliTool, ai: Record<string, unknown>): Record<string, unknown> {
  if (ai['provider'] === 'cli' && ai['cli'] === tool) return ai;
  const rest = { ...ai };
  delete rest['cliCommand'];
  delete rest['apiKeyEnv'];
  return rest;
}

/** A tool that can judge right now: found, allowed, locked down and answering. */
export const isReady = (r: CliCheckResult): boolean =>
  r.installed && r.allowed && r.lockdown === 'passed' && r.answered;

const LOCKDOWN_TEXT: Record<CliCheckResult['lockdown'], string> = {
  passed: 'passed: no tools could run',
  failed: 'FAILED: a tool was able to run',
  skipped: 'skipped',
};

/** One block of text for one tool. */
export function renderCheck(r: CliCheckResult): string {
  const lines = [`${r.label} (${r.command})`];
  lines.push(`  installed   ${r.installed ? `yes${r.version ? ` (${r.version})` : ''}` : 'no'}`);
  lines.push(`  login       ${r.allowed && r.answered ? 'ok' : r.installed ? 'not ready' : 'unknown'}`);
  lines.push(`  lockdown    ${LOCKDOWN_TEXT[r.lockdown]}`);
  lines.push(`  images      ${r.images ? 'sent' : 'not sent (text only)'}`);
  if (isReady(r)) lines.push(`  use it      clear-a11y scan <url> --ai ${r.tool}`);
  if (r.problem) lines.push(`  problem     ${r.problem}`);
  if (r.hint) lines.push(`  hint        ${r.hint}`);
  return `${lines.join('\n')}\n`;
}

/** Adds `clear-a11y ai check` to the program. Rendering only: the checks live in the runner. */
export function addAiCommand(program: Command, io: Io, check: CheckFn = checkCli): void {
  const ai = program.command('ai').description('AI judge helpers');
  ai.command('check')
    .description(
      'Check which AI command-line tools (copilot, claude, codex) can run the AI judges: installed, logged in, and locked down so no tool can run. Exits 0 when at least one is ready.',
    )
    .option('--cli <list>', 'tools to check, comma-separated', 'copilot,claude,codex')
    .option('--model <id>', 'model to try')
    .option('-c, --config <file>', 'JSON config file (its ai section is used)')
    .option('--json', 'print the raw results as JSON')
    .action(async (flags: AiCheckFlags) => {
      const tools = parseToolList(flags.cli);
      const file: ClearA11yConfigInput = flags.config
        ? JSON.parse(await readFile(flags.config, 'utf-8'))
        : {};
      const aiConfig: Record<string, unknown> = { ...file.ai, ...(flags.model ? { model: flags.model } : {}) };
      const results: CliCheckResult[] = [];
      for (const tool of tools) results.push(await check(tool, sectionFor(tool, aiConfig)));
      if (flags.json) io.out(`${JSON.stringify(results, null, 2)}\n`);
      else io.out(results.map(renderCheck).join('\n'));
      io.setExitCode(results.some(isReady) ? 0 : 1);
    });
}
