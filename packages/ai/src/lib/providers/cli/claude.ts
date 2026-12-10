import { AiConfigError, AiProviderError } from '../../errors.js';
import type { CliAdapter, CliInvocation, CliParsed, CliRequest, CliRunResult } from './types.js';
import { cliPromptText } from './prompt.js';
import { excerpt } from './text.js';

const CLOUD_FLAGS = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
] as const;

const ENV_ALLOWLIST = [
  'ANTHROPIC_BASE_URL',
  ...CLOUD_FLAGS,
  'AWS_REGION',
  'AWS_DEFAULT_REGION',
  'AWS_PROFILE',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_BEARER_TOKEN_BEDROCK',
  'AWS_CONFIG_FILE',
  'AWS_SHARED_CREDENTIALS_FILE',
  'ANTHROPIC_VERTEX_PROJECT_ID',
  'CLOUD_ML_REGION',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_CLOUD_PROJECT',
  'ANTHROPIC_FOUNDRY_RESOURCE',
  'ANTHROPIC_FOUNDRY_API_KEY',
  'ANTHROPIC_FOUNDRY_BASE_URL',
  // Never CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_AUTH_TOKEN: those are subscription logins.
] as const;

/** The env var `claude setup-token` fills, and the prefix of the claude.ai OAuth tokens it holds. */
const OAUTH_TOKEN_ENV = 'CLAUDE_CODE_OAUTH_TOKEN';
const OAUTH_TOKEN_PREFIX = 'sk-ant-oat';

function isCloudFlagOn(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return v !== '' && v !== '0' && v !== 'false';
}

export const claudeAdapter: CliAdapter = {
  tool: 'claude',
  label: 'Claude Code',
  supportsImages: false,
  envAllowlist: ENV_ALLOWLIST,
  apiKey: { target: 'ANTHROPIC_API_KEY', sources: ['ANTHROPIC_API_KEY'] },

  assertAllowed(env, apiKeyEnv) {
    // The key the provider would hand over (same order as its apiKeyFor): a claude.ai login token
    // there is a subscription login in disguise, so it is refused even with cloud credentials on.
    const key = (apiKeyEnv ? env[apiKeyEnv] : undefined) || env['ANTHROPIC_API_KEY'];
    if (apiKeyEnv === OAUTH_TOKEN_ENV || key?.startsWith(OAUTH_TOKEN_PREFIX)) {
      throw new AiConfigError(
        `The key for Claude Code is a claude.ai login token (${apiKeyEnv === OAUTH_TOKEN_ENV ? OAUTH_TOKEN_ENV : 'it starts with sk-ant-oat'}). Clear A11Y never uses a claude.ai subscription login (Anthropic's terms don't allow it for third-party tools). Use an Anthropic API key from the Anthropic Console, or Bedrock, Vertex or Foundry credentials.`,
      );
    }
    if (env[apiKeyEnv ?? 'ANTHROPIC_API_KEY']) return;
    if (CLOUD_FLAGS.some((name) => isCloudFlagOn(env[name]))) return;
    throw new AiConfigError(
      "Claude Code can only be used with an Anthropic API key (ANTHROPIC_API_KEY or ai.apiKeyEnv) or Bedrock, Vertex or Foundry credentials. Clear A11Y never uses a claude.ai subscription login (Anthropic's terms don't allow it for third-party tools); it runs claude with --bare, which ignores that login.",
    );
  },

  build(req: CliRequest): CliInvocation {
    const args = [
      '--bare',
      '-p',
      '--system-prompt',
      req.system,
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
    if (req.model) args.push('--model', req.model);
    const stdin = cliPromptText({
      system: '',
      prompt: req.prompt,
      jsonSchema: req.jsonSchema,
    }).trim();
    return { args, env: {}, stdin };
  },

  parse(result: CliRunResult): CliParsed {
    let obj: unknown;
    try {
      obj = JSON.parse(result.stdout);
    } catch {
      throw new AiProviderError(
        `claude returned output that is not JSON: ${excerpt(result.stdout)}`,
      );
    }
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
      throw new AiProviderError(
        `claude returned output that is not a JSON object: ${excerpt(result.stdout)}`,
      );
    }
    const o = obj as {
      subtype?: unknown;
      is_error?: unknown;
      result?: unknown;
      permission_denials?: unknown;
      modelUsage?: unknown;
    };
    const toolEvents: string[] = [];
    if (Array.isArray(o.permission_denials)) {
      for (const d of o.permission_denials) {
        const name = (d as { tool_name?: unknown } | null)?.tool_name;
        toolEvents.push(typeof name === 'string' ? name : 'unknown');
      }
    }
    let model: string | undefined;
    if (typeof o.modelUsage === 'object' && o.modelUsage !== null)
      model = Object.keys(o.modelUsage)[0];
    const resultText = typeof o.result === 'string' ? o.result : undefined;
    // A breach wins over any error: the provider turns toolEvents into a lockdown failure.
    if (toolEvents.length > 0)
      return { text: resultText ?? '', ...(model ? { model } : {}), toolEvents };
    if (o.is_error === true) {
      const what = resultText || (typeof o.subtype === 'string' ? o.subtype : 'unknown error');
      throw new AiProviderError(`claude reported an error: ${excerpt(what)}`);
    }
    if (resultText === undefined) throw new AiProviderError('claude returned no result text');
    return { text: resultText, ...(model ? { model } : {}), toolEvents };
  },
};
