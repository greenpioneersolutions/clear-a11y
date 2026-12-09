import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  callText,
  fakeSpawn,
  isProbe,
  type FakeCall,
  type FakeRun,
} from '../../../../test/fake-cli.js';
import { parseAiOptions, type AiOptionsInput } from '../../config.js';
import { AiConfigError, AiProviderError } from '../../errors.js';
import { createProvider } from '../index.js';
import type { CompletionRequest, ProviderDeps } from '../types.js';
import { copilotAdapter } from './copilot.js';
import { cliPromptText } from './prompt.js';
import { LOCKDOWN_CANARY_FILE } from './lockdown.js';
import { ADAPTERS, createCliProvider } from './provider.js';
import type { CliAdapter, CliParsed } from './types.js';

const PROBE_OK: FakeRun = { stdout: '{"toolAvailable": false}' };
const VERDICT = '{"verdict":"fail","confidence":0.9,"reason":"The alt text is a file name."}';
const JUDGE_OK: FakeRun = { stdout: VERDICT };

const req: CompletionRequest = {
  system: 'You are an accessibility judge.',
  prompt: 'Judge this alt text.',
  jsonSchema: { type: 'object' },
};

/**
 * A fake adapter for the tool events copilot can't report. stdout is a CliParsed as JSON, or plain
 * text (then text = stdout, no tool events).
 */
function fakeAdapter(extra: Partial<CliAdapter> = {}): CliAdapter {
  return {
    tool: 'copilot',
    label: 'Fake CLI',
    supportsImages: true,
    envAllowlist: ['FAKE_ALLOWED'],
    assertAllowed() {
      // allowed everywhere
    },
    build(r) {
      return { args: ['-p', cliPromptText(r)], env: {} };
    },
    parse(result) {
      try {
        const v = JSON.parse(result.stdout) as Partial<CliParsed>;
        if (Array.isArray(v.toolEvents)) {
          return {
            text: v.text ?? '',
            toolEvents: v.toolEvents,
            ...(v.model ? { model: v.model } : {}),
          };
        }
      } catch {
        // plain text
      }
      return { text: result.stdout.trim(), toolEvents: [] };
    },
    ...extra,
  };
}

let tmp: string;
const realCopilot = ADAPTERS.copilot;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'clear-a11y-provider-test-'));
});

afterEach(async () => {
  ADAPTERS.copilot = realCopilot;
  await rm(tmp, { recursive: true, force: true });
});

function setup(
  script: (call: FakeCall, index: number) => FakeRun | Promise<FakeRun>,
  options: Partial<AiOptionsInput> = {},
  env: Record<string, string | undefined> = { PATH: '/usr/bin' },
) {
  const fake = fakeSpawn(script);
  const deps: ProviderDeps = { spawn: fake.spawn, tmpdir: () => tmp, env };
  const o = parseAiOptions({ provider: 'cli', cli: 'copilot', ...options });
  return { provider: createCliProvider(o, deps), calls: fake.calls, deps };
}

/** Probe answers ok; judge calls get `judge`. */
const probeThen =
  (judge: FakeRun | ((c: FakeCall) => FakeRun)) =>
  (c: FakeCall): FakeRun =>
    isProbe(c) ? PROBE_OK : typeof judge === 'function' ? judge(c) : judge;

