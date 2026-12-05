import { open, realpath } from 'node:fs/promises';
import { basename, extname, isAbsolute, resolve, sep } from 'node:path';
import type { AttachmentRef } from './ticket.js';

/** A screenshot ready to upload. */
export interface Attachment {
  fileName: string;
  contentType: string;
  data: Uint8Array;
}

/** Largest screenshot uploaded (bigger files are skipped with a note). */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const DATA_URI = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;

/**
 * Reads a finding's screenshot for upload. The report is untrusted input: a path must be relative,
 * stay inside the report folder after symlinks are resolved, and name an image file, so a crafted
 * report can never make Clear A11Y upload another file from this machine. Returns a reason string
 * instead of throwing when the screenshot can't be used.
 */
export async function loadAttachment(
  ref: AttachmentRef,
  reportDir: string | undefined,
): Promise<Attachment | string> {
  const inline = DATA_URI.exec(ref.source);
  if (inline) {
    const data = Buffer.from((inline[2] ?? '').replace(/\s+/g, ''), 'base64');
    if (data.byteLength > MAX_ATTACHMENT_BYTES)
      return 'the embedded screenshot is larger than 5 MB';
    const ext = inline[1] === 'image/jpeg' ? 'jpg' : (inline[1] ?? 'image/png').slice(6);
    return { fileName: `finding-${ref.findingId}.${ext}`, contentType: inline[1] as string, data };
  }
  if (ref.source.startsWith('data:'))
    return 'the embedded screenshot is not a PNG, JPEG, WebP or GIF';
  if (!reportDir) return 'the report folder is unknown';
  if (isAbsolute(ref.source) || ref.source.includes('\0'))
    return 'the screenshot path is not relative to the report folder';
  const type = TYPES[extname(ref.source).toLowerCase()];
  if (!type) return 'the screenshot is not a PNG, JPEG, WebP or GIF file';
  try {
    const root = await realpath(reportDir);
    const file = await realpath(resolve(root, ref.source));
    if (!file.startsWith(root + sep)) return 'the screenshot path leaves the report folder';
    // One handle for the checks and the read, so both see the same file.
    const handle = await open(file, 'r');
    try {
      const info = await handle.stat();
      if (!info.isFile()) return 'the screenshot is not a file';
      if (info.size > MAX_ATTACHMENT_BYTES) return 'the screenshot is larger than 5 MB';
      return { fileName: basename(file), contentType: type, data: await handle.readFile() };
    } finally {
      await handle.close();
    }
  } catch {
    return 'the screenshot file was not found next to the report';
  }
}
