import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CliCheckResult, CliTool } from '@clear-a11y/runner';
import { Command } from 'commander';
import { addAiCommand, renderCheck } from './ai-check.js';

const ready = (tool: CliTool): CliCheckResult => ({
  tool,
  label: 'GitHub Copilot CLI',
  command: tool,
  installed: true,
  version: '1.2.3',
  allowed: true,
  lockdown: 'passed',
  answered: true,
  images: false,
});

function setup(fake: (tool: CliTool, ai: unknown) => Promise<CliCheckResult>) {
  const out: string[] = [];
  let code = 0;
  const calls: Array<[CliTool, unknown]> = [];
  const io = {
    out: (t: string) => out.push(t),
    err: (t: string) => out.push(t),
    setExitCode: (c: number) => {
      code = c;
    },
  };
  const program = new Command()
    .exitOverride()
    .configureOutput({ writeOut: io.out, writeErr: io.err });
  addAiCommand(program, io, async (tool, ai) => {
    calls.push([tool, ai]);
    return fake(tool, ai);
  });
  return { program, out, calls, code: () => code };
}

describe('clear-a11y ai check', () => {
  it('renders a ready tool and exits 0', async () => {
    const s = setup(async (t) => ready(t));
    await s.program.parseAsync(['ai', 'check', '--cli', 'copilot'], { from: 'user' });
    const text = s.out.join('');
    expect(text).toContain('GitHub Copilot CLI (copilot)');
    expect(text).toContain('installed   yes (1.2.3)');
    expect(text).toContain('login       ok');
    expect(text).toContain('lockdown    passed: no tools could run');
    expect(text).toContain('images      not sent (text only)');
    expect(text).toContain('use it      clear-a11y scan <url> --ai copilot');
    expect(s.code()).toBe(0);
  });

  it('checks all three tools by default and passes --model and the config ai section', async () => {
    const s = setup(async (t) => ready(t));
    await s.program.parseAsync(['ai', 'check', '--model', 'gpt-x'], { from: 'user' });
    expect(s.calls.map((c) => c[0])).toEqual(['copilot', 'claude', 'codex']);
    expect(s.calls[0]?.[1]).toEqual({ provider: 'cli', cli: 'copilot', model: 'gpt-x' });
  });

  it("passes a config's cliCommand, apiKeyEnv and model only to the tool they belong to", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'clear-a11y-ai-check-'));
    try {
      const file = path.join(dir, 'config.json');
      const ai = {
        provider: 'cli',
        cli: 'claude',
        cliCommand: '/usr/local/bin/claude',
        apiKeyEnv: 'MY_ANTHROPIC_KEY',
        model: 'm',
      };
      await writeFile(file, JSON.stringify({ ai }));
      const s = setup(async (t) => ready(t));
      await s.program.parseAsync(['ai', 'check', '-c', file], { from: 'user' });
      const byTool = Object.fromEntries(s.calls) as Record<CliTool, Record<string, unknown>>;
      expect(byTool.claude).toEqual(ai);
      for (const tool of ['copilot', 'codex'] as const) {
        expect(byTool[tool]).toEqual({ provider: 'cli', cli: tool });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('gives an explicit --model to every tool, over the config model', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'clear-a11y-ai-check-'));
    try {
      const file = path.join(dir, 'config.json');
      const ai = {
        provider: 'openai',
        apiKeyEnv: 'OPENAI_API_KEY',
        model: 'gpt-4.1',
        baseUrl: 'https://x.test',
      };
      await writeFile(file, JSON.stringify({ ai }));
      const s = setup(async (t) => ready(t));
      await s.program.parseAsync(['ai', 'check', '-c', file, '--model', 'm2'], { from: 'user' });
      for (const [tool, section] of s.calls) {
        expect(section).toEqual({ provider: 'cli', cli: tool, model: 'm2' });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('prints problem and hint for a missing tool and exits 1', async () => {
    const s = setup(async (t) => ({
      ...ready(t),
      installed: false,
      version: undefined,
      allowed: false,
      lockdown: 'skipped',
      answered: false,
      problem: 'copilot was not found.',
      hint: 'Install it first.',
    }));
    await s.program.parseAsync(['ai', 'check', '--cli', 'copilot'], { from: 'user' });
    const text = s.out.join('');
    expect(text).toContain('installed   no');
    expect(text).toContain('copilot was not found.');
    expect(text).toContain('Install it first.');
    expect(text).not.toContain('use it');
    expect(s.code()).toBe(1);
  });

  it('reports a failed lockdown as not ready', async () => {
    const s = setup(async (t) => ({ ...ready(t), lockdown: 'failed', problem: 'A tool ran.' }));
    await s.program.parseAsync(['ai', 'check', '--cli', 'claude'], { from: 'user' });
    expect(s.out.join('')).toContain('lockdown    FAILED');
    expect(s.code()).toBe(1);
  });

  it('exits 0 when at least one tool is ready', async () => {
    const s = setup(async (t) => (t === 'codex' ? ready(t) : { ...ready(t), installed: false }));
    await s.program.parseAsync(['ai', 'check'], { from: 'user' });
    expect(s.code()).toBe(0);
  });

  it('prints the raw results with --json', async () => {
    const s = setup(async (t) => ready(t));
    await s.program.parseAsync(['ai', 'check', '--cli', 'copilot', '--json'], { from: 'user' });
    const parsed = JSON.parse(s.out.join('')) as CliCheckResult[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.tool).toBe('copilot');
  });

  it('rejects an unknown tool as an invalid --cli argument, before checking anything', async () => {
    const s = setup(async (t) => ready(t));
    const err = await s.program
      .parseAsync(['ai', 'check', '--cli', 'copilot,gemini'], { from: 'user' })
      .then(
        () => undefined,
        (e: unknown) => e,
      );
    expect(err).toMatchObject({ code: 'commander.invalidArgument' });
    expect(String((err as Error).message)).toMatch(/--cli.*Use one of copilot, claude, codex/);
    expect(s.calls).toEqual([]);
  });

  it('rejects an empty --cli list', async () => {
    const s = setup(async (t) => ready(t));
    for (const value of [',', ' , ', '']) {
      const err = await s.program
        .parseAsync(['ai', 'check', '--cli', value], { from: 'user' })
        .then(
          () => undefined,
          (e: unknown) => e,
        );
      expect(err).toMatchObject({ code: 'commander.invalidArgument' });
      expect(String((err as Error).message)).toMatch(/copilot, claude, codex/);
    }
    expect(s.calls).toEqual([]);
  });

  it('renderCheck needs no network', () => {
    expect(renderCheck(ready('copilot'))).toContain('(copilot)');
  });
});
