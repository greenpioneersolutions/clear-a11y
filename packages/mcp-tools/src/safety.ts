import { stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

/** Longest URL or path we accept. Anything longer is almost certainly not a real target. */
export const MAX_URL_LENGTH = 2048;
export const MAX_PATH_LENGTH = 1024;
/** Longest Android package name or iOS bundle id we accept (both platforms stay well below). */
export const MAX_APP_ID_LENGTH = 255;

/** Thrown for bad input; the message is shown to the calling agent as a tool error. */
export class InputError extends Error {
  override name = 'InputError';
}

/** Removes trailing slashes in linear time (a `/\/+$/` regex backtracks on long runs of `/`). */
function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
}

/**
 * Parses `CLEAR_A11Y_ALLOWED_ORIGINS`: a comma-separated list of origins such as
 * `http://localhost:3000,https://staging.example.com`. `*` matches any run of characters inside
 * the host or port (`http://localhost:*`, `https://*.example.com`). Empty or unset means any
 * http(s) origin is allowed (the default policy; see docs/mcp.md).
 */
export function parseAllowedOrigins(value: string | undefined): RegExp[] {
  return (value ?? '')
    .split(',')
    .map((s) => trimTrailingSlashes(s.trim()).toLowerCase())
    .filter(Boolean)
    .map((pattern) => {
      const body = pattern
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]*');
      return new RegExp(`^${body}$`);
    });
}

/**
 * Validates a scan target URL: absolute http(s) only, no embedded credentials, within the
 * optional origin allowlist. Returns the normalized URL.
 */
export function checkUrl(value: string, allowed: readonly RegExp[] = []): string {
  if (value.length > MAX_URL_LENGTH)
    throw new InputError(`URL is too long (max ${MAX_URL_LENGTH}).`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InputError(
      `"${value.slice(0, 200)}" is not an absolute URL. Pass a full http(s) URL such as http://localhost:3000/.`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new InputError(
      `Only http(s) URLs can be scanned; got "${url.protocol}". For a local source folder use scan_repo.`,
    );
  if (url.username || url.password)
    throw new InputError(
      'URLs with embedded credentials are not accepted (they would end up in reports). Use an authenticated session instead.',
    );
  if (allowed.length && !allowed.some((re) => re.test(url.origin.toLowerCase())))
    throw new InputError(
      `${url.origin} is not in CLEAR_A11Y_ALLOWED_ORIGINS. Ask the user to add it to the server's allowlist if it should be scanned.`,
    );
  return url.href;
}

/** Resolves a local repo path (relative to `cwd`) and checks that it is an existing directory. */
export async function checkRepoPath(value: string, cwd: string = process.cwd()): Promise<string> {
  if (value.length > MAX_PATH_LENGTH)
    throw new InputError(`Path is too long (max ${MAX_PATH_LENGTH}).`);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value))
    throw new InputError(
      'scan_repo takes a local directory path, not a URL. Clone the repo first, or use scan_url for a running site.',
    );
  const abs = isAbsolute(value) ? resolve(value) : resolve(cwd, value);
  const info = await stat(abs).catch(() => undefined);
  if (!info) throw new InputError(`Path does not exist: ${abs}`);
  if (!info.isDirectory()) throw new InputError(`Not a directory: ${abs}`);
  return abs;
}

/** Android package name or iOS bundle id: dot-separated segments, starting with a letter. */
const APP_ID = /^[A-Za-z][\w-]*(\.[\w-]+)+$/;

/**
 * Validates an app id (Android package name or iOS bundle id, e.g. `com.example.shop`). Returns
 * it unchanged.
 */
export function checkAppId(value: string): string {
  if (value.length > MAX_APP_ID_LENGTH)
    throw new InputError(`appId is too long (max ${MAX_APP_ID_LENGTH}).`);
  if (!APP_ID.test(value))
    throw new InputError(
      `"${value.slice(0, 200)}" is not an app id. Pass the Android package name or iOS bundle id, such as com.example.shop.`,
    );
  return value;
}

/**
 * Resolves an app build path (`.apk`, `.app` folder or `.ipa`) and checks that it exists (a file
 * or a directory). A relative path resolves against `cwd` and may not climb out of it with `..`;
 * an absolute path is accepted when it exists.
 */
export async function checkAppPath(value: string, cwd: string = process.cwd()): Promise<string> {
  if (value.length > MAX_PATH_LENGTH)
    throw new InputError(`Path is too long (max ${MAX_PATH_LENGTH}).`);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value))
    throw new InputError(
      'app takes a local build path (.apk, .app or .ipa), not a URL. Download the build first.',
    );
  let abs: string;
  if (isAbsolute(value)) {
    abs = resolve(value);
  } else {
    const base = resolve(cwd);
    abs = resolve(base, value);
    const rel = relative(base, abs);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))
      throw new InputError(
        `The relative path "${value.slice(0, 200)}" leaves the working directory. Pass an absolute path instead.`,
      );
  }
  const info = await stat(abs).catch(() => undefined);
  if (!info) throw new InputError(`App build does not exist: ${abs}`);
  if (!info.isFile() && !info.isDirectory())
    throw new InputError(`Not a file or directory: ${abs}`);
  return abs;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Validates an Appium server URL: http(s) on this machine only (localhost, 127.0.0.1 or [::1]),
 * no embedded credentials. Returns `origin` plus path without a trailing slash, e.g.
 * `http://127.0.0.1:4723` or `http://localhost:4723/wd/hub`.
 */
export function checkAppiumUrl(value: string): string {
  if (value.length > MAX_URL_LENGTH)
    throw new InputError(`URL is too long (max ${MAX_URL_LENGTH}).`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InputError(
      `"${value.slice(0, 200)}" is not an absolute URL. Pass the Appium server URL, such as http://127.0.0.1:4723.`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new InputError(`appiumUrl must be http(s); got "${url.protocol}".`);
  if (url.username || url.password) throw new InputError('appiumUrl may not contain credentials.');
  if (!LOCAL_HOSTS.has(url.hostname))
    throw new InputError(
      `appiumUrl must point at this machine (localhost, 127.0.0.1 or [::1]); got "${url.hostname.slice(0, 200)}". Remote Appium servers are not supported here.`,
    );
  return `${url.origin}${trimTrailingSlashes(url.pathname)}`;
}

/** Schemes a deep link may not use: they open files or run code instead of an app screen. */
const BLOCKED_LINK_SCHEMES = new Set(['file', 'content', 'javascript', 'data']);

/**
 * Validates a deep link for one app screen, e.g. `myapp://settings` or
 * `https://example.com/app/settings` (an Android App Link or iOS Universal Link). Returns it
 * unchanged.
 */
export function checkDeepLink(value: string): string {
  if (value.length > MAX_URL_LENGTH)
    throw new InputError(`Deep link is too long (max ${MAX_URL_LENGTH}).`);
  const hasControl = [...value].some((c) => {
    const code = c.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });
  if (hasControl || /\s/.test(value))
    throw new InputError('A deep link may not contain spaces or control characters.');
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/./i.exec(value)?.[1]?.toLowerCase();
  if (!scheme)
    throw new InputError(
      `"${value.slice(0, 200)}" is not a deep link. Pass a link such as myapp://settings.`,
    );
  if (BLOCKED_LINK_SCHEMES.has(scheme))
    throw new InputError(`Deep links may not use the ${scheme}: scheme.`);
  return value;
}
