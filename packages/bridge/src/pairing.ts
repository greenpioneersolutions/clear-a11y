import { randomBytes, timingSafeEqual } from 'node:crypto';
import { keyId } from './auth.js';

/** 31 characters, no 0/O/1/I/L so a code read off a terminal is hard to mistype. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_TTL_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 5;
const CODE_LENGTH = 8;
/** Largest multiple of the alphabet size that fits in a byte; bytes at or above it are rejected. */
const ACCEPT_BELOW = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;

export interface PairingOptions {
  now?: () => number;
  random?: (bytes: number) => Uint8Array;
  /** Fixed first code. For tests only. */
  code?: string;
}

export type PairResult =
  { ok: true; token: string } | { ok: false; reason: 'wrong-code' | 'expired' | 'locked' };

export class Pairing {
  private readonly now: () => number;
  private readonly random: (bytes: number) => Uint8Array;
  private readonly listeners: Array<(display: string) => void> = [];
  private readonly tokens = new Set<string>();
  private code: string;
  private issuedAt: number;
  private attempts = 0;

  constructor(options: PairingOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? ((bytes) => randomBytes(bytes));
    this.code = options.code ?? this.generateCode();
    this.issuedAt = this.now();
  }

  get displayCode(): string {
    return format(this.code);
  }

  onNewCode(listener: (display: string) => void): void {
    this.listeners.push(listener);
  }

  /** Milliseconds until the current code expires; 0 once it has. */
  msUntilExpiry(): number {
    return Math.max(0, this.issuedAt + CODE_TTL_MS - this.now());
  }

  /**
   * Issues a new code (and tells the listeners) when the current one has expired. The bridge calls it
   * when the code's time is up, so the terminal always shows a code that works.
   */
  refreshIfExpired(): boolean {
    if (!this.expired()) return false;
    this.regenerate();
    return true;
  }

  tryPair(input: string): PairResult {
    if (this.expired()) {
      this.regenerate();
      return { ok: false, reason: 'expired' };
    }
    const given = Buffer.from(normalize(input));
    const expected = Buffer.from(this.code);
    const matches = given.length === expected.length && timingSafeEqual(given, expected);
    if (matches) {
      this.regenerate();
      const token = Buffer.from(this.random(32)).toString('base64url');
      this.tokens.add(token);
      return { ok: true, token };
    }
    this.attempts += 1;
    if (this.attempts >= MAX_ATTEMPTS) {
      this.regenerate();
      return { ok: false, reason: 'locked' };
    }
    return { ok: false, reason: 'wrong-code' };
  }

  isValidToken(token: string | undefined): boolean {
    return token !== undefined && this.tokens.has(token);
  }

  /** The issued token with this key id (auth.ts `keyId`), if any. The extension never sends the token itself. */
  async findToken(id: string): Promise<string | undefined> {
    for (const token of this.tokens) {
      if ((await keyId(token)) === id) return token;
    }
    return undefined;
  }

  private expired(): boolean {
    return this.now() - this.issuedAt > CODE_TTL_MS;
  }

  private regenerate(): void {
    this.code = this.generateCode();
    this.issuedAt = this.now();
    this.attempts = 0;
    for (const listener of this.listeners) listener(this.displayCode);
  }

  /** Rejection sampling: no modulo bias across the 31-character alphabet. */
  private generateCode(): string {
    let out = '';
    while (out.length < CODE_LENGTH) {
      for (const byte of this.random(CODE_LENGTH * 2)) {
        if (byte < ACCEPT_BELOW) out += CODE_ALPHABET[byte % CODE_ALPHABET.length];
        if (out.length === CODE_LENGTH) break;
      }
    }
    return out;
  }
}

function normalize(input: string): string {
  return input.trim().replace(/-/g, '').toUpperCase();
}

function format(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
