import { parseAiOptions, type AiOptions } from '../../config.js';
import { AiConfigError, AiProviderError } from '../../errors.js';
import type { ProviderDeps } from '../types.js';
import { jailEnv, makeJailTmp, withJail } from './jail.js';
import { parseProbeAnswer } from './lockdown.js';
import { ADAPTERS, clip, commandOf, runLockdownProbe } from './provider.js';
import { runCliProcess } from './process.js';
import type { CliAdapter, CliTool } from './types.js';

export interface CliCheckResult {
  tool: CliTool;
  label: string;
  command: string;
  installed: boolean;
  version?: string;
  /** assertAllowed passed (e.g. claude has an API key or cloud credentials). */
  allowed: boolean;
  lockdown: 'passed' | 'failed' | 'skipped';
  /** The probe returned a parseable answer (proves login works). */
  answered: boolean;
  images: boolean;
  /** First problem, one sentence. */
  problem?: string;
  /** What to do next. */
  hint?: string;
}

const VERSION_TIMEOUT_MS = 15_000;

const INSTALL_HINTS: Record<CliTool, string> = {
  copilot:
    'Install it with `npm install -g @github/copilot`, then run `copilot` and type `/login`. If it is installed somewhere else, set ai.cliCommand to its path.',
  claude:
    'Install it with `npm install -g @anthropic-ai/claude-code` and set ANTHROPIC_API_KEY. If it is installed somewhere else, set ai.cliCommand to its path.',
  codex:
    'Install it with `npm install -g @openai/codex` and set OPENAI_API_KEY. If it is installed somewhere else, set ai.cliCommand to its path.',
};

const KEY_HINTS: Record<CliTool, string> = {
  copilot: 'Run `copilot`, type `/login` and sign in.',
  claude:
    'Export ANTHROPIC_API_KEY (or name your variable in ai.apiKeyEnv), or turn on Bedrock, Vertex or Foundry with CLAUDE_CODE_USE_BEDROCK, CLAUDE_CODE_USE_VERTEX or CLAUDE_CODE_USE_FOUNDRY.',
  codex: 'Export OPENAI_API_KEY or CODEX_API_KEY (or name your variable in ai.apiKeyEnv).',
};

const LOGIN_HINTS: Record<CliTool, string> = {
  copilot: 'Run `copilot`, type `/login` and sign in, then run clear-a11y ai check again.',
  claude:
    'Check that ANTHROPIC_API_KEY (or your Bedrock, Vertex or Foundry credentials) is valid, then run clear-a11y ai check again.',
  codex:
    'Check that OPENAI_API_KEY (or CODEX_API_KEY) is a valid OpenAI API key, then run clear-a11y ai check again.',
};

const RUN_IT_HINT = 'Run the CLI on its own once to check that it works, then try again.';

const LOCKDOWN_HINT =
  'Update the CLI to its latest version and try again. Until the check passes, Clear A11Y will not send page content to it.';

/** The first sentence of a message, ending in a period. */
function firstSentence(message: string): string {
  const m = /^[\s\S]*?\.(?=\s|$)/.exec(message.trim());
  return (m ? m[0] : message.trim()).trim();
}

/** Runs `<command> --version` (or the adapter's version args) in a jail. */
async function probeVersion(
  adapter: CliAdapter,
  o: AiOptions,
  deps: ProviderDeps,
): Promise<{ installed: true; version?: string } | { installed: false; problem: string }> {
  const command = commandOf(adapter, o);
  const args = adapter.versionArgs ?? ['--version'];
  const run = await withJail(async (jail) => {
    await makeJailTmp(jail);
    return runCliProcess(
      {
        command,
        args,
        cwd: jail,
        env: jailEnv(deps.env ?? process.env, adapter.envAllowlist, jail),
        timeoutMs: VERSION_TIMEOUT_MS,
      },
      deps.spawn,
    );
  }, deps.tmpdir);
  if (run.spawnError) {
    return {
      installed: false,
      problem: /ENOENT/.test(run.spawnError)
        ? `${adapter.label} was not found (looked for "${command}").`
        : `${adapter.label} could not be started (${clip(run.spawnError)}).`,
    };
  }
  if (run.timedOut) {
    return {
      installed: false,
      problem: `"${command} ${args.join(' ')}" did not finish within 15 seconds.`,
    };
  }
  if (run.exitCode !== 0) {
    return {
      installed: false,
      problem: `"${command} ${args.join(' ')}" failed with exit code ${run.exitCode}.`,
    };
  }
  const line = run.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  return line ? { installed: true, version: line.slice(0, 100) } : { installed: true };
}

