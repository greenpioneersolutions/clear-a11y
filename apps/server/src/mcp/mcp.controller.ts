import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  Post,
  Req,
  Res,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { createServer } from '@clear-a11y/mcp-tools';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { ServerConfig } from '../config.js';
import { SERVER_CONFIG } from '../tokens.js';
import { McpService } from './mcp.service.js';

/**
 * Refuses browser requests from origins not in CLEAR_A11Y_MCP_ALLOWED_ORIGINS (DNS rebinding and
 * cross-site requests). Agents and CLIs send no Origin header and pass.
 */
@Injectable()
export class McpOriginGuard implements CanActivate {
  constructor(@Inject(SERVER_CONFIG) private readonly config: ServerConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<IncomingMessage>();
    const origin = req.headers['origin'];
    if (origin === undefined) return true;
    if (typeof origin === 'string' && this.config.mcpAllowedOrigins.includes(origin)) return true;
    throw new ForbiddenException(
      'Origin not allowed for /mcp. Add it to CLEAR_A11Y_MCP_ALLOWED_ORIGINS if a browser app should call this endpoint.',
    );
  }
}

const methodNotAllowed = {
  jsonrpc: '2.0',
  error: { code: -32000, message: 'Method not allowed: this endpoint is stateless; use POST.' },
  id: null,
};

/**
 * Streamable HTTP MCP endpoint (stateless: one MCP server per request, sharing the scan store and
 * browser in McpService). The bearer token is checked by the global AuthGuard. Progress
 * notifications stream back as server-sent events while a scan runs.
 */
@Controller('mcp')
@UseGuards(McpOriginGuard)
export class McpController {
  private readonly log = new Logger('Mcp');

  constructor(@Inject(McpService) private readonly mcp: McpService) {}

  @Post()
  async handle(
    @Req() req: IncomingMessage & { body?: unknown },
    @Res() res: ServerResponse,
  ): Promise<void> {
    const server = createServer({ context: this.mcp.context });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      this.log.error(`MCP request failed: ${(err as Error).message}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32603, message: 'Internal server error.' },
            id: null,
          }),
        );
      }
    }
  }

  @Get()
  @HttpCode(405)
  get(@Res({ passthrough: true }) res: { setHeader(n: string, v: string): void }) {
    res.setHeader('Allow', 'POST');
    return methodNotAllowed;
  }

  @Delete()
  @HttpCode(405)
  remove(@Res({ passthrough: true }) res: { setHeader(n: string, v: string): void }) {
    res.setHeader('Allow', 'POST');
    return methodNotAllowed;
  }
}