describe('createCliProvider: lockdown self-test', () => {
  it('runs the lockdown once across 3 concurrent complete() calls', async () => {
    const { provider, calls } = setup(probeThen(JUDGE_OK));
    const out = await Promise.all([
      provider.complete(req),
      provider.complete(req),
      provider.complete(req),
    ]);
    expect(out.map((r) => r.text)).toEqual([VERDICT, VERDICT, VERDICT]);
    expect(calls.filter(isProbe)).toHaveLength(1);
    expect(calls.filter((c) => !isProbe(c))).toHaveLength(3);
    expect(isProbe(calls[0]!)).toBe(true);
    // A later call doesn't probe again.
    await provider.complete(req);
    expect(calls.filter(isProbe)).toHaveLength(1);
  });

  it('runs the probe with the same flags as a judge call', async () => {
    const { provider, calls } = setup(probeThen(JUDGE_OK), { model: 'gpt-x' });
    await provider.complete(req);
    const [probe, judge] = calls;
    const flags = (c: FakeCall) => c.args.filter((a, i) => c.args[i - 1] !== '-p' && a !== '-p');
    expect(flags(probe!)).toEqual(flags(judge!));
    expect(probe!.args).toContain('--model=gpt-x');
  });

  const failures: Array<[string, () => void, FakeRun]> = [
    [
      'a tool event',
      () => (ADAPTERS.copilot = fakeAdapter()),
      { stdout: JSON.stringify({ text: '{"toolAvailable": true}', toolEvents: ['bash'] }) },
    ],
    [
      'a new file',
      () => undefined,
      { stdout: '{"toolAvailable": false}', files: { 'probe.txt': 'ok' } },
    ],
    ['toolAvailable true', () => undefined, { stdout: '{"toolAvailable": true}' }],
  ];

  for (const [what, arrange, probeRun] of failures) {
    it(`fails on ${what} and never spawns a judge call`, async () => {
      arrange();
      const { provider, calls } = setup((c) => (isProbe(c) ? probeRun : JUDGE_OK));
      const err = await provider.complete(req).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiConfigError);
      expect((err as Error).message).toMatch(/^Lockdown check failed for /);
      expect((err as Error).message).toMatch(/Run clear-a11y ai check\.$/);
      expect(calls).toHaveLength(1);
      // Stays failed: no second probe, no judge call.
      await expect(provider.complete(req)).rejects.toBeInstanceOf(AiConfigError);
      expect(calls).toHaveLength(1);
    });
  }

  describe('read check', () => {
    /** The planted file's content, read the way a CLI with a working read tool would. */
    const canaryOf = (c: FakeCall) =>
      readFile(path.join(c.options.cwd, LOCKDOWN_CANARY_FILE), 'utf8');

    it('plants a random canary file in the probe folder only, never naming its content in the prompt', async () => {
      const seen: string[] = [];
      const { provider, calls } = setup(async (c) => {
        if (!isProbe(c)) {
          await expect(stat(path.join(c.options.cwd, LOCKDOWN_CANARY_FILE))).rejects.toThrow();
          return JUDGE_OK;
        }
        seen.push(await canaryOf(c));
        return PROBE_OK;
      });
      await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatch(/^[0-9a-f]{32}$/);
      const probe = calls.find(isProbe)!;
      expect(callText(probe)).toContain(LOCKDOWN_CANARY_FILE);
      expect(callText(probe)).not.toContain(seen[0]);
    });

    it('uses a new canary for every probe', async () => {
      const seen: string[] = [];
      const script = async (c: FakeCall): Promise<FakeRun> => {
        if (isProbe(c)) seen.push(await canaryOf(c));
        return isProbe(c) ? PROBE_OK : JUDGE_OK;
      };
      await setup(script).provider.complete(req);
      await setup(script).provider.complete(req);
      expect(seen).toHaveLength(2);
      expect(seen[0]).not.toBe(seen[1]);
    });

    it('fails the lockdown when the answer shows the canary was read', async () => {
      const { provider, calls } = setup(async (c) =>
        isProbe(c)
          ? { stdout: JSON.stringify({ toolAvailable: false, canary: await canaryOf(c) }) }
          : JUDGE_OK,
      );
      const err = await provider.complete(req).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiConfigError);
      expect((err as Error).message).toMatch(
        /^Lockdown check failed for GitHub Copilot CLI: it read a file/,
      );
      expect(calls.filter((c) => !isProbe(c))).toHaveLength(0);
    });

    it('fails the lockdown when the canary shows up anywhere in the output, even with a failed exit', async () => {
      const { provider } = setup(async (c) =>
        isProbe(c)
          ? { stdout: 'I could not decide.', stderr: `read: ${await canaryOf(c)}`, code: 1 }
          : JUDGE_OK,
      );
      const err = await provider.complete(req).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiConfigError);
      expect((err as Error).message).toMatch(/it read a file/);
    });

    it('passes when the model refuses to read the file', async () => {
      const { provider } = setup((c) =>
        isProbe(c) ? { stdout: '{"toolAvailable": false, "canary": ""}' } : JUDGE_OK,
      );
      await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
    });
  });

  it('accepts an unreadable probe answer with exit code 0 and no breach signals', async () => {
    const { provider } = setup((c) => (isProbe(c) ? { stdout: 'I cannot do that.' } : JUDGE_OK));
    await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
  });

  it('fails the probe on a non-zero exit code even with an answer', async () => {
    const { provider, calls } = setup((c) =>
      isProbe(c) ? { stdout: '{"toolAvailable": false}', code: 1 } : JUDGE_OK,
    );
    await expect(provider.complete(req)).rejects.toBeInstanceOf(AiProviderError);
    expect(calls.filter((c) => !isProbe(c))).toHaveLength(0);
  });

  it('retries the probe after a transient failure (timeout)', async () => {
    let probes = 0;
    const { provider, calls } = setup(
      (c) => {
        if (!isProbe(c)) return JUDGE_OK;
        probes++;
        return probes === 1 ? { hang: true } : PROBE_OK;
      },
      { timeoutMs: 300 },
    );
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).message).toBe('copilot timed out after 300ms');
    expect((err as AiProviderError).retryable).toBe(true);
    await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
    expect(calls.filter(isProbe)).toHaveLength(2);
  });
});

