import { describe, expect, it } from 'vitest';
import {
  copilotAdapter,
  copilotPromptLimit,
  copilotPromptSize,
  neutralizeAtMentions,
} from './copilot.js';
import { buildPrompt, delimitPageData } from '../../delimit.js';

const base = { system: 'SYS', prompt: 'USER', jailDir: '/tmp/jail' };
const EXCLUDED =
  'bash,powershell,list_bash,read_bash,stop_bash,write_bash,list_powershell,read_powershell,stop_powershell,write_powershell,apply_patch,create,edit,view,glob,grep,web_fetch,task,list_agents,read_agent,write_agent,skill,ask_user';

describe('copilotAdapter.build', () => {
  it('builds the exact locked-down argv', () => {
    const inv = copilotAdapter.build({ ...base, jsonSchema: { type: 'object' }, model: 'gpt-5' });
    expect(inv.args).toEqual([
      '-p',
      'SYS\n\nUSER\n\nAnswer with exactly one JSON object that matches this JSON schema, and nothing else (no prose, no code fence):\n{"type":"object"}',
      '-s',
      '--no-ask-user',
      '--no-custom-instructions',
      '--disable-builtin-mcps',
      '--disable-mcp-server=computer-use',
      `--excluded-tools=${EXCLUDED}`,
      '--deny-tool=shell',
      '--deny-tool=write',
      '--deny-tool=read',
      '--deny-tool=url',
      '--deny-tool=memory',
      '--model=gpt-5',
    ]);
    expect(inv.env).toEqual({});
    expect(inv.stdin).toBeUndefined();
  });

  it('omits --model without a model and never allows tools', () => {
    const { args } = copilotAdapter.build(base);
    expect(args.some((a) => a.startsWith('--model'))).toBe(false);
    for (const bad of ['--allow-all-tools', '--yolo', '--trust-folder'])
      expect(args).not.toContain(bad);
    expect(args.some((a) => a.startsWith('--allow-tool'))).toBe(false);
  });

  it('puts system, prompt and schema instruction in the prompt', () => {
    const text = copilotAdapter.build({ ...base, jsonSchema: { a: 1 } }).args[1];
    expect(text).toContain('SYS');
    expect(text).toContain('USER');
    expect(text).toContain('matches this JSON schema');
  });

  it('turns images into files and --attachment args', () => {
    const inv = copilotAdapter.build({
      ...base,
      images: [
        { mediaType: 'image/png', data: Buffer.from('a').toString('base64') },
        { mediaType: 'image/jpeg', data: Buffer.from('b').toString('base64') },
        { mediaType: 'image/x-weird', data: Buffer.from('c').toString('base64') },
      ],
    });
    expect(Object.keys(inv.files ?? {})).toEqual(['image-0.png', 'image-1.jpg', 'image-2.bin']);
    expect((inv.files?.['image-0.png'] as Buffer).toString()).toBe('a');
    expect(inv.args).toContain('--attachment=image-0.png');
    expect(inv.args).toContain('--attachment=image-1.jpg');
    expect(inv.args).toContain('--attachment=image-2.bin');
  });

  it('neutralizes @ inside page data in the built prompt', () => {
    const prompt = `Look at @outside\n${delimitPageData({ t: '@~/.ssh/id_rsa' }, 'abc123def')}`;
    const text = copilotAdapter.build({ ...base, prompt }).args[1];
    expect(text).toContain('@outside');
    expect(text).not.toContain('@~/.ssh');
    expect(text).toContain('\\u0040~/.ssh/id_rsa');
  });
});

