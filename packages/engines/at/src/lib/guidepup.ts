import type { Logger, Page } from '@clear-a11y/browser';
import {
  nvdaToWebContent,
  voiceOverToWebContent,
  type GuidepupDriver,
  type GuidepupModule,
} from './web-content.js';

/**
 * Optional real screen reader, via Guidepup (https://www.guidepup.dev). Opt-in with
 * `at.guidepup: true`. It drives the OS screen reader, so it never runs in CI and the package
 * is not a dependency: install `@guidepup/guidepup` yourself and set up the screen reader as
 * its docs describe.
 *
 * This is the adapter seam. Findings come from the deterministic checks and the virtual screen
 * reader; a real screen reader that says the same thing only raises their confidence
 * (`confirmFindings` in `confirm.ts`). It never creates a finding.
 */
export interface ScreenReaderAdapter {
  name: 'voiceover' | 'nvda';
  start(): Promise<void>;
  stop(): Promise<void>;
  /**
   * Moves the reader from the browser's own controls into the page, at its top, and clears what
   * it has said so far (`web-content.ts`).
   */
  enterWebContent(page: Page): Promise<void>;
  /** Moves the reading cursor to the next item (VoiceOver: VO-Right Arrow; NVDA: Down Arrow). */
  next(): Promise<void>;
  /**
   * Has the reader say the element with keyboard focus (VoiceOver: VO-Command-F4, which also moves
   * its cursor there; NVDA: report current focus, NVDA+Tab).
   */
  toFocus(): Promise<void>;
  /** The reader's own press of the item it is on (VoiceOver: VO-Space; NVDA: activate). */
  act(): Promise<void>;
  /** Everything spoken since start. */
  spokenPhrases(): Promise<string[]>;
}

export type SupportedScreenReader = ScreenReaderAdapter['name'];

/** Which screen reader Guidepup can drive on this platform. */
export function guidepupScreenReaderFor(platform: string): SupportedScreenReader | undefined {
  if (platform === 'darwin') return 'voiceover';
  if (platform === 'win32') return 'nvda';
  return undefined;
}

interface GuidepupReader extends GuidepupDriver {
  start(): Promise<void>;
  stop(): Promise<void>;
  next(): Promise<void>;
  act(): Promise<void>;
  spokenPhraseLog(): Promise<string[]>;
}

/**
 * Loads Guidepup when enabled and supported. The import is dynamic and its specifier is
 * computed, so nothing pulls `@guidepup/guidepup` in unless a user opted in and installed it.
 */
export async function loadGuidepup(
  enabled: boolean,
  log: Logger,
  platform: string = process.platform,
): Promise<ScreenReaderAdapter | undefined> {
  if (!enabled) return undefined;
  const name = guidepupScreenReaderFor(platform);
  if (!name) {
    log.warn('at.guidepup is on but Guidepup only supports macOS (VoiceOver) and Windows (NVDA)');
    return undefined;
  }
  const specifier = ['@guidepup', 'guidepup'].join('/');
  let mod: Record<string, unknown>;
  try {
    mod = (await import(specifier)) as Record<string, unknown>;
  } catch {
    log.warn('at.guidepup is on but @guidepup/guidepup is not installed');
    return undefined;
  }
  const reader = (name === 'voiceover' ? mod['voiceOver'] : mod['nvda']) as
    GuidepupReader | undefined;
  if (!reader) return undefined;
  return {
    name,
    start: () => reader.start(),
    stop: () => reader.stop(),
    enterWebContent: (page) =>
      name === 'voiceover'
        ? voiceOverToWebContent(reader, mod as GuidepupModule, page, { log })
        : nvdaToWebContent(reader, mod as GuidepupModule, page, { log }),
    next: () => reader.next(),
    toFocus: () =>
      reader.perform(
        reader.keyboardCommands[
          name === 'voiceover' ? 'moveCursorToKeyboardFocus' : 'reportCurrentFocus'
        ],
      ),
    act: () => reader.act(),
    spokenPhrases: () => reader.spokenPhraseLog(),
  };
}

/** Consecutive silent "next item" presses after which the reader is taken to be done. */
const MAX_SILENT = 10;
/** Times the reader is moved into the page when a reading never got into it. */
const MAX_ENTRIES = 3;

/**
 * Pure: a reading that never got into the page. It heard at most one distinct phrase, or it
 * started by saying the same thing three times (VoiceOver left on the window's "web content").
 */
export function readingStuck(log: readonly string[]): boolean {
  if (new Set(log).size <= 1) return true;
  return log.length >= 3 && log[0] === log[1] && log[1] === log[2];
}

/** Presses "next item" until `maxStops`, a repeat at the end of the page, or a long silence. */
async function readOnce(reader: ScreenReaderAdapter, maxStops: number): Promise<string[]> {
  let same = 0;
  let silent = 0;
  let last = '';
  for (let i = 0; i < maxStops && same < 3 && silent < MAX_SILENT; i++) {
    await reader.next();
    const now = ((await reader.spokenPhrases()).at(-1) ?? '').trim();
    if (!now) {
      silent++;
      continue;
    }
    silent = 0;
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return (await reader.spokenPhrases()).filter((phrase) => phrase.trim() !== '');
}

/**
 * Reads the page from the top with the real screen reader, pressing its "next item" key up to
 * `maxStops` times, and returns what it said (empty phrases dropped). It first moves the reader
 * into the page (`enterWebContent`), so the browser window must be in a desktop session.
 * Stops early when the reader says the same thing four times in a row, ignoring silences in
 * between (the end of the page, or a reader stuck outside it), or stays silent `MAX_SILENT` times.
 * When a reading never got into the page (`readingStuck`: VoiceOver can stay on the window's
 * "web content" group), it moves the reader into the page again, up to `MAX_ENTRIES` times.
 */
export async function readAloud(
  reader: ScreenReaderAdapter,
  page: Page,
  maxStops: number,
): Promise<string[]> {
  await reader.start();
  try {
    let log: string[] = [];
    for (let entry = 0; entry < MAX_ENTRIES; entry++) {
      await reader.enterWebContent(page);
      log = await readOnce(reader, maxStops);
      if (!readingStuck(log)) break;
    }
    return log;
  } finally {
    await reader.stop();
  }
}

/**
 * Pure: raises a finding's confidence when the real screen reader confirmed the problem
 * (for example, it spoke nothing where the recorder saw a silent message).
 */
export function confirmWithScreenReader(confidence: number, confirmed: boolean): number {
  return confirmed
    ? Math.min(1, Math.round((confidence + (1 - confidence) / 2) * 100) / 100)
    : confidence;
}
