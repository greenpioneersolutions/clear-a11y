import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CLI_TOOLS, readConfigFile, type CliTool } from '@clear-a11y/runner';
import {
  COLOR_SCHEMES,
  TIERS,
  ViewportSchema,
  type ClearA11yConfigInput,
  type ColorScheme,
  type Tier,
  type Viewport,
} from '@clear-a11y/core';

const NAMED_VIEWPORTS: Record<string, Viewport> = {
  desktop: { name: 'desktop', width: 1280, height: 800 },
  mobile: { name: 'mobile', width: 375, height: 812 },
  reflow: { name: 'reflow', width: 320, height: 256 },
};

/** "desktop", "mobile", "reflow" or "1024x768". */
export function parseViewport(value: string): Viewport {
  const named = NAMED_VIEWPORTS[value];
  if (named) return named;
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(value);
  if (!m)
    throw new Error(`Unknown viewport "${value}". Use desktop, mobile, reflow or WIDTHxHEIGHT.`);
  return ViewportSchema.parse({ name: value, width: Number(m[1]), height: Number(m[2]) });
}

/** `--color-scheme light,dark`: the colour schemes to scan in. Light is always scanned. */
export function parseColorSchemes(values: readonly string[]): ColorScheme[] {
  for (const v of values)
    if (!(COLOR_SCHEMES as readonly string[]).includes(v))
      throw new Error(`Unknown colour scheme "${v}". Use light or light,dark.`);
  const schemes = COLOR_SCHEMES.filter((s) => values.includes(s));
  if (!schemes.includes('light'))
    throw new Error(
      '--color-scheme must include light: every scan runs in light, dark adds a pass.',
    );
  return schemes;
}

export function parseTier(value: string): Tier {
  if (!(TIERS as readonly string[]).includes(value))
    throw new Error(`--fail-on must be one of ${TIERS.join(', ')}`);
  return value as Tier;
}

/** `--ai`: one of the supported AI command-line tools. */
export function parseAiTool(value: string): CliTool {
  if (!(CLI_TOOLS as readonly string[]).includes(value))
    throw new Error(`Use one of ${CLI_TOOLS.join(', ')}.`);
  return value as CliTool;
}

export const parseList = (value: string): string[] =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export interface ScanFlags {
  config?: string;
  out: string;
  format: string[];
  viewport?: string[];
  /** `--color-scheme`: parsed by `parseColorSchemes` (sets `colorSchemes`). */
  colorScheme?: ColorScheme[];
  crawl?: boolean;
  maxPages?: number;
  engines?: string[];
  failOn?: Tier;
  screenshots: boolean;
  json?: boolean;
  trustRepoPlugins?: boolean;
  storybookUrl?: string;
  storybookStatic?: string;
  boot?: boolean;
  maxStories?: number;
  previous?: string;
  review?: string;
  /** `--recommend`: sets `ai.recommend` (AI-generated suggestions; needs an AI provider). */
  recommend?: boolean;
  /** `--ai`: run the AI judges through this AI command-line tool (sets `ai.provider` "cli"). */
  ai?: string;
  /** `--ai-model`: model for the AI judges (sets `ai.model`). */
  aiModel?: string;
  // App scans (`scan app://<appId>`): mapped into the `native` config section.
  /** `--app`: app build to install (.apk, .app, .ipa). */
  app?: string;
  /** `--platform`: `android` or `ios`, checked by `parsePlatform`. */
  platform?: string;
  /** `--screen`: deep links, one per screen. */
  screen?: string[];
  appiumUrl?: string;
  device?: string;
  /** `--keyboard`: Android external-keyboard walk. */
  keyboard?: boolean;
  explore?: boolean;
  /** `--screen-reader`: Android TalkBack confirmation. */
  screenReader?: boolean;
  sourceRoot?: string;
  /** `--record`: folder where captures are saved (not part of the config). */
  record?: string;
  /** `--flow`: recorded flow files to replay (added to `flows.files`). */
  flow?: string[];
}

/** Flags of `clear-a11y retest` (a subset of scan's, plus the review export and repo path). */
export interface RetestFlags extends Pick<
  ScanFlags,
  | 'config'
  | 'out'
  | 'format'
  | 'engines'
  | 'failOn'
  | 'screenshots'
  | 'json'
  | 'recommend'
  | 'ai'
  | 'aiModel'
