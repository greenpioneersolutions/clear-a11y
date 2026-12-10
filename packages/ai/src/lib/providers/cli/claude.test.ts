import { describe, expect, it } from 'vitest';
import { AiConfigError, AiProviderError } from '../../errors.js';
import { claudeAdapter } from './claude.js';
import type { CliRunResult } from './types.js';

const base = {
  system: 'You are a judge.',
  prompt: 'Is the label ok?',
  jsonSchema: { type: 'object' },
  jailDir: '/tmp/jail',
};

const run = (stdout: string): CliRunResult => ({
  stdout,
  stderr: '',
  exitCode: 0,
  timedOut: false,
});

describe('claudeAdapter.build', () => {
  const common = [
    '--bare',
    '-p',
    '--system-prompt',
    'You are a judge.',
    '--tools',
    '',
    '--disallowedTools',
    '*',
    '--strict-mcp-config',
    '--max-turns',
    '1',
    '--no-session-persistence',
    '--output-format',
    'json',
  ];

  it('builds the exact argv without a model', () => {
    expect(claudeAdapter.build(base).args).toEqual(common);
  });

  it('adds --model when given', () => {
    expect(claudeAdapter.build({ ...base, model: 'sonnet' }).args).toEqual([
      ...common,
      '--model',
      'sonnet',
    ]);
  });

  it('puts prompt and schema instruction on stdin, without system text or leading blank lines', () => {
    const { stdin } = claudeAdapter.build(base);
    expect(stdin).toContain('Is the label ok?');
    expect(stdin).toContain('JSON schema');
    expect(stdin).toContain('{"type":"object"}');
    expect(stdin).not.toContain('You are a judge.');
    expect(stdin).toBe(stdin?.trimStart());
  });

  it('always passes --bare and never --json-schema', () => {
    for (const req of [base, { ...base, jsonSchema: undefined }, { ...base, model: 'x' }]) {
      const { args } = claudeAdapter.build(req);
      expect(args).toContain('--bare');
      expect(args).not.toContain('--json-schema');
    }
  });
});

describe('claudeAdapter metadata', () => {
  it('never allowlists subscription tokens', () => {
    expect(claudeAdapter.envAllowlist).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
    expect(claudeAdapter.envAllowlist).not.toContain('ANTHROPIC_AUTH_TOKEN');
    expect(claudeAdapter.apiKey).toEqual({
      target: 'ANTHROPIC_API_KEY',
      sources: ['ANTHROPIC_API_KEY'],
    });
  });
});