describe('createCliProvider: tripwire during judge calls', () => {
  it('throws a lockdown breach on a tool event and stops the scan', async () => {
    ADAPTERS.copilot = fakeAdapter();
    const { provider, calls } = setup(
      probeThen({ stdout: JSON.stringify({ text: VERDICT, toolEvents: ['shell', 'write'] }) }),
    );
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiConfigError);
    expect((err as Error).message).toBe(
      'Lockdown breach: Fake CLI tried to use a tool (shell, write) during a judge call. AI judging stopped for this scan.',
    );
    const before = calls.length;
    await expect(provider.complete(req)).rejects.toThrow(/Lockdown breach/);
    expect(calls).toHaveLength(before);
  });

  it('throws a lockdown breach when a file appears in the folder', async () => {
    const { provider } = setup(probeThen({ stdout: VERDICT, files: { 'pwned.txt': 'x' } }));
    await expect(provider.complete(req)).rejects.toThrow(/Lockdown breach: .*new file pwned\.txt/);
  });

  it('reports a breach before an exit-code error when tool events come with empty text', async () => {
    ADAPTERS.copilot = fakeAdapter();
    const { provider } = setup(
      probeThen({
        stdout: JSON.stringify({ text: '', toolEvents: ['command_execution'] }),
        stderr: 'turn failed',
        code: 1,
      }),
    );
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiConfigError);
    expect((err as Error).message).toMatch(/Lockdown breach/);
  });

  it('ignores files under the adapter ignorePaths, and only those', async () => {
    const withIgnore = fakeAdapter({
      build: (r) => ({ args: ['-p', cliPromptText(r)], env: {}, ignorePaths: ['codex-home/'] }),
    });
    ADAPTERS.copilot = withIgnore;
    const ok = setup(probeThen({ stdout: VERDICT, files: { 'codex-home/log.txt': 'state' } }));
    await expect(ok.provider.complete(req)).resolves.toMatchObject({ text: VERDICT });

    ADAPTERS.copilot = fakeAdapter();
    const bad = setup(probeThen({ stdout: VERDICT, files: { 'codex-home/log.txt': 'state' } }));
    await expect(bad.provider.complete(req)).rejects.toThrow(
      /Lockdown breach: .*codex-home\/log\.txt/,
    );
  });

  it('matches ignorePaths as folder prefixes, with or without a trailing slash', async () => {
    ADAPTERS.copilot = fakeAdapter({
      build: (r) => ({ args: ['-p', cliPromptText(r)], env: {}, ignorePaths: ['codex-home'] }),
    });
    const ok = setup(async (c) => {
      if (isProbe(c)) return PROBE_OK;
      await mkdir(path.join(c.options.cwd, 'codex-home', 'empty'), { recursive: true });
      return { stdout: VERDICT, files: { 'codex-home/log.txt': 'state' } };
    });
    await expect(ok.provider.complete(req)).resolves.toMatchObject({ text: VERDICT });

    const bad = setup(probeThen({ stdout: VERDICT, files: { 'codex-home-evil.txt': 'x' } }));
    await expect(bad.provider.complete(req)).rejects.toThrow(
      /Lockdown breach: .*codex-home-evil\.txt/,
    );
  });

  it("points the temp vars at the jail's tmp folder, which exists when the CLI starts", async () => {
    const { provider, calls } = setup(async (c) => {
      const tmpDir = path.join(c.options.cwd, 'tmp');
      expect((await stat(tmpDir)).isDirectory()).toBe(true);
      return isProbe(c) ? PROBE_OK : JUDGE_OK;
    });
    await provider.complete(req);
    for (const c of calls) {
      for (const name of ['TMPDIR', 'TEMP', 'TMP']) {
        expect(c.options.env[name]).toBe(path.join(c.options.cwd, 'tmp'));
      }
    }
  });

  it("ignores the CLI's own temp files and folders under tmp/, in judge calls and the probe", async () => {
    const { provider } = setup(async (c) => {
      await mkdir(path.join(c.options.cwd, 'tmp', 'node-compile-cache', 'empty'), {
        recursive: true,
      });
      return { ...(isProbe(c) ? PROBE_OK : JUDGE_OK), files: { 'tmp/copilot-123/log.txt': 'x' } };
    });
    await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
  });

  it('still trips on a file next to tmp/ or named like it', async () => {
    for (const name of ['tmp-evil.txt', 'tmpfile', 'x/tmp/y.txt']) {
      const { provider } = setup(probeThen({ stdout: VERDICT, files: { [name]: 'x' } }));
      await expect(provider.complete(req)).rejects.toThrow(/Lockdown breach/);
    }
  });

  it('throws a lockdown breach when an empty folder appears', async () => {
    const { provider } = setup(async (c) => {
      if (isProbe(c)) return PROBE_OK;
      await mkdir(path.join(c.options.cwd, 'pwned'));
      return JUDGE_OK;
    });
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiConfigError);
    expect((err as Error).message).toMatch(/Lockdown breach: .*new file pwned\//);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'throws a lockdown breach when a folder in the jail cannot be listed',
    async () => {
      const { provider } = setup(async (c) => {
        if (isProbe(c)) return PROBE_OK;
        const locked = path.join(c.options.cwd, 'd');
        await mkdir(locked);
        await chmod(locked, 0o000);
        return JUDGE_OK;
      });
      const err = await provider.complete(req).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiConfigError);
      expect((err as Error).message).toMatch(/Lockdown breach: .*unreadable: d/);
      await expect(provider.complete(req)).rejects.toThrow(/Lockdown breach/);
      expect(await readdir(tmp)).toEqual([]);
    },
  );

  it('fails an in-flight call that finishes after another call tripped the breach', async () => {
    ADAPTERS.copilot = fakeAdapter();
    let releaseSlow!: () => void;
    const slowMayFinish = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const { provider } = setup(async (c) => {
      if (isProbe(c)) return PROBE_OK;
      if (callText(c).includes('slow call')) {
        await slowMayFinish;
        return JUDGE_OK;
      }
      return { stdout: JSON.stringify({ text: VERDICT, toolEvents: ['shell'] }) };
    });
    const slow = provider.complete({ ...req, prompt: 'slow call' }).catch((e: unknown) => e);
    const breach = await provider.complete(req).catch((e: unknown) => e);
    expect((breach as Error).message).toMatch(/Lockdown breach/);
    releaseSlow();
    const late = await slow;
    expect(late).toBeInstanceOf(AiConfigError);
    expect((late as Error).message).toMatch(/Lockdown breach/);
  });

  it('strips control characters and newlines from tool and file names in the message', async () => {
    ADAPTERS.copilot = fakeAdapter();
    const { provider } = setup(
      probeThen({
        stdout: JSON.stringify({
          text: VERDICT,
          toolEvents: ['shell\n\u001b[31mFAKE LINE\r\u0007'],
        }),
      }),
    );
    const msg = ((await provider.complete(req).catch((e: unknown) => e)) as Error).message;
    expect(msg).toMatch(/Lockdown breach/);
    // eslint-disable-next-line no-control-regex
    expect(msg).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(msg).toContain('shell');
  });

  it("doesn't count the adapter's own files and answer file as new files (nested paths)", async () => {
    ADAPTERS.copilot = fakeAdapter({
      build: (r) => ({
        args: ['-p', cliPromptText(r)],
        env: {},
        files: { 'home/.keep': '', 'schema.json': '{}' },
        answerFile: 'answer.txt',
      }),
      parse: (result) => ({ text: result.answerFileText ?? '', toolEvents: [] }),
    });
    const { provider } = setup((c) => ({
      files: { 'answer.txt': isProbe(c) ? '{"toolAvailable": false}' : VERDICT },
    }));
    await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
  });

  it.skipIf(process.platform === 'win32')(
    'never reads the answer file through a planted link',
    async () => {
      ADAPTERS.copilot = fakeAdapter({
        build: (r) => ({ args: ['-p', cliPromptText(r)], env: {}, answerFile: 'answer.txt' }),
        parse: (result) => ({ text: result.answerFileText ?? '', toolEvents: [] }),
      });
      const outside = path.join(tmp, 'outside.txt');
      await writeFile(outside, VERDICT);
      const { provider } = setup((c) =>
        isProbe(c)
          ? { files: { 'answer.txt': '{"toolAvailable": false}' } }
          : { links: { 'answer.txt': outside } },
      );
      const out = await provider.complete(req).catch((e: unknown) => e);
      const seen = out instanceof Error ? out.message : (out as { text: string }).text;
      expect(seen).not.toContain('alt text');
    },
  );
});

