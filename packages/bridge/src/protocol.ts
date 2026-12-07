import { ScanResultSchema } from '@clear-a11y/core';
import { z } from 'zod';

// Browser-safe: the extension imports this file. Only zod, core and ./constants.js may be imported.

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const method = z.string().min(1).max(128);
const int = z.number().int();

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    protocol: int,
    extensionVersion: z.string().max(64),
    token: z.string().max(256).optional(),
  }),
  z.object({ type: z.literal('pair'), code: z.string().max(16) }),
  z.object({
    type: z.literal('scan'),
    id,
    tabId: int,
    url: z.string().max(4096),
    title: z.string().max(1024).optional(),
    interactive: z.boolean(),
    /** The origin the user opted in to interactive checks for. The bridge compares it with the tab's origin at scan time. */
    interactiveOrigin: z.string().max(2048).optional(),
  }),
  z.object({
    type: z.literal('cdp-response'),
    reqId: int,
    result: z.unknown().optional(),
    error: z.string().optional(),
  }),
  z.object({
    type: z.literal('cdp-event'),
    tabId: int,
    sessionId: z.string().optional(),
    method,
    params: z.unknown().optional(),
  }),
  z.object({ type: z.literal('cdp-detached'), tabId: int, reason: z.string() }),
  z.object({ type: z.literal('pong') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ready'),
    protocol: int,
    bridgeVersion: z.string(),
    engines: z.array(z.string()),
    aiProvider: z.string(),
  }),
  z.object({ type: z.literal('pair-required') }),
  z.object({ type: z.literal('paired'), token: z.string() }),
  z.object({
    type: z.literal('pair-failed'),
    reason: z.enum(['wrong-code', 'expired', 'locked']),
    message: z.string(),
  }),
  z.object({ type: z.literal('protocol-mismatch'), expected: int, message: z.string() }),
  z.object({ type: z.literal('scan-progress'), id, message: z.string() }),
  z.object({
    type: z.literal('scan-result'),
    id,
    result: ScanResultSchema,
    html: z.string(),
    savedTo: z.string().optional(),
  }),
  z.object({ type: z.literal('scan-error'), id, message: z.string() }),
  z.object({ type: z.literal('cdp-attach'), reqId: int, tabId: int }),
  z.object({
    type: z.literal('cdp-command'),
    reqId: int,
    tabId: int,
    sessionId: z.string().optional(),
    method,
    params: z.unknown().optional(),
  }),
  z.object({ type: z.literal('cdp-detach'), reqId: int, tabId: int }),
  z.object({ type: z.literal('ping') }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** Parses a message from the extension. Returns undefined on bad JSON, an unknown type or a schema mismatch. */
export function parseClientMessage(raw: string): ClientMessage | undefined {
  const parsed = ClientMessageSchema.safeParse(parseJson(raw));
  return parsed.success ? parsed.data : undefined;
}

/** Parses a message from the bridge. Returns undefined on bad JSON, an unknown type or a schema mismatch. */
export function parseServerMessage(raw: string): ServerMessage | undefined {
  const parsed = ServerMessageSchema.safeParse(parseJson(raw));
  return parsed.success ? parsed.data : undefined;
}

export * from './constants.js';