describe('claudeAdapter.assertAllowed', () => {
  it('throws with an empty env', () => {
    expect(() => claudeAdapter.assertAllowed({})).toThrow(AiConfigError);
    expect(() => claudeAdapter.assertAllowed({})).toThrow(/claude\.ai/);
  });

  it('allows ANTHROPIC_API_KEY', () => {
    expect(() => claudeAdapter.assertAllowed({ ANTHROPIC_API_KEY: 'k' })).not.toThrow();
  });

  it('allows a custom apiKeyEnv', () => {
    expect(() => claudeAdapter.assertAllowed({ MY_KEY: 'k' }, 'MY_KEY')).not.toThrow();
    expect(() => claudeAdapter.assertAllowed({ ANTHROPIC_API_KEY: 'k' }, 'MY_KEY')).toThrow(
      /claude\.ai/,
    );
  });

  it.each(['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'])(
    'allows %s=1',
    (name) => {
      expect(() => claudeAdapter.assertAllowed({ [name]: '1' })).not.toThrow();
    },
  );

  it('refuses a claude.ai OAuth token passed as the API key, even with cloud credentials on', () => {
    const token = 'sk-ant-oat01-abcdefghijklmnop';
    for (const [env, apiKeyEnv] of [
      [{ ANTHROPIC_API_KEY: token }, undefined],
      [{ MY_KEY: token }, 'MY_KEY'],
      [{ ANTHROPIC_API_KEY: token, CLAUDE_CODE_USE_BEDROCK: '1' }, undefined],
    ] as Array<[Record<string, string>, string | undefined]>) {
      let err: unknown;
      try {
        claudeAdapter.assertAllowed(env, apiKeyEnv);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(AiConfigError);
      expect((err as Error).message).toMatch(/claude\.ai login token/);
      expect((err as Error).message).not.toContain(token);
    }
  });

  it('refuses ai.apiKeyEnv CLAUDE_CODE_OAUTH_TOKEN, set or not', () => {
    for (const env of [{ CLAUDE_CODE_OAUTH_TOKEN: 'anything' }, { ANTHROPIC_API_KEY: 'k' }]) {
      expect(() => claudeAdapter.assertAllowed(env, 'CLAUDE_CODE_OAUTH_TOKEN')).toThrow(
        AiConfigError,
      );
      expect(() => claudeAdapter.assertAllowed(env, 'CLAUDE_CODE_OAUTH_TOKEN')).toThrow(
        /claude\.ai login/,
      );
    }
  });

  it('still allows ordinary API keys that merely contain "oat"', () => {
    expect(() =>
      claudeAdapter.assertAllowed({ ANTHROPIC_API_KEY: 'sk-ant-api03-oat-xyz' }),
    ).not.toThrow();
  });

  it.each(['0', 'false'])('still throws when CLAUDE_CODE_USE_BEDROCK=%s', (value) => {
    expect(() => claudeAdapter.assertAllowed({ CLAUDE_CODE_USE_BEDROCK: value })).toThrow(
      /claude\.ai/,
    );
  });
});

describe('claudeAdapter.parse', () => {
  it('returns the result text', () => {
    const out = claudeAdapter.parse(
      run(
        JSON.stringify({
          type: 'result',
          subtype: 'success',
          is_error: false,
          result: '{"ok":true}',
        }),
      ),
    );
    expect(out).toEqual({ text: '{"ok":true}', toolEvents: [] });
  });

  it('takes the model from modelUsage', () => {
    const out = claudeAdapter.parse(
      run(
        JSON.stringify({
          type: 'result',
          is_error: false,
          result: 'x',
          modelUsage: { 'claude-sonnet-4': {} },
        }),
      ),
    );
    expect(out.model).toBe('claude-sonnet-4');
  });

  it('throws AiProviderError on is_error', () => {
    expect(() =>
      claudeAdapter.parse(run(JSON.stringify({ type: 'result', is_error: true, result: 'boom' }))),
    ).toThrow(/claude reported an error: boom/);
  });

  it('throws AiProviderError on non-JSON', () => {
    expect(() => claudeAdapter.parse(run('not json'))).toThrow(AiProviderError);
    expect(() => claudeAdapter.parse(run('not json'))).toThrow(/not JSON: not json/);
  });

  it('reports permission denials as tool events', () => {
    const out = claudeAdapter.parse(
      run(
        JSON.stringify({
          type: 'result',
          is_error: false,
          result: 'x',
          permission_denials: [{ tool_name: 'Bash' }, { tool_name: 'Read' }],
        }),
      ),
    );
    expect(out.toolEvents).toEqual(['Bash', 'Read']);
  });

  it('returns the breach, not an error, when is_error comes with permission denials', () => {
    const out = claudeAdapter.parse(
      run(
        JSON.stringify({
          type: 'result',
          subtype: 'error_max_turns',
          is_error: true,
          permission_denials: [{ tool_name: 'Bash' }],
        }),
      ),
    );
    expect(out.toolEvents).toEqual(['Bash']);
    expect(out.text).toBe('');
  });

  it('rejects a JSON array or scalar', () => {
    expect(() => claudeAdapter.parse(run('[1]'))).toThrow(AiProviderError);
    expect(() => claudeAdapter.parse(run('5'))).toThrow(AiProviderError);
  });

  it('throws when there is no result text and no breach', () => {
    expect(() =>
      claudeAdapter.parse(run(JSON.stringify({ type: 'result', is_error: false }))),
    ).toThrow('claude returned no result text');
  });
});