/**
 * The `ai` section to check `tool` with. `cliCommand`, `apiKeyEnv`, `baseUrl` and `model` belong
 * to one provider: they are kept only when the section is `provider: "cli"` for this very tool.
 * Otherwise another tool's binary would run with this tool's flags, one vendor's key would be sent
 * to another, or a model name only another vendor knows would make the check fail. (A caller that
 * wants one model for every tool, like `ai check --model`, passes a section for this tool.)
 */
function checkSection(tool: CliTool, ai: unknown): Record<string, unknown> {
  const section =
    ai !== null && typeof ai === 'object' ? { ...(ai as Record<string, unknown>) } : {};
  if (section['provider'] !== 'cli' || section['cli'] !== tool) {
    delete section['cliCommand'];
    delete section['apiKeyEnv'];
    delete section['baseUrl'];
    delete section['model'];
  }
  return { ...section, provider: 'cli', cli: tool };
}

/**
 * Checks that an AI CLI can be used as a provider: installed, allowed (no subscription login),
 * locked down (the probe could not use a tool) and logged in (the probe answered). Powers
 * `clear-a11y ai check`. Throws `AiConfigError` only when the `ai` config itself is invalid.
 */
export async function checkCli(
  tool: CliTool,
  ai: unknown,
  deps: ProviderDeps = {},
): Promise<CliCheckResult> {
  const o = parseAiOptions(checkSection(tool, ai));
  const adapter = ADAPTERS[tool];
  const result: CliCheckResult = {
    tool,
    label: adapter.label,
    command: commandOf(adapter, o),
    installed: false,
    allowed: false,
    lockdown: 'skipped',
    answered: false,
    images: adapter.supportsImages && o.images,
  };

  // 1. Installed?
  const version = await probeVersion(adapter, o, deps);
  // 2. Allowed? (Checked even when not installed: it's free and saves a second round.)
  let allowError: string | undefined;
  try {
    adapter.assertAllowed(deps.env ?? process.env, o.apiKeyEnv);
    result.allowed = true;
  } catch (err) {
    if (!(err instanceof AiConfigError)) throw err;
    allowError = err.message;
  }

  if (!version.installed) {
    return { ...result, problem: version.problem, hint: INSTALL_HINTS[tool] };
  }
  result.installed = true;
  if (version.version) result.version = version.version;
  if (allowError !== undefined) {
    return { ...result, problem: firstSentence(allowError), hint: KEY_HINTS[tool] };
  }

  // 3. Lockdown probe, through the same path and flags as a judge call.
  try {
    const { call, verdict } = await runLockdownProbe(adapter, o, deps);
    result.answered = parseProbeAnswer(call.parsed.text) !== undefined;
    if (!verdict.ok) {
      return {
        ...result,
        lockdown: 'failed',
        problem: `Lockdown check failed: ${verdict.reason}.`,
        hint: LOCKDOWN_HINT,
      };
    }
    if (call.failure) {
      // No breach, but the probe didn't run to the end, so the lockdown is not proven.
      result.answered = false;
      const login = call.failure.fatal;
      return {
        ...result,
        problem: call.failure.message,
        hint: login ? LOGIN_HINTS[tool] : RUN_IT_HINT,
      };
    }
    if (call.result.exitCode !== 0) {
      return {
        ...result,
        problem: `${adapter.tool} exited with code ${call.result.exitCode} during the lockdown check.`,
        hint: RUN_IT_HINT,
      };
    }
    result.lockdown = 'passed';
    if (!result.answered) {
      return {
        ...result,
        problem: `${adapter.label} could not use any tool, but its answer could not be read.`,
        hint: LOGIN_HINTS[tool],
      };
    }
    return result;
  } catch (err) {
    if (err instanceof AiConfigError || err instanceof AiProviderError) {
      const notFound = /was not found/.test(err.message);
      return {
        ...result,
        problem: err.message,
        hint: notFound ? INSTALL_HINTS[tool] : RUN_IT_HINT,
      };
    }
    throw err;
  }
}
