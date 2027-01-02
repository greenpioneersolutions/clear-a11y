import { isIP } from 'node:net';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { parseAllowlist, type AllowRule } from '@clear-a11y/browser';

/** Removes trailing slashes in linear time (a `/\/+$/` regex backtracks on long runs of `/`). */
function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
}

export interface ServerConfig {
  host: string;
  port: number;
  /** Bearer token. Required when `host` is not a loopback address. */
  token?: string;
  dataDir: string;
  /** SQLite file (used when `redisUrl` is not set). */
  dbPath: string;
  redisUrl?: string;
  /** SQLite file for run analytics (`POST /runs`, `GET /runs/summary`). */
  analyticsDbPath: string;
  /** Run analytics older than this many days are pruned (start-up, then daily). 0 keeps all. */
  analyticsRetentionDays: number;
  /** Scans run at once by this process. 0 = API only (workers run elsewhere, BullMQ). */
  workers: number;
  /** Origins (with optional `*.` host wildcard) scans may target. Empty = any public address. */
  allowedTargets: AllowRule[];
  maxTargets: number;
  /** Cap on `config.crawl.maxPages`. */
  maxPages: number;
  /** Cap on `config.timeoutMs`. */
  maxTimeoutMs: number;
  /**
   * Cap on `config.flows.maxReplaysPerScan` (ADR 0035, Amendment 2): each replay repeats a
   * flow's journey, sign-in included, on the operator's browser. 3 by default; 0 to 50.
   */
  maxFlowReplaysPerScan: number;
  /** POST /scans per client IP per minute. 0 disables the limit. */
  rateLimitPerMinute: number;
  /** JSON body limit in bytes. */
  maxBodyBytes: number;
  /** Environment variable names that scan requests may reference as `ai.apiKeyEnv`. */
  aiKeyEnvs: string[];
  /** Express `trust proxy`, so the rate limit sees the client IP behind a reverse proxy. */
  trustProxy: boolean;
  /** Run the schedule loop in this process (needs `workers` > 0 to scan here). */
  scheduler: boolean;
  /** Schedules this server keeps at most. */
  maxSchedules: number;
  /** Shortest allowed gap between two runs of one schedule, in minutes. */
  minScheduleMinutes: number;
  /** Origins webhooks may call. Empty = any public address (never private, loopback or link-local). */
  allowedWebhooks: AllowRule[];
  /** Signs webhook bodies (HMAC-SHA256) when set. */
  webhookSecret?: string;
  /** Serve the remote MCP endpoint at /mcp. Needs a token; off the loopback, ALLOWED_TARGETS too. */
  mcp: boolean;
  /** Browser origins allowed to call /mcp (`Origin` header). Requests without one are allowed. */
  mcpAllowedOrigins: string[];
  /** Scans and keyboard walks /mcp runs at once. */
  mcpMaxConcurrent: number;
  /**
   * Accept native app scans (`kind: "app"`, ADR 0028). Off by default: an app scan drives the
   * emulator, simulator or device behind `appiumUrl` on this machine.
   */
  allowAppScans: boolean;
  /** The Appium server app scans use. Requests cannot choose another one. */
  appiumUrl: string;
  /** The Atlas database (RFC 0003): `<dataDir>/atlas.db`. */
  atlasDbPath: string;
  /**
   * `ATLAS_OPEN_READ`: Atlas read routes answer without the token (RFC 0003, "Access"). Admin
   * routes and every other route still need it. Off by default.
   */
  atlasOpenRead: boolean;
  /**
   * `ATLAS_OPEN_READ_PER_MINUTE`: Atlas reads without the token, per client IP per minute, while
   * `ATLAS_OPEN_READ` is on. `0` turns the limit off. Requests with the token are never limited.
   */
  atlasOpenReadPerMinute: number;
}

const LOOPBACK_NAMES = new Set(['localhost', 'ip6-localhost', 'ip6-loopback']);

/** 127.0.0.0/8, ::1 and localhost. */
export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (LOOPBACK_NAMES.has(h)) return true;
  if (isIP(h) === 4) return h.startsWith('127.');
  if (isIP(h) === 6) return h === '::1' || h === '0:0:0:0:0:0:0:1' || h === '::ffff:127.0.0.1';
  return false;
}

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const envName = /^[A-Za-z_][A-Za-z0-9_]*$/;

