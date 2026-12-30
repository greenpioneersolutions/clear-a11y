import { AiOptionsSchema } from '@clear-a11y/ai';
import { TierSchema } from '@clear-a11y/core';
import {
  AnyScanJobPayloadSchema,
  HttpUrlSchema,
  JOB_STATUSES,
  type ScanJobPayload,
} from '@clear-a11y/queue';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';

/** AI providers a request may pick on its own (nothing leaves the machine). */
const LOCAL_PROVIDERS = new Set(['none', 'mock']);
/** Remote providers a request may pick when it names an allowed key variable. */
const KEY_PROVIDERS = new Set(['anthropic', 'openai']);
/**
 * `ai` keys that point the server at URLs or files it would otherwise never touch, or that would
 * make it run a program (`cli`, `cliCommand`: the `cli` provider runs a local AI command-line tool,
 * which a request must never choose).
 */
const AI_KEYS_REFUSED = ['baseUrl', 'recordingsDir', 'cli', 'cliCommand'];
const AiSectionSchema = AiOptionsSchema.strict();
/** `config.native` keys an app scan request sets at its top level instead (`appId`, ...). */
const NATIVE_TOP_LEVEL_KEYS = ['appId', 'platform', 'screens'] as const;

type Policy = Pick<ServerConfig, 'maxTargets' | 'maxPages' | 'maxTimeoutMs' | 'aiKeyEnvs'> &
  Partial<Pick<ServerConfig, 'maxFlowReplaysPerScan'>>;

/** Replays per flow `scan` step a request may ask for when the operator set no cap (core's default). */
const DEFAULT_FLOW_REPLAYS = 3;

/**
 * The POST /scans body: the queue's `ScanJobPayload` (http(s) targets, or `kind: "app"` with an
 * app id and deep links; a config validated by core's ConfigSchema) plus this server's policy.
 * Settings that would make the server read its own files, write outside its data directory,
 * crawl other origins, talk to another Appium server or use secrets beyond the operator's
 * allowlist are refused. Target addresses are checked separately (SSRF guard). Whether app scans
 * are allowed at all is checked by the scans service (403).
 */
