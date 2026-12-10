import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RectSchema } from '@clear-a11y/core';
import { z } from 'zod';
import {
  NATIVE_ROLES,
  type KeyboardStop,
  type NativeNode,
  type NativeSnapshot,
  type Platform,
  type PlatformAuditIssue,
  type ScreenCapture,
} from '../types.js';

/**
 * Recorded captures (ADR 0028): `<dir>/capture.json` plus the JSON trees and PNG files it names.
 * Only plain file names are accepted, so a recording can never make us read outside its folder.
 */

const PLATFORMS: readonly Platform[] = ['android', 'ios'];

const jsonName = z.string().regex(/^[a-z0-9-]+\.json$/, 'must be a plain .json file name');
const pngName = z.string().regex(/^[a-z0-9-]+\.png$/, 'must be a plain .png file name');

const NodeSchema: z.ZodType<NativeNode> = z.lazy(() =>
  z.object({
    path: z.string(),
    type: z.string(),
    role: z.enum(NATIVE_ROLES),
    label: z.string(),
    text: z.string(),
    value: z.string().optional(),
    hint: z.string().optional(),
    id: z.string().optional(),
    bounds: RectSchema,
    accessible: z.boolean(),
    actionable: z.boolean(),
    focusable: z.boolean(),
    focused: z.boolean(),
    enabled: z.boolean(),
    visible: z.boolean(),
    selected: z.boolean().optional(),
    checked: z.boolean().optional(),
    attributes: z.record(z.string(), z.string()),
    children: z.array(NodeSchema),
  }),
);

const SnapshotEntrySchema = z.object({
  kind: z.enum(['default', 'font', 'landscape']),
  tree: jsonName,
  screenshot: pngName.optional(),
  scale: z.number().positive(),
  screen: z.object({ width: z.number().positive(), height: z.number().positive() }),
  orientation: z.enum(['portrait', 'landscape']),
  fontScale: z.number().positive(),
});

const StopEntrySchema = z.object({
  index: z.number().int(),
  node: NodeSchema.optional(),
  focusedCrop: pngName.optional(),
  unfocusedCrop: pngName.optional(),
});

const AuditIssueSchema = z.object({
  type: z.string(),
  description: z.string(),
  label: z.string().optional(),
  id: z.string().optional(),
  bounds: RectSchema.optional(),
});

const CaptureFileSchema = z.object({
  version: z.literal(1),
  platform: z.enum(['android', 'ios']),
  appId: z.string(),
  screen: z.string(),
  url: z.string(),
  device: z.string(),
  snapshots: z.array(SnapshotEntrySchema),
  keyboard: z
    .object({
      cycled: z.boolean(),
      // Optional: files saved before the walk cap was recorded (#74) still parse, as uncut walks.
      truncated: z.literal(true).optional(),
      stops: z.array(StopEntrySchema),
    })
    .optional(),
  platformAudit: z.array(AuditIssueSchema).optional(),
  spoken: z.array(z.string()).optional(),
});
type CaptureFile = z.infer<typeof CaptureFileSchema>;
type SnapshotEntry = z.infer<typeof SnapshotEntrySchema>;

/** A node without its children, as stored inside a keyboard stop. */
const withoutChildren = (node: NativeNode): NativeNode => ({ ...node, children: [] });

/** Returns `base`, or `base-2`, `base-3`... when `base` is already taken. */
function uniqueName(base: string, used: Set<string>): string {
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
  used.add(name);
  return name;
}

/** Writes a capture as `<dir>/capture.json` plus its tree JSON and PNG files. */
export async function saveCapture(dir: string, capture: ScreenCapture): Promise<void> {
  await mkdir(dir, { recursive: true });
  const files = new Map<string, string | Uint8Array>();
  const used = new Set<string>();

  const entry = (
    kind: SnapshotEntry['kind'],
    base: string,
    snap: NativeSnapshot,
  ): SnapshotEntry => {
    const name = uniqueName(base, used);
    files.set(`${name}.json`, JSON.stringify(snap.root));
    let screenshot: string | undefined;
    if (snap.screenshot) {
      screenshot = `${name}.png`;
      files.set(screenshot, snap.screenshot);
    }
    return {
      kind,
      tree: `${name}.json`,
      screenshot,
      scale: snap.scale,
      screen: snap.screen,
      orientation: snap.orientation,
      fontScale: snap.fontScale,
    };
  };

  const snapshots: SnapshotEntry[] = [entry('default', 'default', capture.default)];
  for (const snap of capture.fontScaled) {
    snapshots.push(entry('font', `font-${Math.round(snap.fontScale * 100)}`, snap));
  }
  if (capture.landscape) snapshots.push(entry('landscape', 'landscape', capture.landscape));

  let keyboard: CaptureFile['keyboard'];
  if (capture.keyboard) {
    const stops = capture.keyboard.stops.map((stop: KeyboardStop) => {
      const focusedCrop = stop.focusedCrop
        ? `${uniqueName(`kb-${stop.index}-focused`, used)}.png`
        : undefined;
      const unfocusedCrop = stop.unfocusedCrop
        ? `${uniqueName(`kb-${stop.index}-unfocused`, used)}.png`
        : undefined;
      if (focusedCrop && stop.focusedCrop) files.set(focusedCrop, stop.focusedCrop);
      if (unfocusedCrop && stop.unfocusedCrop) files.set(unfocusedCrop, stop.unfocusedCrop);
      return {
        index: stop.index,
        node: stop.node ? withoutChildren(stop.node) : undefined,
        focusedCrop,
        unfocusedCrop,
      };
    });
    keyboard = {
      cycled: capture.keyboard.cycled,
      ...(capture.keyboard.truncated ? { truncated: true as const } : {}),
      stops,
    };
  }

  const file: CaptureFile = {
    version: 1,
    platform: capture.platform,
    appId: capture.appId,
    screen: capture.screen,
    url: capture.url,
    device: capture.device,
    snapshots,
    keyboard,
    platformAudit: capture.platformAudit,
    spoken: capture.spoken,
  };

  for (const [name, data] of files) await writeFile(join(dir, name), data);
  await writeFile(join(dir, 'capture.json'), `${JSON.stringify(file, null, 2)}\n`);
}