describe('copilot prompt size guard', () => {
  it('has per-platform limits', () => {
    expect(copilotPromptLimit('win32')).toBe(30_000);
    expect(copilotPromptLimit('darwin')).toBe(120_000);
    expect(copilotPromptLimit('linux')).toBe(120_000);
  });
  it('measures bytes on POSIX and UTF-16 units on Windows', () => {
    expect(copilotPromptSize('abc', 'linux')).toBe(3);
    expect(copilotPromptSize('é€', 'darwin')).toBe(5);
    expect(copilotPromptSize('é€', 'win32')).toBe(2);
  });

  it.skipIf(process.platform === 'win32')(
    'counts bytes against the POSIX limit (multi-byte text)',
    () => {
      const limit = copilotPromptLimit();
      // Fewer characters than the limit, but more bytes.
      const wide = '€'.repeat(Math.ceil(limit / 3) + 10);
      expect(wide.length).toBeLessThan(limit);
      expect(() => copilotAdapter.build({ ...base, prompt: wide })).toThrow(
        /too long for the copilot command line \(\d+ bytes\)/,
      );
    },
  );

  it('throws when the prompt is over the limit on this platform', () => {
    const limit = copilotPromptLimit();
    const big = 'x'.repeat(limit + 1);
    expect(() => copilotAdapter.build({ ...base, prompt: big })).toThrow(
      /too long for the copilot command line/,
    );
    expect(() => copilotAdapter.build({ ...base, prompt: 'x'.repeat(limit - 100) })).not.toThrow();
  });
});

describe('neutralizeAtMentions', () => {
  it('escapes every @ in nested data from the real buildPrompt, keeping the value', () => {
    const data = { a: '@x', n: { b: ['@y', { c: 'me@example.com' }], d: 1 }, '@key': true };
    const prompt = buildPrompt('Judge @this:\n{{page_data}}\nthanks @you', data, 'abc123def');
    const out = neutralizeAtMentions(prompt);
    const body = /<page_data[^>]*>([\s\S]*)<\/page_data>/.exec(out)?.[1] ?? '';
    expect(body).not.toContain('@');
    expect(JSON.parse(body)).toEqual(data);
    expect(out.startsWith('Judge @this:')).toBe(true);
    expect(out.endsWith('thanks @you')).toBe(true);
  });
  it('replaces @ inside a block and keeps it outside', () => {
    const out = neutralizeAtMentions(
      'hi @a\n<page_data nonce="abcdef">{"x":"@b"}</page_data>\nbye @c',
    );
    expect(out).toBe('hi @a\n<page_data nonce="abcdef">{"x":"\\u0040b"}</page_data>\nbye @c');
  });
  it('handles several blocks', () => {
    const out = neutralizeAtMentions(
      '<page_data nonce="abcdef">@1</page_data> @mid <page_data nonce="ghijkl">@2 @3</page_data>',
    );
    expect(out).toBe(
      '<page_data nonce="abcdef">\\u00401</page_data> @mid <page_data nonce="ghijkl">\\u00402 \\u00403</page_data>',
    );
  });
  it('keeps the JSON value identical', () => {
    const out = neutralizeAtMentions(delimitPageData({ t: '@x' }, 'abcdef'));
    const body = /<page_data[^>]*>([\s\S]*)<\/page_data>/.exec(out)?.[1] ?? '';
    expect(JSON.parse(body)).toEqual({ t: '@x' });
  });
});

describe('copilotAdapter other fields', () => {
  it('has the expected metadata', () => {
    expect(copilotAdapter.tool).toBe('copilot');
    expect(copilotAdapter.supportsImages).toBe(true);
    expect(copilotAdapter.envAllowlist).toContain('COPILOT_GITHUB_TOKEN');
    expect(copilotAdapter.envAllowlist).not.toContain('GITHUB_TOKEN');
    expect(copilotAdapter.apiKey).toBeUndefined();
    expect(() => copilotAdapter.assertAllowed({})).not.toThrow();
  });
});

describe('copilotAdapter.parse', () => {
  const run = (stdout: string) => ({ stdout, stderr: '', exitCode: 0, timedOut: false });
  it('returns trimmed plain text', () => {
    expect(copilotAdapter.parse(run('  {"a":1}\n'))).toEqual({
      text: '{"a":1}',
      model: undefined,
      toolEvents: [],
    });
  });
  it('unwraps a json fence', () => {
    expect(copilotAdapter.parse(run('```json\n{"a":1}\n```\n')).text).toBe('{"a":1}');
  });
  it('reports no tool events (-s has no event stream)', () => {
    expect(copilotAdapter.parse(run('ok')).toolEvents).toEqual([]);
  });
});
