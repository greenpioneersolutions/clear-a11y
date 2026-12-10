import { join } from 'node:path';
import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { consoleLogger } from '@clear-a11y/browser';
import { createContext, InputError, type ServerContext } from '@clear-a11y/mcp-tools';
import type { ServerConfig } from '../config.js';
import { checkTarget, type Lookup } from '@clear-a11y/browser';
import { DNS_LOOKUP, MCP_LAUNCH, SERVER_CONFIG, type BrowserLauncher } from '../tokens.js';

/**
 * The state the remote MCP endpoint shares across requests: one scan store, one headless browser
 * and the concurrency limit. Every URL a tool opens is checked by the same SSRF guard as
 * POST /scans (ALLOWED_TARGETS, private addresses refused) before the browser starts.
 */
@Injectable()
export class McpService implements OnApplicationShutdown {
  private readonly log = new Logger('Mcp');
  readonly context: ServerContext;

  constructor(
    @Inject(SERVER_CONFIG) config: ServerConfig,
    @Inject(DNS_LOOKUP) lookup: Lookup,
    @Inject(MCP_LAUNCH) launch: BrowserLauncher | undefined,
  ) {
    // No `config`: the remote endpoint never sends run analytics events (ADR 0031, decision 6).
    this.context = createContext({
      outDir: join(config.dataDir, 'mcp'),
      log: consoleLogger('warn'),
      ...(launch ? { launch } : {}),
      remote: {
        egress: {
          allowlist: config.allowedTargets,
          lookup,
          onBlock: (b) => this.log.warn(`Blocked browser request to ${b.target}: ${b.reason}`),
        },
        maxPages: config.maxPages,
        maxConcurrent: config.mcpMaxConcurrent,
        async checkTarget(url) {
          const check = await checkTarget(url, { allowlist: config.allowedTargets, lookup });
          if (!check.ok) throw new InputError(`Target not allowed: ${check.reason}`);
        },
      },
    });
    this.log.log(
      `Remote MCP endpoint on /mcp (${config.mcpMaxConcurrent} scan(s) at once, bearer token required).`,
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await this.context.close();
  }
}