/** Reads one named file inside `dir`. The name was already checked against the plain-name pattern. */
async function readInside(dir: string, name: string): Promise<Buffer> {
  try {
    return await readFile(join(dir, name));
  } catch (err) {
    throw new Error(`Recorded capture in ${dir} is missing ${name}: ${(err as Error).message}`);
  }
}

async function loadSnapshot(
  dir: string,
  platform: Platform,
  entry: SnapshotEntry,
): Promise<NativeSnapshot> {
  const treeText = (await readInside(dir, entry.tree)).toString('utf8');
  let treeJson: unknown;
  try {
    treeJson = JSON.parse(treeText);
  } catch (err) {
    throw new Error(
      `Recorded capture tree ${entry.tree} in ${dir} is not valid JSON: ${(err as Error).message}`,
    );
  }
  const parsed = NodeSchema.safeParse(treeJson);
  if (!parsed.success) {
    throw new Error(
      `Recorded capture tree ${entry.tree} in ${dir} is invalid: ${parsed.error.message}`,
    );
  }
  const snapshot: NativeSnapshot = {
    platform,
    root: parsed.data,
    screen: entry.screen,
    scale: entry.scale,
    orientation: entry.orientation,
    fontScale: entry.fontScale,
  };
  if (entry.screenshot)
    snapshot.screenshot = new Uint8Array(await readInside(dir, entry.screenshot));
  return snapshot;
}

/** Reads a capture written by `saveCapture`, validating `capture.json` and rebuilding the trees. */
export async function loadCapture(dir: string): Promise<ScreenCapture> {
  const raw = await readInside(dir, 'capture.json');
  let json: unknown;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    throw new Error(`capture.json in ${dir} is not valid JSON: ${(err as Error).message}`);
  }
  const parsed = CaptureFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`capture.json in ${dir} is invalid: ${parsed.error.message}`);
  }
  const file = parsed.data;

  const defaults = file.snapshots.filter((s) => s.kind === 'default');
  const landscapes = file.snapshots.filter((s) => s.kind === 'landscape');
  if (defaults.length !== 1) {
    throw new Error(`capture.json in ${dir} must have exactly one "default" snapshot`);
  }
  if (landscapes.length > 1) {
    throw new Error(`capture.json in ${dir} has more than one "landscape" snapshot`);
  }

  const capture: ScreenCapture = {
    platform: file.platform,
    appId: file.appId,
    screen: file.screen,
    url: file.url,
    device: file.device,
    default: await loadSnapshot(dir, file.platform, defaults[0]),
    fontScaled: await Promise.all(
      file.snapshots
        .filter((s) => s.kind === 'font')
        .map((s) => loadSnapshot(dir, file.platform, s)),
    ),
  };
  if (landscapes.length === 1)
    capture.landscape = await loadSnapshot(dir, file.platform, landscapes[0]);

  if (file.keyboard) {
    const stops: KeyboardStop[] = [];
    for (const s of file.keyboard.stops) {
      const stop: KeyboardStop = { index: s.index };
      if (s.node) stop.node = s.node;
      if (s.focusedCrop) stop.focusedCrop = new Uint8Array(await readInside(dir, s.focusedCrop));
      if (s.unfocusedCrop)
        stop.unfocusedCrop = new Uint8Array(await readInside(dir, s.unfocusedCrop));
      stops.push(stop);
    }
    capture.keyboard = {
      cycled: file.keyboard.cycled,
      ...(file.keyboard.truncated ? { truncated: true as const } : {}),
      stops,
    };
  }
  if (file.platformAudit) capture.platformAudit = file.platformAudit as PlatformAuditIssue[];
  if (file.spoken) capture.spoken = file.spoken;
  return capture;
}

/** Names of the subfolders of `dir` (sorted), or [] when `dir` does not exist. */
async function subfolders(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/** Every capture under `<root>/<platform>/<screen>/`, sorted by platform then screen. */
export async function loadCaptures(root: string, platform?: Platform): Promise<ScreenCapture[]> {
  const out: ScreenCapture[] = [];
  for (const p of PLATFORMS) {
    if (platform && p !== platform) continue;
    for (const screen of await subfolders(join(root, p))) {
      const dir = join(root, p, screen);
      let hasCapture = true;
      try {
        await readFile(join(dir, 'capture.json'));
      } catch {
        hasCapture = false;
      }
      if (hasCapture) out.push(await loadCapture(dir));
    }
  }
  return out;
}