> {
  review?: string;
  repo?: string;
}

export type ScanTarget =
  | { kind: 'repo'; path: string }
  | { kind: 'site'; urls: string[] }
  | { kind: 'app'; appId: string };

export type NativePlatform = 'android' | 'ios';

/** `--platform`: "android" or "ios". */
export function parsePlatform(value: string): NativePlatform {
  if (value === 'android' || value === 'ios') return value;
  throw new Error(`--platform must be android or ios, not "${value}".`);
}

const APP_SCHEME = /^app:\/\//i;
/** Android package names and iOS bundle ids: dot-separated letters, digits, "_" and "-". */
const APP_ID = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;

/** The app id of an `app://<appId>` target: its host, without any path, query or fragment. */
export function parseAppTarget(target: string): string {
  const appId = target.replace(APP_SCHEME, '').split(/[/?#]/, 1)[0] ?? '';
  if (!appId)
    throw new Error(
      `"${target}" names no app. Write app://<appId> with the Android package name or iOS bundle id, e.g. app://com.example.shop.`,
    );
  if (!APP_ID.test(appId))
    throw new Error(
      `"${appId}" is not an app id. Use the Android package name or iOS bundle id, e.g. app://com.example.shop.`,
    );
  return appId;
}

const isUrl = (value: string) => {
  try {
    return ['http:', 'https:', 'file:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/**
 * Decides what `scan` targets mean: one `app://<appId>` is a native app; one existing local
 * directory is a source repo; otherwise every target must be an http(s) (or file:) URL. Anything
 * else is a usage error.
 */
export async function classifyTargets(targets: readonly string[]): Promise<ScanTarget> {
  const app = targets.find((t) => APP_SCHEME.test(t));
  if (app !== undefined) {
    if (targets.length > 1)
      throw new Error(
        'Scan one app at a time (app://<appId>), and do not mix it with URLs or repo paths.',
      );
    return { kind: 'app', appId: parseAppTarget(app) };
  }
  const dirs: string[] = [];
  for (const t of targets) {
    const info = await stat(t).catch(() => undefined);
    if (info?.isDirectory()) dirs.push(t);
  }
  if (dirs.length) {
    if (targets.length > 1)
      throw new Error('Scan one repo directory at a time, and do not mix it with URLs.');
    return { kind: 'repo', path: resolve(dirs[0] as string) };
  }
  const bad = targets.filter((t) => !isUrl(t));
  if (bad.length)
    throw new Error(
      `"${bad[0]}" is neither an existing directory nor an http(s) URL. Pass a URL such as https://localhost:3000/ or the path to a source repo.`,
    );
  return { kind: 'site', urls: [...targets] };
}

type NativeConfigInput = NonNullable<ClearA11yConfigInput['native']>;

/** A local path made absolute (Appium and the runner may run elsewhere); URLs are kept as given. */
const localPath = (value: string): string =>
  /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : resolve(value);

/** The `native` section from app-scan flags (only the flags that were given). */
function nativeFromFlags(
  flags: Partial<ScanFlags>,
  file: NativeConfigInput | undefined,
  appId: string | undefined,
): NativeConfigInput {
  return {
    ...(appId ? { appId } : {}),
    ...(flags.app ? { app: localPath(flags.app) } : {}),
    ...(flags.platform ? { platform: parsePlatform(flags.platform) } : {}),
    ...(flags.screen?.length ? { screens: [...flags.screen] } : {}),
    ...(flags.appiumUrl ? { appiumUrl: flags.appiumUrl } : {}),
    ...(flags.device ? { device: flags.device } : {}),
    ...(flags.keyboard ? { keyboard: true } : {}),
    ...(flags.explore ? { explore: { ...file?.explore, enabled: true } } : {}),
    ...(flags.screenReader ? { screenReader: true } : {}),
    ...(flags.sourceRoot ? { sourceRoot: resolve(flags.sourceRoot) } : {}),
  };
}

/** `ai` keys that name one vendor's key, binary, endpoint or model. */
const VENDOR_AI_KEYS = ['apiKeyEnv', 'cliCommand', 'baseUrl', 'model'] as const;

/**
 * The config file's `ai` section as `--ai <tool>` may use it. The key variable, command, endpoint
 * and model belong to the provider the file was written for: they are kept only when the file
 * already picks `provider: "cli"` with this very tool. Otherwise `--ai claude` on an OpenAI config
 * would hand the OpenAI key to Claude Code as ANTHROPIC_API_KEY.
 */
export function scopeAiSection<T extends object>(
  fileAi: T | undefined,
  tool: string | undefined,
): T | undefined {
  if (!fileAi || !tool) return fileAi;
  const section = fileAi as Record<string, unknown>;
  if (section['provider'] === 'cli' && section['cli'] === tool) return fileAi;
  const rest: Record<string, unknown> = { ...section };
  for (const key of VENDOR_AI_KEYS) delete rest[key];
  return rest as T;
}

/**
 * Merges a config file (if any) with command-line flags. Flags win. `appId` comes from an
 * `app://<appId>` target and goes to `native.appId`. With `--ai`, the file's vendor-specific `ai`
 * settings carry over only when they were written for that same tool (see `scopeAiSection`).
 */
export async function buildConfig(
  flags: Pick<ScanFlags, 'config' | 'out' | 'format' | 'screenshots' | 'failOn'> &
    Partial<ScanFlags>,
  appId?: string,
): Promise<ClearA11yConfigInput> {
  const file: ClearA11yConfigInput = flags.config ? await readConfigFile(flags.config) : {};
  // Repo-scan flags go to the `repo` section (validated by @clear-a11y/repo).
  const repo: Record<string, unknown> = {
    ...(flags.trustRepoPlugins ? { trustRepoPlugins: true } : {}),
    ...(flags.storybookUrl ? { storybookUrl: flags.storybookUrl } : {}),
    ...(flags.storybookStatic ? { storybookStatic: flags.storybookStatic } : {}),
    ...(flags.boot ? { boot: true } : {}),
    ...(flags.maxStories ? { maxStories: flags.maxStories } : {}),
  };
  const native = nativeFromFlags(flags, file.native, appId);
  const aiPatch: Record<string, unknown> = {
    ...(flags.ai ? { provider: 'cli', cli: flags.ai } : {}),
    ...(flags.aiModel ? { model: flags.aiModel } : {}),
    ...(flags.recommend ? { recommend: true } : {}),
  };
  return {
    ...file,
    // CLI calls take seconds each; the AI engine budget is 80% of this.
    ...(flags.ai && file.timeoutMs === undefined ? { timeoutMs: 180_000 } : {}),
    ...(flags.viewport?.length ? { viewports: flags.viewport.map(parseViewport) } : {}),
    ...(flags.colorScheme?.length ? { colorSchemes: flags.colorScheme } : {}),
    crawl: {
      ...file.crawl,
      ...(flags.crawl ? { enabled: true } : {}),
      ...(flags.maxPages ? { maxPages: flags.maxPages } : {}),
    },
    output: {
      ...file.output,
      dir: flags.out,
      formats: flags.format as Array<'json' | 'sarif' | 'html'>,
      ...(flags.screenshots === false ? { screenshots: false } : {}),
    },
    ...(flags.failOn ? { failOn: flags.failOn } : {}),
    ...(Object.keys(repo).length ? { repo: { ...file.repo, ...repo } } : {}),
    ...(Object.keys(native).length ? { native: { ...file.native, ...native } } : {}),
    ...(Object.keys(aiPatch).length
      ? { ai: { ...scopeAiSection(file.ai, flags.ai), ...aiPatch } }
      : {}),
    ...(flags.flow?.length
      ? { flows: { ...file.flows, files: [...(file.flows?.files ?? []), ...flags.flow] } }
      : {}),
  };
}

/** A note when `--recommend` can't do anything: AI is off (provider `none`, the default). */
export function recommendNote(
  flags: Pick<ScanFlags, 'recommend'>,
  provider: string,
): string | undefined {
  return flags.recommend && provider === 'none'
    ? '--recommend has no effect: no AI provider is configured (ai.provider is "none"). See the providers guide.'
    : undefined;
}
