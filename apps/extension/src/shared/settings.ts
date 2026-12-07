import { DEFAULT_PORT } from '@clear-a11y/bridge/protocol';

/** The subset of `chrome.storage.StorageArea` we use, so tests can pass an in-memory fake. */
export interface StorageLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface Settings {
  token?: string;
  port: number;
  interactiveOrigins: string[];
}

const TOKEN = 'token';
const PORT = 'port';
const ORIGINS = 'interactiveOrigins';

function defaultStorage(): StorageLike {
  return chrome.storage.local as unknown as StorageLike;
}

function validPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
}

/** Normalizes a URL or origin to `new URL(x).origin`. Throws on input that is not a URL or has an opaque origin. */
export function normalizeOrigin(origin: string): string {
  const normalized = new URL(origin).origin;
  if (normalized === 'null') throw new TypeError(`Not a web origin: ${origin}`);
  return normalized;
}

export async function loadSettings(storage: StorageLike = defaultStorage()): Promise<Settings> {
  const stored = await storage.get([TOKEN, PORT, ORIGINS]);
  const token = typeof stored[TOKEN] === 'string' && stored[TOKEN] ? stored[TOKEN] : undefined;
  const origins = Array.isArray(stored[ORIGINS])
    ? stored[ORIGINS].filter((o): o is string => typeof o === 'string')
    : [];
  return {
    ...(token ? { token } : {}),
    port: validPort(stored[PORT]) ? stored[PORT] : DEFAULT_PORT,
    interactiveOrigins: origins,
  };
}

export async function saveToken(
  token: string,
  storage: StorageLike = defaultStorage(),
): Promise<void> {
  await storage.set({ [TOKEN]: token });
}

export async function clearToken(storage: StorageLike = defaultStorage()): Promise<void> {
  await storage.remove(TOKEN);
}

export async function savePort(
  port: number,
  storage: StorageLike = defaultStorage(),
): Promise<void> {
  if (!validPort(port))
    throw new RangeError(`Port must be an integer from 1 to 65535, got ${String(port)}`);
  await storage.set({ [PORT]: port });
}

export async function setInteractiveOrigin(
  origin: string,
  allowed: boolean,
  storage: StorageLike = defaultStorage(),
): Promise<void> {
  const normalized = normalizeOrigin(origin);
  const current = (await loadSettings(storage)).interactiveOrigins;
  const without = current.filter((o) => o !== normalized);
  await storage.set({ [ORIGINS]: allowed ? [...without, normalized] : without });
}

export async function isInteractiveAllowed(
  origin: string,
  storage: StorageLike = defaultStorage(),
): Promise<boolean> {
  let normalized: string;
  try {
    normalized = normalizeOrigin(origin);
  } catch {
    return false;
  }
  return (await loadSettings(storage)).interactiveOrigins.includes(normalized);
}
