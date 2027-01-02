import type { Logger, Page } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  confirmByActions,
  planReaderActions,
  type ReaderAction,
  type ReaderTranscript,
} from './confirm-actions.js';
import type { ScreenReaderAdapter } from './guidepup.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';

type ClickCounter = Window & { __clearA11yReaderClicks?: number };

/**
 * Does one action with the real reader running and returns what it said. The page is loaded again
 * (`reload`) and the reader moved into it; keyboard focus is moved to the control, and the reader
 * is asked to say the focused element (`toFocus`) and then presses it itself (`act`: VO-Space, or
 * NVDA's activate), so both answers land in its command log. The page counts clicks on the control
 * during the press, and afterwards reports which of the action's messages are on screen. Undefined
 * when the control can't be focused.
 */
async function listenOnce(
  reader: ScreenReaderAdapter,
  page: Page,
  action: ReaderAction,
  reload: () => Promise<void>,
): Promise<ReaderTranscript | undefined> {
  await reload();
  // #232: a screen reader never presses anything in a CAPTCHA or a form that holds one.
  if (!(await keepAwayFromCaptcha(page, [action.focus], (s) => s)).length) return undefined;
  await reader.enterWebContent(page);
  const focused = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return false;
    const w = window as ClickCounter;
    w.__clearA11yReaderClicks = 0;
    document.addEventListener(
      'click',
      (e) => {
        if (e.target instanceof Node && el.contains(e.target))
          w.__clearA11yReaderClicks = (w.__clearA11yReaderClicks ?? 0) + 1;
      },
      true,
    );
    el.focus();
    return document.activeElement === el;
  }, action.focus);
  if (!focused) return undefined;
  // Copies: Guidepup hands back its live log array, which later commands append to.
  const start = (await reader.spokenPhrases()).length;
  await reader.toFocus();
  const onFocus = [...(await reader.spokenPhrases())];
  for (let i = 0; i < action.presses; i++) await reader.act();
  const after = [...(await reader.spokenPhrases())];
  const seen = await page
    .evaluate((messages) => {
      const text = (document.body?.innerText ?? '').replace(/\s+/g, ' ');
      return {
        clicks: (window as ClickCounter).__clearA11yReaderClicks ?? 0,
        shown: messages.filter((m) => text.includes(m.replace(/\s+/g, ' ').trim())),
      };
    }, action.messages)
    .catch(() => undefined);
  return {
    focus: onFocus.slice(start).filter((p) => p.trim() !== ''),
    after: after.slice(onFocus.length).filter((p) => p.trim() !== ''),
    ...(seen && action.presses > 0 ? { pressed: seen.clicks > 0 } : {}),
    ...(seen && action.messages.length ? { shown: seen.shown } : {}),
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
      const t = await listenOnce(reader, page, action, reload).catch((err: unknown) => {
        log.debug(`engine-at: ${reader.name} could not press ${action.focus}: ${String(err)}`);
        return undefined;
      });
      log.debug(
        `engine-at: ${reader.name} on ${action.focus}: ${t ? JSON.stringify(t).slice(0, 600) : 'not focused'}`,
      );
      transcripts.push(t);
    }
  } finally {
    await reader.stop();
  }
  return confirmByActions(findings, actions, transcripts, reader.name);
}