const EnvSchema = z.object({
  HOST: z.string().min(1).optional(),
  PORT: int(0, 65_535).default(3000),
  CLEAR_A11Y_TOKEN: z.string().optional(),
  CLEAR_A11Y_API_TOKEN: z.string().optional(),
  DATA_DIR: z.string().min(1).default('.clear-a11y/server'),
  CLEAR_A11Y_DB: z.string().min(1).optional(),
  CLEAR_A11Y_ANALYTICS_DB: z.string().min(1).optional(),
  REDIS_URL: z
    .string()
    .regex(/^rediss?:\/\//, 'REDIS_URL must start with redis:// or rediss://')
    .optional(),
  CLEAR_A11Y_WORKERS: int(0, 16).default(1),
  ALLOWED_TARGETS: z.string().default(''),
  CLEAR_A11Y_MAX_TARGETS: int(1, 100).default(20),
  CLEAR_A11Y_MAX_PAGES: int(1, 1000).default(50),
  CLEAR_A11Y_MAX_TIMEOUT_MS: int(1000, 600_000).default(120_000),
  CLEAR_A11Y_MAX_FLOW_REPLAYS: int(0, 50).default(3),
  RATE_LIMIT_PER_MINUTE: int(0, 100_000).default(30),
  CLEAR_A11Y_MAX_BODY_BYTES: int(1024, 10_000_000).default(100_000),
  CLEAR_A11Y_ANALYTICS_RETENTION_DAYS: int(0, 36_500).default(0),
  CLEAR_A11Y_AI_KEY_ENVS: z.string().default(''),
  TRUST_PROXY: z.enum(['true', 'false', '1', '0', '']).default(''),
  CLEAR_A11Y_SCHEDULER: z.enum(['true', 'false', '1', '0', 'on', 'off']).default('true'),
  CLEAR_A11Y_MAX_SCHEDULES: int(0, 10_000).default(50),
  CLEAR_A11Y_MIN_SCHEDULE_MINUTES: int(1, 10_080).default(15),
  ALLOWED_WEBHOOKS: z.string().default(''),
  CLEAR_A11Y_WEBHOOK_SECRET: z.string().optional(),
  CLEAR_A11Y_MCP: z.enum(['true', 'false', '1', '0', 'on', 'off']).default('off'),
  CLEAR_A11Y_MCP_ALLOWED_ORIGINS: z.string().default(''),
  CLEAR_A11Y_MCP_MAX_CONCURRENT: int(1, 16).default(1),
  CLEAR_A11Y_ALLOW_APP_SCANS: z.enum(['true', 'false', '1', '0', 'on', 'off']).default('off'),
  CLEAR_A11Y_APPIUM_URL: z
    .string()
    .max(2048)
    .refine((value) => {
      try {
        const url = new URL(value);
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
      } catch {
        return false;
      }
    }, 'CLEAR_A11Y_APPIUM_URL must be an http:// or https:// URL, e.g. http://127.0.0.1:4723')
    .default('http://127.0.0.1:4723'),
  ATLAS_OPEN_READ: z.enum(['true', 'false', '1', '0', 'on', 'off']).default('off'),
  ATLAS_OPEN_READ_PER_MINUTE: int(0, 100_000).default(120),
});

const list = (value: string) =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export class ConfigError extends Error {}

/**
 * Reads the server settings from environment variables (see README). Throws `ConfigError` with a
 * readable message; never includes the token in it.
 */
export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  // Treat empty strings as unset, the way `docker run -e NAME=` behaves.
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`Invalid server settings: ${issues}`);
  }
  const e = parsed.data;
  const host = e.HOST ?? '127.0.0.1';
  const token = e.CLEAR_A11Y_TOKEN ?? e.CLEAR_A11Y_API_TOKEN;
  if (token !== undefined && token.length < 16) {
    throw new ConfigError('CLEAR_A11Y_TOKEN must be at least 16 characters.');
  }
  if (!token && !isLoopbackHost(host)) {
    throw new ConfigError(
      `HOST=${host} exposes the API beyond this machine: set CLEAR_A11Y_TOKEN (at least 16 characters) so requests need "Authorization: Bearer <token>".`,
    );
  }
  const aiKeyEnvs = list(e.CLEAR_A11Y_AI_KEY_ENVS);
  const badEnv = aiKeyEnvs.find((n) => !envName.test(n));
  if (badEnv) throw new ConfigError(`CLEAR_A11Y_AI_KEY_ENVS: "${badEnv}" is not a variable name.`);
  let allowedTargets: AllowRule[];
  try {
    allowedTargets = parseAllowlist(e.ALLOWED_TARGETS);
  } catch (err) {
    throw new ConfigError(`ALLOWED_TARGETS: ${(err as Error).message}`);
  }
  let allowedWebhooks: AllowRule[];
  try {
    allowedWebhooks = parseAllowlist(e.ALLOWED_WEBHOOKS);
  } catch (err) {
    throw new ConfigError(`ALLOWED_WEBHOOKS: ${(err as Error).message}`);
  }
  if (e.CLEAR_A11Y_WEBHOOK_SECRET !== undefined && e.CLEAR_A11Y_WEBHOOK_SECRET.length < 16) {
    throw new ConfigError('CLEAR_A11Y_WEBHOOK_SECRET must be at least 16 characters.');
  }
  const mcp = ['true', '1', 'on'].includes(e.CLEAR_A11Y_MCP);
  if (mcp && !token) {
    throw new ConfigError(
      'CLEAR_A11Y_MCP=on needs CLEAR_A11Y_TOKEN: the /mcp endpoint always requires "Authorization: Bearer <token>".',
    );
  }
  if (mcp && !isLoopbackHost(host) && !allowedTargets.length) {
    throw new ConfigError(
      `CLEAR_A11Y_MCP=on with HOST=${host} needs ALLOWED_TARGETS: list the origins remote agents may scan.`,
    );
  }
  const mcpAllowedOrigins = list(e.CLEAR_A11Y_MCP_ALLOWED_ORIGINS).map((o) => {
    let url: URL;
    try {
      url = new URL(o);
    } catch {
      throw new ConfigError(`CLEAR_A11Y_MCP_ALLOWED_ORIGINS: "${o}" is not an origin.`);
    }
    if (url.origin === 'null' || url.origin !== trimTrailingSlashes(o))
      throw new ConfigError(
        `CLEAR_A11Y_MCP_ALLOWED_ORIGINS: "${o}" must be an origin such as https://app.example.com (no path).`,
      );
    return url.origin;
  });
  const dataDir = resolve(e.DATA_DIR);
  return {
    host,
    port: e.PORT,
    ...(token ? { token } : {}),
    dataDir,
    dbPath: e.CLEAR_A11Y_DB ? resolve(e.CLEAR_A11Y_DB) : join(dataDir, 'clear-a11y.db'),
    ...(e.REDIS_URL ? { redisUrl: e.REDIS_URL } : {}),
    analyticsDbPath: e.CLEAR_A11Y_ANALYTICS_DB
      ? resolve(e.CLEAR_A11Y_ANALYTICS_DB)
      : join(dataDir, 'analytics.db'),
    workers: e.CLEAR_A11Y_WORKERS,
    allowedTargets,
    maxTargets: e.CLEAR_A11Y_MAX_TARGETS,
    maxPages: e.CLEAR_A11Y_MAX_PAGES,
    maxTimeoutMs: e.CLEAR_A11Y_MAX_TIMEOUT_MS,
    maxFlowReplaysPerScan: e.CLEAR_A11Y_MAX_FLOW_REPLAYS,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    maxBodyBytes: e.CLEAR_A11Y_MAX_BODY_BYTES,
    analyticsRetentionDays: e.CLEAR_A11Y_ANALYTICS_RETENTION_DAYS,
    aiKeyEnvs,
    trustProxy: e.TRUST_PROXY === 'true' || e.TRUST_PROXY === '1',
    scheduler: ['true', '1', 'on'].includes(e.CLEAR_A11Y_SCHEDULER),
    maxSchedules: e.CLEAR_A11Y_MAX_SCHEDULES,
    minScheduleMinutes: e.CLEAR_A11Y_MIN_SCHEDULE_MINUTES,
    allowedWebhooks,
    ...(e.CLEAR_A11Y_WEBHOOK_SECRET ? { webhookSecret: e.CLEAR_A11Y_WEBHOOK_SECRET } : {}),
    mcp,
    mcpAllowedOrigins,
    mcpMaxConcurrent: e.CLEAR_A11Y_MCP_MAX_CONCURRENT,
    allowAppScans: ['true', '1', 'on'].includes(e.CLEAR_A11Y_ALLOW_APP_SCANS),
    appiumUrl: trimTrailingSlashes(e.CLEAR_A11Y_APPIUM_URL),
    atlasDbPath: join(dataDir, 'atlas.db'),
    atlasOpenRead: ['true', '1', 'on'].includes(e.ATLAS_OPEN_READ),
    atlasOpenReadPerMinute: e.ATLAS_OPEN_READ_PER_MINUTE,
  };
}
