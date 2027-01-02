import { nativeAiRules, personaRule, rules as aiRules } from '@clear-a11y/ai';
import type { RuleMeta } from '@clear-a11y/core';
import { rules as atRules } from '@clear-a11y/engine-at';
import { rules as keyboardRules } from '@clear-a11y/engine-keyboard';
import { rules as staticRules } from '@clear-a11y/engine-static';
import { rules as statesRules } from '@clear-a11y/engine-states';
import { rules as visualRules } from '@clear-a11y/engine-visual';
import { rules as widgetsRules } from '@clear-a11y/engine-widgets';
import { rules as voiceRules } from '@clear-a11y/engine-voice';
import { rules as pdfRules } from '@clear-a11y/engine-pdf';
import { rules as nativeRules } from '@clear-a11y/engine-native';
import { pageTitleSiteRules } from './page-titles.js';
import { incomingLinkTitleRules } from './incoming-link-titles.js';
import { tabWalkZoomRules } from './tab-walk-zoom.js';
import { consistencyRules } from './consistency.js';
import { multipleWaysRules } from './multiple-ways.js';
import { formJourneyRules } from './form-journey.js';
import { ocrRules } from './ocr.js';
import { textSpacingJourneyRules } from './text-spacing-journey.js';

/**
 * Rule metadata from every registered engine, sorted by id. Reporters take this as input (they
 * never import engines), e.g. `toHtml(result, { rules: allRules() })`.
 */
export function allRules(): RuleMeta[] {
  return [
    ...staticRules,
    ...keyboardRules,
    // The Tab walk at 320 CSS px and at 200% text: the runner's step, run when engine-keyboard
    // and engine-visual run (#197, #198).
    ...tabWalkZoomRules,
    ...statesRules,
    // Forms followed from step to step (3.3.7 asked again, 3.3.4 no review or undo): the runner's
    // site pass and flow pass, run when engine-states runs (#119).
    ...formJourneyRules,
    ...visualRules,
    // A recorded flow step that fails only with WCAG text spacing applied: the runner's journey
    // check, run when engine-visual runs and flows.maxReplaysPerScan is raised (1.4.12, #212).
    ...textSpacingJourneyRules,
    ...atRules,
    // Title rules that compare pages: the runner's site pass, run when engine-at runs (#203).
    ...pageTitleSiteRules,
    ...incomingLinkTitleRules,
    // Navigation order, names and help compared across pages: the runner's site pass, run when
    // engine-at runs (3.2.3, 3.2.4, 3.2.6, #119).
    ...consistencyRules,
    // A navigation block, search or site map across the linked pages of a site: the runner's
    // site pass, run when engine-at runs (2.4.5, #119).
    ...multipleWaysRules,
    ...widgetsRules,
    ...voiceRules,
    ...pdfRules,
    // The opt-in OCR engine's rules, listed even when the optional package isn't installed (#174).
    ...ocrRules,
    ...nativeRules,
    ...aiRules,
    ...nativeAiRules,
    personaRule,
  ].sort((a, b) => a.id.localeCompare(b.id));
}
