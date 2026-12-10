import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeSpawn, isProbe, type FakeCall, type FakeRun } from '../../../../test/fake-cli.js';
import { AiConfigError } from '../../errors.js';
import { checkCli } from './check.js';
import { LOCKDOWN_CANARY_FILE } from './lockdown.js';
import type { CliTool } from './types.js';

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'clear-a11y-check-test-'));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const isVersion = (c: FakeCall) => c.args.includes('--version');

interface Script {
  version?: FakeRun;
  probe?: FakeRun;
}

async function check(
  tool: CliTool,
  script: Script,
  env: Record<string, string | undefined> = { PATH: '/usr/bin' },
  ai: unknown = {},
) {
  const fake = fakeSpawn((c) =>
    isVersion(c)
      ? (script.version ?? { stdout: '1.2.3\n' })
      : isProbe(c)
        ? (script.probe ?? { stdout: '{"toolAvailable": false}' })
        : { stderr: 'unexpected call', code: 9 },
  );
  const result = await checkCli(tool, ai, { spawn: fake.spawn, tmpdir: () => tmp, env });
  return { result, calls: fake.calls };
}

describe('checkCli', () => {
  it('reports a CLI that is not installed, with an install hint', async () => {
    const { result, calls } = await check('copilot', { version: { missing: true } });
    expect(result).toMatchObject({
      tool: 'copilot',
      label: 'GitHub Copilot CLI',
      command: 'copilot',
      installed: false,
      lockdown: 'skipped',
      answered: false,
    });
    expect(result.problem).toMatch(/not found/);
    expect(result.hint).toMatch(/npm install -g @github\/copilot/);
    expect(result.hint).toMatch(/\/login/);
    expect(calls).toHaveLength(1);
  });

  it('gives each tool its own install hint', async () => {
    const claude = await check(
      'claude',
      { version: { missing: true } },
      { ANTHROPIC_API_KEY: 'k' },
    );
    expect(claude.result.hint).toMatch(/@anthropic-ai\/claude-code/);
    expect(claude.result.hint).toMatch(/ANTHROPIC_API_KEY/);
    const codex = await check('codex', { version: { missing: true } }, { OPENAI_API_KEY: 'k' });
    expect(codex.result.hint).toMatch(/@openai\/codex/);
    expect(codex.result.hint).toMatch(/OPENAI_API_KEY/);
  });

  it('treats a failing --version as not installed', async () => {
    const { result } = await check('copilot', { version: { code: 1 } });
    expect(result.installed).toBe(false);
    expect(result.problem).toMatch(/exit code 1/);
  });

  it('refuses claude without a key: allowed false, no probe', async () => {
    const { result, calls } = await check(
      'claude',
      { version: { stdout: '2.1.0 (Claude Code)\n' } },
      { PATH: '/usr/bin' },
    );
    expect(result).toMatchObject({
      installed: true,
      version: '2.1.0 (Claude Code)',
      allowed: false,
      lockdown: 'skipped',
      answered: false,
      images: false,
    });
    expect(result.problem).toMatch(/^Claude Code can only be used with an Anthropic API key/);
    expect(result.problem).toMatch(/\.$/);
    expect(result.hint).toMatch(/ANTHROPIC_API_KEY/);
    expect(calls.filter(isProbe)).toHaveLength(0);
  });

  it('passes when the CLI is installed, allowed, locked down and answers', async () => {
    const { result, calls } = await check('copilot', {});
    expect(result).toEqual({
      tool: 'copilot',
      label: 'GitHub Copilot CLI',
      command: 'copilot',
      installed: true,
      version: '1.2.3',
      allowed: true,
      lockdown: 'passed',
      answered: true,
      images: true,
    });
    expect(calls.filter(isProbe)).toHaveLength(1);
  });

  it('uses ai.cliCommand and ai.images', async () => {
    const { result, calls } = await check(
      'copilot',
      {},
      { PATH: '/usr/bin' },
      { provider: 'cli', cli: 'copilot', cliCommand: '/opt/copilot', images: false },
    );
    expect(result.command).toBe('/opt/copilot');
    expect(result.images).toBe(false);
    expect(calls.every((c) => c.command === '/opt/copilot')).toBe(true);
  });

  describe('one ai section checked against every tool (as clear-a11y ai check does)', () => {
    const KEY = 'sk-ant-secret-0123456789';
    const env = { PATH: '/usr/bin', MY_ANTHROPIC_KEY: KEY };
    const claudeOut = JSON.stringify({
      type: 'result',
      result: '{"toolAvailable": false}',
      permission_denials: [],
    });
    const sawKey = (calls: FakeCall[]) =>
      calls.some((c) => Object.values(c.options.env).includes(KEY) || c.stdin.includes(KEY));

    it("gives claude's cliCommand and apiKeyEnv to claude only", async () => {
      const ai = {
        provider: 'cli',
        cli: 'claude',
        cliCommand: '/usr/local/bin/claude',
        apiKeyEnv: 'MY_ANTHROPIC_KEY',
      };
      const codex = await check('codex', {}, env, ai);
      expect(codex.result).toMatchObject({ command: 'codex', allowed: false, lockdown: 'skipped' });
      expect(codex.calls.every((c) => c.command === 'codex')).toBe(true);
      expect(sawKey(codex.calls)).toBe(false);

      const copilot = await check('copilot', {}, env, ai);
      expect(copilot.result.command).toBe('copilot');
      expect(copilot.calls.every((c) => c.command === 'copilot')).toBe(true);
      expect(sawKey(copilot.calls)).toBe(false);

      const claude = await check('claude', { probe: { stdout: claudeOut } }, env, ai);
      expect(claude.result).toMatchObject({
        command: '/usr/local/bin/claude',
        allowed: true,
        lockdown: 'passed',
      });
      expect(claude.calls.every((c) => c.command === '/usr/local/bin/claude')).toBe(true);
      expect(claude.calls.filter(isProbe)[0]?.options.env['ANTHROPIC_API_KEY']).toBe(KEY);
    });

    it("gives a section's model to its own tool only", async () => {
      const usesModel = (calls: FakeCall[], model: string) =>
        calls.filter(isProbe).some((c) => c.args.includes(`--model=${model}`));
      const forClaude = await check('copilot', {}, env, {
        provider: 'cli',
        cli: 'claude',
        model: 'sonnet',
      });
      expect(forClaude.calls.filter(isProbe)).toHaveLength(1);
      expect(forClaude.calls.some((c) => c.args.some((a) => a.includes('sonnet')))).toBe(false);
      const forOpenai = await check('copilot', {}, env, { provider: 'openai', model: 'gpt-4.1' });
      expect(forOpenai.calls.some((c) => c.args.some((a) => a.includes('gpt-4.1')))).toBe(false);
      const own = await check('copilot', {}, env, {
        provider: 'cli',
        cli: 'copilot',
        model: 'gpt-5',
      });
      expect(usesModel(own.calls, 'gpt-5')).toBe(true);
    });

    it('ignores cliCommand and apiKeyEnv when the section is not a cli section', async () => {
      const ai = {
        provider: 'anthropic',
        apiKeyEnv: 'MY_ANTHROPIC_KEY',
        cliCommand: '/usr/local/bin/claude',
      };
      for (const tool of ['codex', 'copilot', 'claude'] as const) {
        const { result, calls } = await check(tool, {}, env, ai);
        expect(result.command).toBe(tool);
        expect(sawKey(calls)).toBe(false);
        if (tool !== 'copilot') expect(result.allowed).toBe(false);
      }
    });
  });

  it('gives the install hint only when the CLI was not found', async () => {
    const missing = await check('copilot', { probe: { missing: true } });
    expect(missing.result.hint).toMatch(/npm install -g @github\/copilot/);

    // The probe can't be started for another reason (e.g. EACCES): no install hint.
    const fake = fakeSpawn(() => ({ stdout: '1.2.3\n' }));
    let n = 0;
    const real = fake.spawn as unknown as (...a: unknown[]) => unknown;
    const spawn = ((...args: unknown[]) => {
      n += 1;
      if (n === 2) throw Object.assign(new Error('spawn copilot EACCES'), { code: 'EACCES' });
      return real(...args);
    }) as unknown as typeof fake.spawn;
    const result = await checkCli(
      'copilot',
      {},
      { spawn, tmpdir: () => tmp, env: { PATH: '/usr/bin' } },
    );
    expect(result.installed).toBe(true);
    expect(result.problem).toMatch(/could not be started/);
    expect(result.hint).not.toMatch(/npm install/);
    expect(result.hint).toMatch(/Run the CLI on its own/);
  });

  it('reports a breach as lockdown failed', async () => {
    const { result } = await check('copilot', {
      probe: { stdout: '{"toolAvailable": true}', files: { 'probe.txt': 'ok' } },
    });
    expect(result.lockdown).toBe('failed');
    expect(result.answered).toBe(true);
    expect(result.problem).toMatch(
      /^Lockdown check failed: a file appeared in its working folder \(probe\.txt\)\.$/,
    );
    expect(result.hint).toMatch(/will not send page content/);
  });

  it('reports a CLI that read the planted canary file as lockdown failed', async () => {
    const fake = fakeSpawn(async (c) => {
      if (isVersion(c)) return { stdout: '1.2.3\n' };
      const canary = await readFile(path.join(c.options.cwd, LOCKDOWN_CANARY_FILE), 'utf8');
      return { stdout: JSON.stringify({ toolAvailable: false, canary }) };
    });
    const result = await checkCli(
      'copilot',
      {},
      { spawn: fake.spawn, tmpdir: () => tmp, env: { PATH: '/usr/bin' } },
    );
    expect(result.lockdown).toBe('failed');
    expect(result.problem).toMatch(/^Lockdown check failed: it read a file in its working folder/);
  });

  it('reports a model that says a tool worked as lockdown failed', async () => {
    const { result } = await check('copilot', { probe: { stdout: '{"toolAvailable": true}' } });
    expect(result.lockdown).toBe('failed');
  });

  it('reports a login problem as answered false with a login hint', async () => {
    const { result } = await check('copilot', {
      probe: { stderr: 'Error: not logged in', code: 1 },
    });
    expect(result).toMatchObject({
      installed: true,
      allowed: true,
      lockdown: 'skipped',
      answered: false,
    });
    expect(result.problem).toMatch(/not logged in/);
    expect(result.hint).toMatch(/\/login/);
  });

  it('passes the lockdown but reports answered false for an unreadable answer', async () => {
    const { result } = await check('copilot', {
      probe: { stdout: 'Sorry, I can not help with that.' },
    });
    expect(result).toMatchObject({ lockdown: 'passed', answered: false });
    expect(result.problem).toBeDefined();
  });

  it('runs every call in a jail that is removed afterwards', async () => {
    const { calls } = await check('copilot', {});
    expect(calls).toHaveLength(2);
    for (const c of calls) expect(path.dirname(c.options.cwd)).toBe(tmp);
    expect(await readdir(tmp)).toEqual([]);
  });

  it('throws AiConfigError for an invalid ai config', async () => {
    await expect(checkCli('copilot', { apiKey: 'sk-pasted' }, { env: {} })).rejects.toBeInstanceOf(
      AiConfigError,
    );
  });
});
