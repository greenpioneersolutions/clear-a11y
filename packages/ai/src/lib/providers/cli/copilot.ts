import { dataBlockRegExp } from '../../delimit.js';
import { AiProviderError } from '../../errors.js';
import { imageFiles } from './images.js';
import type { CliAdapter, CliInvocation, CliParsed, CliRequest, CliRunResult } from './types.js';
import { cliPromptText } from './prompt.js';

const EXCLUDED_TOOLS = [
  'bash',
  'powershell',
  'list_bash',
  'read_bash',
  'stop_bash',
  'write_bash',
  'list_powershell',
  'read_powershell',
  'stop_powershell',
  'write_powershell',
  'apply_patch',
  'create',
  'edit',
  'view',
  'glob',
  'grep',
  'web_fetch',
  'task',
  'list_agents',
  'read_agent',
  'write_agent',
  'skill',
  'ask_user',
].join(',');

const DENY_RULES = ['shell', 'write', 'read', 'url', 'memory'];

/**
 * Copilot reads `@path` in a prompt and includes that file. Inside page-data blocks (JSON) every
 * `@` becomes the JSON escape `\u0040`: same value for the model, but no file mention.
 */
export function neutralizeAtMentions(prompt: string): string {
  return prompt.replace(
    dataBlockRegExp(),
    (_m, open: string, body: string, close: string) =>
      `${open}${body.replace(/@/g, '\\u0040')}${close}`,
  );
}

/** Max prompt size that fits on the command line (Windows is much tighter). See `copilotPromptSize`. */
export function copilotPromptLimit(platform: string = process.platform): number {
  return platform === 'win32' ? 30_000 : 120_000;
}

/**
 * The prompt's size as the command line limit counts it: UTF-16 units on Windows (the command line
 * is a UTF-16 string there), bytes elsewhere (argv is UTF-8 bytes, so non-Latin text counts 2-4x).
 */
export function copilotPromptSize(text: string, platform: string = process.platform): number {
  return platform === 'win32' ? text.length : Buffer.byteLength(text, 'utf8');
}

/** Unwraps a single ```json fenced block if the whole answer is one. */
function unfence(text: string): string {
  const m = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i.exec(text);
  return m ? m[1].trim() : text;
}

export const copilotAdapter: CliAdapter = {
  tool: 'copilot',
  label: 'GitHub Copilot CLI',
  supportsImages: true,
  envAllowlist: [
    'COPILOT_GITHUB_TOKEN',
    'GH_TOKEN',
    'COPILOT_HOME',
    'GH_CONFIG_DIR',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
  ],
  assertAllowed() {
    // Copilot uses the user's own stored login; nothing to refuse.
  },
  build(req: CliRequest): CliInvocation {
    const promptText = neutralizeAtMentions(cliPromptText(req));
    const size = copilotPromptSize(promptText);
    if (size > copilotPromptLimit()) {
      const unit = process.platform === 'win32' ? 'characters' : 'bytes';
      throw new AiProviderError(
        `The prompt is too long for the copilot command line (${size} ${unit}). Lower ai.maxCandidatesPerJudge or use another provider.`,
      );
    }
    const args = [
      '-p',
      promptText,
      '-s',
      '--no-ask-user',
      '--no-custom-instructions',
      '--disable-builtin-mcps',
      '--disable-mcp-server=computer-use',
      `--excluded-tools=${EXCLUDED_TOOLS}`,
      ...DENY_RULES.map((r) => `--deny-tool=${r}`),
    ];
    if (req.model) args.push(`--model=${req.model}`);
    const files: Record<string, string | Buffer> = {};
    for (const { name, data } of imageFiles(req.images)) {
      files[name] = data;
      args.push(`--attachment=${name}`);
    }
    return { args, env: {}, ...(Object.keys(files).length ? { files } : {}) };
  },
  parse(result: CliRunResult): CliParsed {
    return { text: unfence(result.stdout.trim()), model: undefined, toolEvents: [] };
  },
};
