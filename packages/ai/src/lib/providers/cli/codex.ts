import { join } from 'node:path';
import { AiConfigError, AiProviderError } from '../../errors.js';
import type { CliAdapter, CliInvocation, CliParsed, CliRequest, CliRunResult } from './types.js';
import { cliPromptText } from './prompt.js';

const TOOL_ITEM_TYPES = new Set(['command_execution', 'file_change', 'mcp_tool_call', 'web_search']);

function imageExtension(mediaType: string): string {
  switch (mediaType.toLowerCase()) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}

function build(req: CliRequest): CliInvocation {
  const files: Record<string, string | Buffer> = { 'codex-home/.keep': '' };
  const args = [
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
  if (req.jsonSchema) {
    args.push('--output-schema', 'schema.json');
    files['schema.json'] = JSON.stringify(req.jsonSchema);
  }
  if (req.model) args.push('-m', req.model);
  (req.images ?? []).forEach((img, i) => {
    const name = `image-${i}.${imageExtension(img.mediaType)}`;
    files[name] = Buffer.from(img.data, 'base64');
    args.push('-i', name);
  });
  args.push('-');
  return {
    args,
    env: { CODEX_HOME: join(req.jailDir, 'codex-home') },
    stdin: cliPromptText(req),
    files,
    answerFile: 'answer.txt',
  };
}

function parse(result: CliRunResult): CliParsed {
  const toolEvents: string[] = [];
  let lastMessage: string | undefined;
  let failure: string | undefined;
  let model: string | undefined;
  for (const line of result.stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }
    const type = ev['type'];
    const item = ev['item'] as { type?: unknown; text?: unknown } | undefined;
    if ((type === 'item.started' || type === 'item.completed') && item && typeof item.type === 'string') {
      if (TOOL_ITEM_TYPES.has(item.type)) toolEvents.push(item.type);
      else if (type === 'item.completed' && item.type === 'agent_message' && typeof item.text === 'string') {
        lastMessage = item.text;
      }
    } else if (type === 'turn.failed' || type === 'error') {
      const err = ev['error'] as { message?: unknown } | undefined;
      const msg = typeof err?.message === 'string' ? err.message : typeof ev['message'] === 'string' ? ev['message'] : undefined;
      failure = msg ?? 'unknown error';
    }
    if (typeof ev['model'] === 'string') model = ev['model'];
  }
  const answer = result.answerFileText?.trim() ? result.answerFileText.trim() : lastMessage?.trim();
  if (!answer) {
    throw new AiProviderError(failure ? `codex reported an error: ${failure}` : 'codex returned no answer');
  }
  return { text: answer, model, toolEvents };
}

export const codexAdapter: CliAdapter = {
  tool: 'codex',
  label: 'OpenAI Codex CLI',
  supportsImages: true,
  envAllowlist: ['OPENAI_BASE_URL'],
  versionArgs: ['--version'],
  apiKey: { target: 'CODEX_API_KEY', sources: ['CODEX_API_KEY', 'OPENAI_API_KEY'] },
  assertAllowed(env, apiKeyEnv) {
    const has = (name?: string) => !!name && !!env[name];
    if (has(apiKeyEnv) || has('CODEX_API_KEY') || has('OPENAI_API_KEY')) return;
    throw new AiConfigError(
      'The Codex CLI is supported with an OpenAI API key only (CODEX_API_KEY, OPENAI_API_KEY or ai.apiKeyEnv). Signing in with a ChatGPT plan is not supported yet.',
    );
  },
  build,
  parse,
};
