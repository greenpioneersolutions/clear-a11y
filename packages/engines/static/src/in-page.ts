import { installHelpers } from '@clear-a11y/browser/page-helpers';
import type { Finding } from '@clear-a11y/core';
import axe from 'axe-core';
import {
  collectLabelContexts,
  collectLabelPieces,
  labelMismatchSelectors,
  refineLabelMismatches,
} from './lib/label-mismatch.js';
import {
  collectFrames,
  frameNameMismatchFindings,
  frameTitleUniqueSelectors,
  refineFrameFindings,
} from './lib/frames.js';
import {
  collectListboxSelects,
  listboxSelectQuestionSelectors,
  settleListboxSelectQuestions,
} from './lib/listbox-select.js';
import { AXE_TAGS, mapAxeResults } from './lib/map-axe.js';
import { collectMetaViewports, metaViewportFindings } from './lib/meta-viewport.js';
import { collectColorAttributes, colorWithoutBackgroundFindings } from './lib/color-attributes.js';
import { applySharedSelectors, collectSharedSelectors } from './lib/shared-selectors.js';
import {
  collectControls,
  collectPopupCovers,
  controlsQuestionSelectors,
  popupOverlapSelectors,
  settleControlsQuestions,
  settlePopupOverlaps,
} from './lib/popup-questions.js';

/**
 * Runs the static (axe-core) layer on the current document, without Playwright. Used by the
 * Chrome extension's Solo mode (ADR 0027): same rules, tiers and selectors as `engine-static`.
 */
export async function scanDocument(page: {
  url: string;
  state?: string;
  viewport?: string;
}): Promise<Finding[]> {
  installHelpers();
  const results = await axe.run(document, {
    runOnly: { type: 'tag', values: AXE_TAGS },
    resultTypes: ['violations', 'incomplete'],
  });
  const ref = {
    url: page.url,
    state: page.state ?? 'default',
    viewport: page.viewport ?? 'desktop',
  };
  const findings = mapAxeResults(results, ref);
  const plain = [...new Set(findings.map((f) => f.target.selector))].filter(
    (s) => !s.includes('>>>'),
  );
  const shared = applySharedSelectors(findings, collectSharedSelectors(plain));
  const selectors = labelMismatchSelectors(shared);
  const pieces = collectLabelPieces(selectors);
  const contexts = collectLabelContexts(selectors);
  const refined = refineLabelMismatches(
    shared,
    new Map(selectors.map((s, i) => [s, pieces[i] ?? null])),
    new Map(selectors.map((s, i) => [s, contexts[i] ?? null])),
  );
  const frameSelectors = frameTitleUniqueSelectors(refined);
  const frames = collectFrames(frameSelectors);
  const settled = [
    ...(frames.frames.length < 2
      ? refined
      : refineFrameFindings(
          refined,
          {
            frames: frames.frames,
            targets: new Map(frameSelectors.map((s, i) => [s, frames.targets[i] ?? null])),
          },
          ref,
        )),
    ...frameNameMismatchFindings(frames.frames, ref),
  ];
  const covered = popupOverlapSelectors(settled, ref.state);
  const uncovered = covered.length
    ? settlePopupOverlaps(
        settled,
        new Map(
          collectPopupCovers({ selectors: covered }).map((c, i) => [covered[i] ?? '', c] as const),
        ),
      )
    : settled;
  const controls = controlsQuestionSelectors(uncovered);
  const reads = collectControls(controls);
  const answered = settleControlsQuestions(
    uncovered,
    new Map(controls.map((s, i) => [s, reads[i] ?? null])),
  );
  const listboxes = listboxSelectQuestionSelectors(answered);
  const listboxReads = collectListboxSelects(listboxes);
  const measured = settleListboxSelectQuestions(
    answered,
    new Map(listboxes.map((s, i) => [s, listboxReads[i] ?? null])),
  );
  return [
    ...measured,
    ...metaViewportFindings(collectMetaViewports(), ref, measured),
    ...colorWithoutBackgroundFindings(collectColorAttributes(), ref),
  ];
}