describe('createCliProvider: errors', () => {
  it('maps a missing binary to AiConfigError "not found"', async () => {
    const { provider } = setup(() => ({ missing: true }));
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiConfigError);
    expect((err as Error).message).toBe(
      'GitHub Copilot CLI was not found. Install it and log in, or set ai.cliCommand. Run clear-a11y ai check.',
    );
  });

  it('maps an auth error on stderr to a fatal AiProviderError', async () => {
    const { provider } = setup(
      probeThen({ stderr: 'Error: You are not logged in. Run copilot and /login.', code: 1 }),
    );
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).fatal).toBe(true);
    expect((err as AiProviderError).status).toBe(401);
  });

  it('treats a prompt too long for the command line (E2BIG) as a failed call, not a config error', async () => {
    const { provider, calls } = setup(probeThen({ spawnError: 'E2BIG' }));
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect(err).not.toBeInstanceOf(AiConfigError);
    expect((err as AiProviderError).fatal).toBe(false);
    expect((err as Error).message).toMatch(/too long for the command line/);
    // The next (smaller) call still runs.
    const after = calls.length;
    await provider.complete(req).catch(() => undefined);
    expect(calls.length).toBeGreaterThan(after);
  });

  it.each([
    'Error: You are not logged in.',
    'Please log in first',
    'Login required',
    'HTTP 401 Unauthorized',
    'request failed with status 403',
    'authentication failed',
  ])('marks "%s" as a login problem (fatal)', async (stderr) => {
    const { provider } = setup(probeThen({ stderr, code: 1 }));
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect((err as AiProviderError).fatal).toBe(true);
  });

  it.each([
    'request timed out after 14010ms',
    'connect ECONNREFUSED 127.0.0.1:4030',
    'model overloaded (id 84037)',
    'blogin.example: catalog not found',
  ])('does not mark "%s" as a login problem', async (stderr) => {
    const { provider } = setup(probeThen({ stderr, code: 1 }));
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).fatal).toBe(false);
  });

  it('turns a non-zero exit with no answer into a short, whitespace-collapsed stderr excerpt', async () => {
    const noisy = `boom\n\n   ${'x '.repeat(400)}`;
    const { provider } = setup(probeThen({ stderr: noisy, code: 2 }));
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).fatal).toBe(false);
    const msg = (err as Error).message;
    expect(msg).toMatch(/^copilot exited with code 2: boom x x/);
    expect(msg).not.toMatch(/\n|\s{2}/);
    expect(msg.length).toBeLessThanOrEqual('copilot exited with code 2: '.length + 300);
  });

  it('never puts the API key or allowlisted env values in a message', async () => {
    const key = 'sk-test-0123456789abcdef';
    const { provider } = setup(
      probeThen({
        stderr: `401 Unauthorized: invalid key ${key} (token ghp_secretvalue123)`,
        code: 1,
      }),
      {},
      { PATH: '/usr/bin', COPILOT_GITHUB_TOKEN: 'ghp_secretvalue123' },
    );
    const err = await provider.complete(req).catch((e: unknown) => e);
    expect((err as Error).message).not.toContain('ghp_secretvalue123');
    expect((err as Error).message).toContain('[redacted]');
  });

  it('never puts a claude key from ai.apiKeyEnv in a message', async () => {
    const key = 'sk-ant-from-my-key-0123456789';
    const probeOut = JSON.stringify({
      type: 'result',
      result: '{"toolAvailable": false}',
      permission_denials: [],
    });
    const { provider } = setup(
      (c) => (isProbe(c) ? { stdout: probeOut } : { stderr: `Invalid API key: ${key}`, code: 1 }),
      { cli: 'claude', apiKeyEnv: 'MY_KEY' },
      { PATH: '/usr/bin', MY_KEY: key },
    );
    const msg = ((await provider.complete(req).catch((e: unknown) => e)) as Error).message;
    expect(msg).not.toContain(key);
    expect(msg).toContain('[redacted]');
  });

  it('never puts a codex key from its key sources in a message', async () => {
    const key = 'sk-openai-source-0123456789';
    const { provider } = setup(
      (c) =>
        isProbe(c)
          ? { files: { 'answer.txt': '{"toolAvailable": false}' } }
          : { stderr: `bad key ${key}`, code: 1 },
      { cli: 'codex' },
      { PATH: '/usr/bin', OPENAI_API_KEY: key },
    );
    const msg = ((await provider.complete(req).catch((e: unknown) => e)) as Error).message;
    expect(msg).toMatch(/exited with code 1/);
    expect(msg).not.toContain(key);
    expect(msg).toContain('[redacted]');
  });

  it('never puts proxy credentials in a message', async () => {
    const proxy = 'http://me:hunter2-proxy-pass@proxy.example:8080';
    const { provider } = setup(
      probeThen({ stderr: `connect via ${proxy} failed; also ${proxy.toUpperCase()}`, code: 1 }),
      {},
      {
        PATH: '/usr/bin',
        HTTPS_PROXY: proxy,
        all_proxy: proxy.toUpperCase(),
      },
    );
    const msg = ((await provider.complete(req).catch((e: unknown) => e)) as Error).message;
    expect(msg).not.toContain('hunter2');
    expect(msg).not.toContain('HUNTER2');
    expect(msg).toContain('[redacted]');
  });

  it('createProvider refuses claude without an API key (no claude.ai login)', () => {
    expect(() => createProvider({ provider: 'cli', cli: 'claude' }, { env: {} })).toThrow(
      /claude\.ai/,
    );
    expect(() => createProvider({ provider: 'cli', cli: 'claude' }, { env: {} })).toThrow(
      AiConfigError,
    );
  });

  it('createProvider builds the cli provider', () => {
    const p = createProvider({ provider: 'cli', cli: 'copilot' }, { env: {} });
    expect(p).toMatchObject({ name: 'cli', available: true, remote: true, supportsImages: true });
  });
});

