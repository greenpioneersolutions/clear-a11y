/** The subset of `fetch` the trackers use. Tests pass a fake; nothing else touches the network. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** An error from a tracker. Its message never contains a credential. */
export class TrackerError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TrackerError';
  }
}

/** A credential environment variable is not set. */
export class MissingCredentialError extends Error {
  constructor(
    readonly variable: string,
    what: string,
  ) {
    super(
      `Set the ${variable} environment variable to ${what}. Credentials are read only from the environment, never from the config file.`,
    );
    this.name = 'MissingCredentialError';
  }
}

/** Reads a credential from the environment variable named in the config. */
/** Drops trailing slashes from a base URL (a loop, not a regex, so it stays linear). */
export function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end--;
  return url.slice(0, end);
}

export function readSecret(env: NodeJS.ProcessEnv, variable: string, what: string): string {
  const value = env[variable];
  if (!value) throw new MissingCredentialError(variable, what);
  return value;
}

/** Replaces every secret (and its Base64 forms used in Basic auth) in `text` with `***`. */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    if (!s || s.length < 4) continue;
    for (const form of [
      s,
      Buffer.from(s).toString('base64'),
      Buffer.from(`:${s}`).toString('base64'),
    ])
      out = out.split(form).join('***');
  }
  return out;
}

export interface HttpOptions {
  tracker: string;
  fetch: FetchLike;
  headers: Record<string, string>;
  /** Credentials to scrub from any error text. */
  secrets: readonly string[];
  /** Waits before a retry after 429/503 (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  json?: unknown;
  body?: RequestInit['body'];
  contentType?: string;
  headers?: Record<string, string>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * A tiny JSON client for one tracker: auth headers on every request, one retry after a 429 or 503
 * (honouring Retry-After up to 10 s), and errors that name the method, path and status with any
 * credential removed.
 */
export class HttpClient {
  constructor(private readonly options: HttpOptions) {}

  async request<T>(method: string, url: string, req: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { ...this.options.headers, ...req.headers };
    let body: RequestInit['body'] = req.body;
    if (req.json !== undefined) {
      body = JSON.stringify(req.json);
      headers['Content-Type'] = req.contentType ?? 'application/json';
    } else if (req.contentType) headers['Content-Type'] = req.contentType;
    const init: RequestInit = { method, headers, ...(body !== undefined ? { body } : {}) };
    let res: Response;
    try {
      res = await this.options.fetch(url, init);
      if (res.status === 429 || res.status === 503) {
        const after = Number(res.headers.get('retry-after'));
        await (this.options.sleep ?? defaultSleep)(
          Number.isFinite(after) && after > 0 ? Math.min(after, 10) * 1000 : 1000,
        );
        res = await this.options.fetch(url, init);
      }
    } catch (err) {
      throw new TrackerError(
        this.scrub(
          `${this.options.tracker}: ${method} ${pathOf(url)} failed: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
    const raw = await res.text();
    if (!res.ok) {
      throw new TrackerError(
        this.scrub(
          `${this.options.tracker}: ${method} ${pathOf(url)} returned ${res.status}${res.statusText ? ` ${res.statusText}` : ''}${hint(res.status)}${raw ? `: ${raw.slice(0, 300)}` : ''}`,
        ),
        res.status,
      );
    }
    if (!raw) return undefined as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return raw as T;
    }
  }

  private scrub(text: string): string {
    return redact(text, this.options.secrets);
  }
}

function hint(status: number): string {
  if (status === 401) return ' (check the token in the environment variable named in the config)';
  if (status === 403) return ' (the token lacks permission for this project)';
  if (status === 404) return ' (check the project or repository name and the token’s access)';
  return '';
}

/** Path and query of a URL without the origin, for error messages. */
function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}
