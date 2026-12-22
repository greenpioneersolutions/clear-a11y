import {
  createFinding,
  getSuccessCriterion,
  stableHash,
  type Finding,
  type PageRef,
} from '@clear-a11y/core';
import { assembleEvidence, type LoggedEvidence } from './evidence.js';
import { readSnapshot } from './snapshot.js';

/** Engine name of issues a tester logs by hand. */
export const HUMAN_ENGINE = 'human';
/** Rule id of issues a tester logs by hand. */
export const MANUAL_RULE_ID = 'human/manual';

export interface ManualFindingInput {
  page: PageRef;
  /** Selector of the element the tester marked. */
  selector: string;
  role?: string;
  name?: string;
  /** A WCAG success criterion, e.g. "1.4.3". */
  sc: string;
  /** What is wrong, in the tester's words. */
  note: string;
  tester: string;
  html?: string;
  /**
   * The element and its nearest meaningful ancestor, as captured on the page (untrusted). Stored
   * only after sanitizing, as `evidence.data.snapshot`, for fixture drafts (`--export-missed`).
   */
  snapshot?: unknown;
  /**
   * Evidence captured when the issue was logged (#182): screenshots, the keyboard path, the
   * accessibility-tree snippet and the virtual screen reader's reading around the element. Checked
   * and clipped before it is stored (`assembleEvidence`): the crop goes to `evidence.screenshot`,
   * the page screenshot to `evidence.data.viewportScreenshot`, the reading to
   * `evidence.announcement`.
   */
  evidence?: LoggedEvidence;
  now?: Date;
}

/**
 * Builds a finding from a tester's own observation. Engine "human", tier `violation` (a person
 * confirmed it), confidence 1. The id includes the time, so two issues on one element stay apart.
 */
export function createManualFinding(input: ManualFindingInput): Finding {
  const criterion = getSuccessCriterion(input.sc);
  if (!criterion || criterion.removed) {
    throw new Error(`"${input.sc}" is not a WCAG 2.2 success criterion`);
  }
  const note = input.note.trim();
  if (!note) throw new Error('describe the issue in a note');
  const selector = input.selector.trim();
  if (!selector) throw new Error('mark an element for the issue');
  const at = (input.now ?? new Date()).toISOString();
  const snapshot =
    input.snapshot === undefined ? undefined : readSnapshot(input.snapshot)?.snapshot;
  const captured: LoggedEvidence = input.evidence ? assembleEvidence(input.evidence) : {};
  return createFinding({
    id: stableHash(
      [MANUAL_RULE_ID, selector, input.page.url, input.page.state, input.sc, at].join('|'),
    ),
    ruleId: MANUAL_RULE_ID,
    wcag: [input.sc],
    tier: 'violation',
    confidence: 1,
    engine: HUMAN_ENGINE,
    page: input.page,
    target: {
      selector,
      ...(input.role ? { role: input.role } : {}),
      ...(input.name ? { name: input.name } : {}),
    },
    evidence: {
      ...(captured.screenshot ? { screenshot: captured.screenshot } : {}),
      ...(captured.focusPath ? { focusPath: captured.focusPath } : {}),
      ...(captured.axTree ? { axTree: captured.axTree } : {}),
      ...(captured.announcement ? { announcement: captured.announcement } : {}),
      ...(input.html ? { html: input.html } : {}),
      data: {
        tester: input.tester,
        loggedAt: at,
        ...(captured.viewportScreenshot ? { viewportScreenshot: captured.viewportScreenshot } : {}),
        ...(snapshot ? { snapshot } : {}),
      },
    },
    message: note,
  });
}
