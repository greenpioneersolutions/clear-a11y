import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AiConfigError, AiProviderError } from '../../errors.js';
import { codexAdapter } from './codex.js';
import type { CliRunResult } from './types.js';

const jailDir = join('/tmp', 'jail-1');

const LOCK = [
  'exec',
  '--skip-git-repo-check',
  '--sandbox',
  'read-only',
  '--ephemeral',
  '--ignore-user-config',
  '--ignore-rules',
  '--json',
  '-o',
  'answer.txt',
  '-c',
  'approval_policy="never"',
  '-c',
  'features.shell_tool=false',
  '-c',
  'features.view_image=false',
  '-c',
  'web_search="disabled"',
  '-c',
  'forced_login_method="api"',
];

const run = (over: Partial<CliRunResult>): CliRunResult => ({
  stdout: '',
  stderr: '',
  exitCode: 0,
  timedOut: false,
  ...over,
});
const line = (o: object) => JSON.stringify(o);

describe('codexAdapter.build', () => {
  it('builds the minimal argv', () => {
    const inv = codexAdapter.build({ system: 'sys', prompt: 'p', jailDir });
    expect(inv.args).toEqual([...LOCK, '-']);
    expect(inv.stdin).toBe('sys\n\np');
    expect(inv.answerFile).toBe('answer.txt');
  });

  it('adds schema, model and images in order, with - last', () => {
    const schema = { type: 'object' };
    const inv = codexAdapter.build({
      system: 's',
      prompt: 'p',
      jsonSchema: schema,
      model: 'gpt-x',
      jailDir,
      images: [
        { mediaType: 'image/png', data: Buffer.from('a').toString('base64') },
        { mediaType: 'image/jpeg', data: Buffer.from('b').toString('base64') },
      ],
    });
    expect(inv.args).toEqual([
      ...LOCK,
      '--output-schema',
      'schema.json',
      '-m',
      'gpt-x',
      '-i',
      'image-0.png',
      '-i',
      'image-1.jpg',
      '-',
    ]);
    expect(inv.args.at(-1)).toBe('-');
    expect(inv.files?.['schema.json']).toBe(JSON.stringify(schema));
    expect(inv.files?.['image-0.png']).toEqual(Buffer.from('a'));
    expect(inv.files?.['image-1.jpg']).toEqual(Buffer.from('b'));
  });

  it('never loosens the sandbox', () => {
    const inv = codexAdapter.build({ system: '', prompt: 'p', model: 'm', jailDir });
    const all = inv.args.join(' ');
    expect(all).not.toContain('danger-full-access');
    expect(all).not.toContain('workspace-write');
    expect(all).not.toContain('--full-auto');
  });

  it('points CODEX_HOME inside the jail and creates it', () => {
    const inv = codexAdapter.build({ system: '', prompt: 'p', jailDir });
    expect(inv.env['CODEX_HOME']).toBe(join(jailDir, 'codex-home'));
    expect(inv.files).toHaveProperty(['codex-home/.keep'], '');
  });

  it('tells the tripwire to ignore its own state folder', () => {
    expect(codexAdapter.build({ system: '', prompt: 'p', jailDir }).ignorePaths).toEqual([
      'codex-home/',
    ]);
  });
});

describe('codexAdapter.assertAllowed', () => {
  it('throws without a key', () => {
    expect(() => codexAdapter.assertAllowed({})).toThrow(AiConfigError);
    expect(() => codexAdapter.assertAllowed({ CODEX_API_KEY: '' }, 'MY_KEY')).toThrow(
      /API key only/,
    );
  });
  it('passes with any key source', () => {
    expect(() => codexAdapter.assertAllowed({ CODEX_API_KEY: 'k' })).not.toThrow();
    expect(() => codexAdapter.assertAllowed({ OPENAI_API_KEY: 'k' })).not.toThrow();
    expect(() => codexAdapter.assertAllowed({ MY_KEY: 'k' }, 'MY_KEY')).not.toThrow();
  });
});

describe('codexAdapter.parse', () => {
  it('prefers the answer file', () => {
    const stdout = line({
      type: 'item.completed',
      item: { type: 'agent_message', text: 'from stream' },
    });
    const out = codexAdapter.parse(run({ stdout, answerFileText: '{"ok":true}\n' }));
    expect(out).toEqual({ text: '{"ok":true}', model: undefined, toolEvents: [] });
  });

  it('falls back to the last agent_message', () => {
    const stdout = [
      line({ type: 'item.completed', item: { type: 'agent_message', text: 'first' } }),
      line({ type: 'item.completed', item: { type: 'agent_message', text: 'last' } }),
    ].join('\n');
    expect(codexAdapter.parse(run({ stdout })).text).toBe('last');
  });

  it('throws when there is no answer', () => {
    expect(() => codexAdapter.parse(run({ stdout: 'noise' }))).toThrow(AiProviderError);
    expect(() => codexAdapter.parse(run({ stdout: 'noise' }))).toThrow('codex returned no answer');
  });

  it('records tool events', () => {
    const stdout = ['command_execution', 'file_change', 'mcp_tool_call', 'web_search']
      .map((t) => line({ type: 'item.started', item: { type: t } }))
      .join('\n');
    const out = codexAdapter.parse(run({ stdout, answerFileText: 'x' }));
    expect(out.toolEvents).toEqual([
      'command_execution',
      'file_change',
      'mcp_tool_call',
      'web_search',
    ]);
  });

  it('skips non-JSON lines', () => {
    const stdout = [
      'WARN something',
      '{not json',
      line({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }),
    ].join('\n');
    expect(codexAdapter.parse(run({ stdout })).text).toBe('ok');
  });

  it('throws with the message on turn.failed and no text', () => {
    const stdout = line({ type: 'turn.failed', error: { message: 'bad key' } });
    expect(() => codexAdapter.parse(run({ stdout }))).toThrow(/bad key/);
  });

  it('returns tool events instead of throwing when the turn failed', () => {
    const stdout = [
      line({ type: 'item.started', item: { type: 'command_execution' } }),
      line({ type: 'turn.failed', error: { message: 'nope' } }),
    ].join('\n');
    expect(codexAdapter.parse(run({ stdout }))).toEqual({
      text: '',
      model: undefined,
      toolEvents: ['command_execution'],
    });
  });

  it('ignores an error event when an answer exists', () => {
    const stdout = [
      line({ type: 'error', message: 'transient' }),
      line({ type: 'item.completed', item: { type: 'agent_message', text: 'fine' } }),
    ].join('\n');
    expect(codexAdapter.parse(run({ stdout })).text).toBe('fine');
  });

  it('shortens long error messages to one line', () => {
    const stdout = line({ type: 'turn.failed', error: { message: `a\n\n${'b'.repeat(500)}` } });
    let msg = '';
    try {
      codexAdapter.parse(run({ stdout }));
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).not.toContain('\n');
    expect(msg.length).toBeLessThan(260);
  });
});