export function createScanRequestSchema(policy: Policy) {
  return AnyScanJobPayloadSchema.superRefine((body, ctx) => {
    const config = (body.config ?? {}) as Record<string, unknown> & {
      targets?: string[];
      auth?: { storageState?: string };
      flows?: { files?: unknown; secretsFile?: unknown; maxReplaysPerScan?: number };
      output?: { dir?: string };
      crawl?: { maxPages?: number; sameOrigin?: boolean };
      timeoutMs?: number;
      viewports?: unknown[];
      ai?: Record<string, unknown>;
      analytics?: { endpoint?: string };
      native?: Record<string, unknown> & {
        timeoutMs?: number;
        explore?: { maxScreens?: number };
      };
    };
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });

    if (body.kind === 'app') {
      if ((body.screens?.length ?? 0) > policy.maxTargets) {
        issue(['screens'], `at most ${policy.maxTargets} screens per scan on this server`);
      }
      if (body.app !== undefined) {
        issue(
          ['app'],
          'is not accepted over the API (it names a file on the server); install the app on the device first',
        );
      }
      if (config.targets !== undefined) {
        issue(['config', 'targets'], 'is not used by app scans');
      }
      const native: NonNullable<typeof config.native> = config.native ?? {};
      for (const key of NATIVE_TOP_LEVEL_KEYS) {
        if (native[key] !== undefined) {
          issue(['config', 'native', key], `goes at the top level of an app scan request (${key})`);
        }
      }
      if (native['app'] !== undefined) {
        issue(
          ['config', 'native', 'app'],
          'is not accepted over the API (it names a file on the server)',
        );
      }
      if (native['sourceRoot'] !== undefined) {
        issue(
          ['config', 'native', 'sourceRoot'],
          'is not accepted over the API (it names a folder on the server)',
        );
      }
      if (native['appiumUrl'] !== undefined) {
        issue(
          ['config', 'native', 'appiumUrl'],
          'is decided by the server (CLEAR_A11Y_APPIUM_URL)',
        );
      }
      if ((native.timeoutMs ?? 0) > policy.maxTimeoutMs) {
        issue(['config', 'native', 'timeoutMs'], `at most ${policy.maxTimeoutMs} on this server`);
      }
      if ((native.explore?.maxScreens ?? 0) > policy.maxPages) {
        issue(
          ['config', 'native', 'explore', 'maxScreens'],
          `at most ${policy.maxPages} on this server`,
        );
      }
    } else {
      const total = body.targets.length + (config.targets?.length ?? 0);
      if (total > policy.maxTargets) {
        issue(['targets'], `at most ${policy.maxTargets} targets per scan on this server`);
      }
      config.targets?.forEach((t, i) => {
        if (!HttpUrlSchema.safeParse(t).success) {
          issue(['config', 'targets', i], 'must be an absolute http:// or https:// URL');
        }
      });
    }
    if (config.auth?.storageState !== undefined) {
      issue(
        ['config', 'auth', 'storageState'],
        'is not accepted over the API (it names a file on the server)',
      );
    }
    // Flows come inline over the API, never as server paths, and there is no secrets file on
    // the server (ADR 0036, section 7).
    if (config.flows?.files !== undefined) {
      issue(
        ['config', 'flows', 'files'],
        'is not accepted over the API (it names files on the server)',
      );
    }
    if (config.flows?.secretsFile !== undefined) {
      issue(
        ['config', 'flows', 'secretsFile'],
        'is not accepted over the API (there is no secrets file on the server)',
      );
    }
    // Each replay repeats a flow's journey (a sign-in included) on this server's browser: a
    // request may not ask for more than the operator allows (ADR 0035, Amendment 2).
    const maxReplays = policy.maxFlowReplaysPerScan ?? DEFAULT_FLOW_REPLAYS;
    if ((config.flows?.maxReplaysPerScan ?? 0) > maxReplays) {
      issue(
        ['config', 'flows', 'maxReplaysPerScan'],
        `at most ${maxReplays} on this server (CLEAR_A11Y_MAX_FLOW_REPLAYS)`,
      );
    }
    if (config.analytics?.endpoint) {
      // Run analytics are sent by the CLI only (ADR 0004); a scan request must not make the
      // server POST to a URL it chose.
      issue(['config', 'analytics', 'endpoint'], 'is not accepted over the API');
    }
    if (config.output?.dir !== undefined) {
      issue(['config', 'output', 'dir'], 'is decided by the server');
    }
    if (config.crawl?.sameOrigin === false) {
      issue(['config', 'crawl', 'sameOrigin'], 'must stay true on the server');
    }
    if ((config.crawl?.maxPages ?? 0) > policy.maxPages) {
      issue(['config', 'crawl', 'maxPages'], `at most ${policy.maxPages} on this server`);
    }
    if ((config.timeoutMs ?? 0) > policy.maxTimeoutMs) {
      issue(['config', 'timeoutMs'], `at most ${policy.maxTimeoutMs} on this server`);
    }
    if ((config.viewports?.length ?? 0) > 5) {
      issue(['config', 'viewports'], 'at most 5 viewports');
    }

    const ai = config.ai;
    if (ai === undefined) return;
    for (const key of AI_KEYS_REFUSED) {
      if (key in ai) issue(['config', 'ai', key], 'is not accepted over the API');
    }
    const parsed = AiSectionSchema.safeParse(ai);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        // Messages only; never the submitted values (a pasted key must not be echoed back).
        issue(
          ['config', 'ai', ...i.path.map((p) => (typeof p === 'symbol' ? String(p) : p))],
          i.message,
        );
      }
      return;
    }
    const provider = parsed.data.provider;
    if (LOCAL_PROVIDERS.has(provider)) return;
    if (!KEY_PROVIDERS.has(provider)) {
      issue(
        ['config', 'ai', 'provider'],
        `"${provider}" cannot be chosen over the API on this server`,
      );
      return;
    }
    if (!policy.aiKeyEnvs.length) {
      issue(
        ['config', 'ai', 'provider'],
        'AI providers are disabled on this server (CLEAR_A11Y_AI_KEY_ENVS is empty)',
      );
    } else if (!parsed.data.apiKeyEnv || !policy.aiKeyEnvs.includes(parsed.data.apiKeyEnv)) {
      issue(
        ['config', 'ai', 'apiKeyEnv'],
        `must name one of the variables this server allows: ${policy.aiKeyEnvs.join(', ')}`,
      );
    }
  });
}

export type ScanRequest = ScanJobPayload;

export const ListQuerySchema = z.object({
  status: z.enum(JOB_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const FindingsQuerySchema = z.object({
  tier: TierSchema.optional(),
  wcag: z
    .string()
    .regex(/^\d\.\d{1,2}\.\d{1,2}$/, 'must be a success criterion like 1.4.3')
    .optional(),
});

export const ReportQuerySchema = z.object({
  format: z.enum(['html', 'sarif', 'json']).default('html'),
});

/** Job ids are UUIDs; anything else is a 404 (and never reaches the file system). */
export const isJobId = (id: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
