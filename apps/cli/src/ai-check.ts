import { readFile } from 'node:fs/promises';
import { CLI_TOOLS, checkCli, type CliCheckResult, type CliTool } from '@clear-a11y/runner';
import type { ClearA11yConfigInput } from '@clear-a11y/core';
import { InvalidArgumentError, Option, type Command } from 'commander';
import { scopeAiSection } from './options.js';
import type { Io } from './program.js';

export interface AiCheckFlags {
  /** Parsed by `parseToolList`; all tools by default. */
  cli: CliTool[];
  model?: string;
  config?: string;
  json?: boolean;
}

/** Same shape as `checkCli` in @clear-a11y/runner; injectable so tests need no real tool. */
export type CheckFn = (tool: CliTool, ai: unknown) => Promise<CliCheckResult>;

/**
 * `--cli`: "copilot,claude" -> tools. An unknown name or an empty list is a usage error that names
 * the valid tools.
 */
export function parseToolList(value: string): CliTool[] {
  const valid = `Use one of ${CLI_TOOLS.join(', ')}.`;
  const names = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!names.length) throw new InvalidArgumentError(`Name at least one tool. ${valid}`);
  const unknown = names.find((n) => !(CLI_TOOLS as readonly string[]).includes(n));
  if (unknown !== undefined)
    throw new InvalidArgumentError(`"${unknown}" is not a supported tool. ${valid}`);
  return [...new Set(names)] as CliTool[];
}

/**
 * The ai section to check one tool with. `cliCommand`, `apiKeyEnv`, `baseUrl` and `model` belong
 * to the provider the config was written for, so only that tool (`provider: "cli"`, `cli: <tool>`)
 * gets them; the others are checked with their defaults. An explicit `--model` goes to every tool.
 */
function sectionFor(
  tool: CliTool,
  ai: Record<string, unknown>,
  model: string | undefined,
): Record<string, unknown> {
  return {
    ...scopeAiSection(ai, tool),
    provider: 'cli',
    cli: tool,
    ...(model ? { model } : {}),
  };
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
  lines.push(
    `  login       ${r.allowed && r.answered ? 'ok' : r.installed ? 'not ready' : 'unknown'}`,
  );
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
    .addOption(
      new Option('--cli <list>', `tools to check, comma-separated (${CLI_TOOLS.join(', ')})`)
        .argParser(parseToolList)
        .default([...CLI_TOOLS], CLI_TOOLS.join(',')),
    )
    .option('--model <id>', 'model to try')
    .option('-c, --config <file>', 'JSON config file (its ai section is used)')
    .option('--json', 'print the raw results as JSON')
    .action(async (flags: AiCheckFlags) => {
      const file: ClearA11yConfigInput = flags.config
        ? JSON.parse(await readFile(flags.config, 'utf-8'))
        : {};
      const aiConfig: Record<string, unknown> = { ...file.ai };
      const results: CliCheckResult[] = [];
      for (const tool of flags.cli)
        results.push(await check(tool, sectionFor(tool, aiConfig, flags.model)));
      if (flags.json) io.out(`${JSON.stringify(results, null, 2)}\n`);
      else io.out(results.map(renderCheck).join('\n'));
      io.setExitCode(results.some(isReady) ? 0 : 1);
    });
}