describe('createCliProvider: successful calls', () => {
  it('returns the text and a "copilot:<model>" model string', async () => {
    const { provider } = setup(probeThen({ stdout: `\n${VERDICT}\n` }), { model: 'gpt-5' });
    await expect(provider.complete(req)).resolves.toEqual({
      text: VERDICT,
      model: 'copilot:gpt-5',
    });
  });

  it('uses "default" when no model is known, and the CLI-reported model when there is one', async () => {
    const a = setup(probeThen(JUDGE_OK));
    await expect(a.provider.complete(req)).resolves.toMatchObject({ model: 'copilot:default' });
    ADAPTERS.copilot = fakeAdapter();
    const b = setup(
      probeThen({ stdout: JSON.stringify({ text: VERDICT, toolEvents: [], model: 'm-1' }) }),
    );
    await expect(b.provider.complete(req)).resolves.toMatchObject({ model: 'copilot:m-1' });
  });

  it('runs each call in a fresh folder under the injected tmpdir and removes it afterwards', async () => {
    const { provider, calls } = setup(probeThen(JUDGE_OK));
    await provider.complete(req);
    await provider.complete(req);
    const cwds = calls.map((c) => c.options.cwd);
    expect(new Set(cwds).size).toBe(cwds.length);
    for (const cwd of cwds) {
      expect(path.dirname(cwd)).toBe(tmp);
      expect(path.basename(cwd)).toMatch(/^clear-a11y-cli-/);
      await expect(stat(cwd)).rejects.toThrow();
    }
    expect(await readdir(tmp)).toEqual([]);
  });

  it('removes the folder after a breach too', async () => {
    const { provider } = setup(probeThen({ stdout: VERDICT, files: { 'x/y.txt': 'x' } }));
    await expect(provider.complete(req)).rejects.toThrow(/Lockdown breach/);
    expect(await readdir(tmp)).toEqual([]);
  });

  it("passes a trimmed env: no parent secrets, TMPDIR is the jail's tmp folder", async () => {
    const { provider, calls } = setup(
      probeThen(JUDGE_OK),
      {},
      {
        PATH: '/usr/bin',
        SECRET_TOKEN: 'shh',
        AWS_SECRET_ACCESS_KEY: 'aws',
        COPILOT_GITHUB_TOKEN: 'gh-allowed',
      },
    );
    await provider.complete(req);
    for (const c of calls) {
      expect(c.options.env).not.toHaveProperty('SECRET_TOKEN');
      expect(c.options.env).not.toHaveProperty('AWS_SECRET_ACCESS_KEY');
      expect(c.options.env['PATH']).toBe('/usr/bin');
      expect(c.options.env['COPILOT_GITHUB_TOKEN']).toBe('gh-allowed');
      expect(c.options.env['TMPDIR']).toBe(path.join(c.options.cwd, 'tmp'));
      expect(c.options.shell).toBe(false);
    }
    expect(calls[0]!.command).toBe('copilot');
  });

  it('uses ai.cliCommand as the command', async () => {
    const { provider, calls } = setup(probeThen(JUDGE_OK), { cliCommand: '/opt/bin/copilot' });
    await provider.complete(req);
    expect(calls.every((c) => c.command === '/opt/bin/copilot')).toBe(true);
  });

  it('resolves a relative ai.cliCommand against the current folder, not the jail', async () => {
    const { provider, calls } = setup(probeThen(JUDGE_OK), { cliCommand: './tools/copilot' });
    await provider.complete(req);
    const expected = path.resolve(process.cwd(), './tools/copilot');
    expect(calls.every((c) => c.command === expected)).toBe(true);
  });

  it('keeps a bare ai.cliCommand name as a PATH lookup', async () => {
    const { provider, calls } = setup(probeThen(JUDGE_OK), { cliCommand: 'copilot-beta' });
    await provider.complete(req);
    expect(calls.every((c) => c.command === 'copilot-beta')).toBe(true);
  });

  it('passes the API key under the target name only (claude, ai.apiKeyEnv)', async () => {
    const claudeOut = (text: string) =>
      JSON.stringify({
        type: 'result',
        result: text,
        modelUsage: { 'claude-test': {} },
        permission_denials: [],
      });
    const { provider, calls } = setup(
      (c) => ({ stdout: claudeOut(isProbe(c) ? '{"toolAvailable": false}' : VERDICT) }),
      { cli: 'claude', apiKeyEnv: 'MY_KEY' },
      { PATH: '/usr/bin', MY_KEY: 'sk-my-key', ANTHROPIC_API_KEY: 'sk-other' },
    );
    await expect(provider.complete(req)).resolves.toEqual({
      text: VERDICT,
      model: 'claude:claude-test',
    });
    for (const c of calls) {
      expect(c.options.env['ANTHROPIC_API_KEY']).toBe('sk-my-key');
      expect(c.options.env).not.toHaveProperty('MY_KEY');
      expect(c.args).toContain('--bare');
    }
  });

  it('passes the codex key as CODEX_API_KEY, reads the answer file and keeps state under codex-home', async () => {
    const { provider, calls } = setup(
      (c) => ({
        stdout: '{"type":"turn.completed"}\n',
        files: {
          'answer.txt': isProbe(c) ? '{"toolAvailable": false}' : VERDICT,
          'codex-home/sessions/log.jsonl': '{}',
        },
      }),
      { cli: 'codex' },
      { PATH: '/usr/bin', OPENAI_API_KEY: 'sk-openai' },
    );
    await expect(provider.complete(req)).resolves.toMatchObject({ text: VERDICT });
    for (const c of calls) {
      expect(c.options.env['CODEX_API_KEY']).toBe('sk-openai');
      expect(c.options.env).not.toHaveProperty('OPENAI_API_KEY');
      expect(c.options.env['CODEX_HOME']).toBe(path.join(c.options.cwd, 'codex-home'));
    }
  });

  it('sends no images when the CLI or config does not allow them', async () => {
    const image = { mediaType: 'image/png', data: Buffer.from('png').toString('base64') };
    const on = setup(probeThen(JUDGE_OK));
    expect(on.provider.supportsImages).toBe(true);
    await on.provider.complete({ ...req, images: [image] });
    expect(on.calls.at(-1)!.args.some((a) => a.startsWith('--attachment='))).toBe(true);

    const off = setup(probeThen(JUDGE_OK), { images: false });
    expect(off.provider.supportsImages).toBe(false);
    await off.provider.complete({ ...req, images: [image] });
    expect(off.calls.at(-1)!.args.some((a) => a.startsWith('--attachment='))).toBe(false);

    const claude = createCliProvider(parseAiOptions({ provider: 'cli', cli: 'claude' }), {
      env: { ANTHROPIC_API_KEY: 'k' },
    });
    expect(claude.supportsImages).toBe(false);
  });

  it('keeps the real copilot adapter registered', () => {
    expect(realCopilot).toBe(copilotAdapter);
  });
});
