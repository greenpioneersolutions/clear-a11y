import { createHash, timingSafeEqual } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { atlasAccess } from '@clear-a11y/atlas';
import { AtlasService } from '../atlas/atlas.service.js';
import type { ServerConfig } from '../config.js';
import { SERVER_CONFIG } from '../tokens.js';
import { FixedWindowLimiter } from './rate-limit.js';

const PUBLIC_KEY = 'clear-a11y:public';
/** Marks a route as reachable without the bearer token (only /health). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

const ATLAS_KEY = 'clear-a11y:atlas';
/**
 * Marks the handler that serves the Atlas route table. With `ATLAS_OPEN_READ` on, requests it
 * serves that match a `read` route pass without the token; nothing else changes.
 */
export const AtlasRoutes = () => SetMetadata(ATLAS_KEY, true);

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Constant-time comparison of a presented token with the configured one. */
export function tokenMatches(presented: string | undefined, expected: string): boolean {
  if (!presented) return false;
  return timingSafeEqual(digest(presented), digest(expected));
}

export function bearerToken(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const m = value ? /^Bearer\s+(\S+)\s*$/i.exec(value) : null;
  return m?.[1];
}

/**
 * When `CLEAR_A11Y_TOKEN` is set, every route but /health needs `Authorization: Bearer <token>`.
 * The one exception is opt-in: `ATLAS_OPEN_READ` lets the Atlas `read` routes through without it
 * (RFC 0003, "Access"). Atlas `admin` routes and every other route still need the token.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  /** Anonymous Atlas reads per client IP (`ATLAS_OPEN_READ_PER_MINUTE`). */
  private readonly openReadLimiter: FixedWindowLimiter;

  constructor(
    @Inject(SERVER_CONFIG) private readonly config: ServerConfig,
    @Inject(Reflector) private readonly reflector: Reflector,
    @Optional() @Inject(AtlasService) private readonly atlas?: AtlasService,
  ) {
    this.openReadLimiter = new FixedWindowLimiter(config.atlasOpenReadPerMinute);
  }

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.token;
    if (!expected) return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      method?: string;
      path?: string;
      ip?: string;
    }>();
    if (tokenMatches(bearerToken(req.headers['authorization']), expected)) return true;
    if (this.isOpenAtlasRead(context, req)) {
      const wait = this.openReadLimiter.take(req.ip ?? 'unknown');
      if (!wait) return true;
      context
        .switchToHttp()
        .getResponse<{ setHeader(n: string, v: string): void }>()
        .setHeader('Retry-After', String(wait));
      throw new HttpException(
        'Too many Atlas requests without the token; try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const res = context.switchToHttp().getResponse<{ setHeader(n: string, v: string): void }>();
    res.setHeader('WWW-Authenticate', 'Bearer realm="clear-a11y"');
    throw new UnauthorizedException('Missing or invalid bearer token.');
  }

  /** `ATLAS_OPEN_READ` is on, the handler serves Atlas, and the request matches a `read` route. */
  private isOpenAtlasRead(
    context: ExecutionContext,
    req: { method?: string; path?: string },
  ): boolean {
    if (!this.config.atlasOpenRead || !this.atlas) return false;
    if (!this.reflector.get<boolean>(ATLAS_KEY, context.getHandler())) return false;
    if (typeof req.method !== 'string' || typeof req.path !== 'string') return false;
    return atlasAccess(this.atlas.routes, req.method, req.path) === 'read';
  }
}
