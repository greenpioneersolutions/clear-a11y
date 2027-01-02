import {
  All,
  Controller,
  HttpException,
  Inject,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { dispatchAtlas, matchAtlasRoute } from '@clear-a11y/atlas';
import { AtlasRoutes } from '../security/auth.guard.js';
import { AtlasService } from './atlas.service.js';

interface AtlasHttpRequest {
  method: string;
  /** The path without the query string, percent-encoding intact. */
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}

interface AtlasHttpResponse {
  status(code: number): unknown;
  setHeader(name: string, value: string): unknown;
}

/**
 * Mounts the Atlas route table (`@clear-a11y/atlas`, RFC 0003) under `/atlas`. The handlers hold
 * every check; this controller only moves HTTP in and out. The global AuthGuard applies the access
 * each route declares (`ATLAS_OPEN_READ` lets `read` routes through without the token).
 */
@Controller('atlas')
export class AtlasController {
  constructor(@Inject(AtlasService) private readonly atlas: AtlasService) {}

  @All('*path')
  @AtlasRoutes()
  async handle(
    @Req() req: AtlasHttpRequest,
    @Res({ passthrough: true }) res: AtlasHttpResponse,
  ): Promise<unknown> {
    const match = matchAtlasRoute(this.atlas.routes, req.method, req.path);
    if (match.kind === 'route' && (req.method === 'POST' || req.method === 'PATCH')) {
      const type = req.headers['content-type'];
      if (typeof type !== 'string' || !/^application\/json\b/i.test(type)) {
        throw new UnsupportedMediaTypeException('Send the request body as application/json.');
      }
    }
    const out = await dispatchAtlas(this.atlas.routes, req.method, req.path, {
      query: req.query ?? {},
      body: req.body,
      now: new Date(),
      // Writes reach here only with the token, or on loopback (RFC 0003 `resolveActor`).
      actor: 'admin',
    });
    for (const [name, value] of Object.entries(out.headers ?? {})) res.setHeader(name, value);
    if (out.status >= 400) throw new HttpException(out.body as Record<string, unknown>, out.status);
    res.status(out.status);
    if (out.contentType) res.setHeader('Content-Type', out.contentType);
    return out.body;
  }
}
