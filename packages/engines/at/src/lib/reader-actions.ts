import type { Logger, Page } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  confirmByActions,
  planReaderActions,
  type ReaderAction,
  type ReaderTranscript,
} from './confirm-actions.js';
import type { ScreenReaderAdapter } from './guidepup.js';

/** How long the reader is listened to after its focus is moved to the control (ms). */
const FOCUS_LISTEN_MS = 1500;
/** Pause between two presses of a toggle (ms). */
const BETWEEN_PRESSES_MS = 500;

/** Presses a control the way the probes do: a trusted click, or a DOM click when that fails. */
async function press(page: Page, selector: string): Promise<void> {
  try {
    await page.locator(selector).first().click({ force: true, timeout: 2_000, noWaitAfter: true });
  } catch {
    await page
      .evaluate((sel) => (document.querySelector(sel) as HTMLElement | null)?.click(), selector)
      .catch(() => undefined);
  }
}

/**
 * Does one action with the real reader running and returns what it said: the page is loaded
 * again (`reload`), the reader is moved into it, keyboard focus is moved to the control (VoiceOver
 * and NVDA both follow it), and the control is pressed. Undefined when the control can't be
 * focused or the page can't be loaded.
 */
async function listenOnce(
  reader: ScreenReaderAdapter,
  page: Page,
  action: ReaderAction,
  reload: () => Promise<void>,
): Promise<ReaderTranscript | undefined> {
  await reload();
  await reader.enterWebContent(page);
  const start = (await reader.spokenPhrases()).length;
  const focused = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return false;
    el.focus();
    return document.activeElement === el;
  }, action.focus);
  if (!focused) return undefined;
  await page.waitForTimeout(FOCUS_LISTEN_MS);
  const onFocus = await reader.spokenPhrases();
  for (let i = 0; i < action.presses; i++) {
    if (i > 0) await page.waitForTimeout(BETWEEN_PRESSES_MS);
    await press(page, action.focus);
  }
  if (action.presses > 0) await page.waitForTimeout(action.listenMs);
  const after = action.presses > 0 ? await reader.spokenPhrases() : onFocus;
  return {
    focus: onFocus.slice(start).filter((p) => p.trim() !== ''),
    after: after.slice(onFocus.length).filter((p) => p.trim() !== ''),
  };
}

/**
 * With the opt-in real screen reader: presses the controls of the state and status findings
 * (`planReaderActions`, at most `MAX_READER_ACTIONS` per page view) and records what the reader
 * said on each (`confirmByActions`). Each action starts from a fresh load (`reload`). An action that
 * fails leaves its findings unchanged. Same findings, same order; only a contradicted `likely`
 * finding changes tier, to `needs-review`.
 */
export async function confirmWithReaderActions(
  reader: ScreenReaderAdapter,
  page: Page,
  findings: readonly Finding[],
  reload: () => Promise<void>,
  log: Logger,
): Promise<Finding[]> {
  const actions = planReaderActions(findings);
  if (!actions.length) return [...findings];
  const transcripts: (ReaderTranscript | undefined)[] = [];
  await reader.start();
  try {
    for (const action of actions) {
      transcripts.push(
        await listenOnce(reader, page, action, reload).catch((err: unknown) => {
          log.debug(`engine-at: ${reader.name} could not press ${action.focus}: ${String(err)}`);
          return undefined;
        }),
      );
    }
  } finally {
    await reader.stop();
  }
  return confirmByActions(findings, actions, transcripts, reader.name);
}
