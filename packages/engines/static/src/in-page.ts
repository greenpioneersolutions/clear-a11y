import { installHelpers } from '@clear-a11y/browser/page-helpers';
import type { Finding } from '@clear-a11y/core';
import axe from 'axe-core';
import {
  collectLabelPieces,
  labelMismatchSelectors,
  refineLabelMismatches,
} from './lib/label-mismatch.js';
import { collectFrames, frameTitleUniqueSelectors, refineFrameFindings } from './lib/frames.js';
import { AXE_TAGS, mapAxeResults } from './lib/map-axe.js';
import { collectMetaViewports, metaViewportFindings } from './lib/meta-viewport.js';
import { applySharedSelectors, collectSharedSelectors } from './lib/shared-selectors.js';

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
  const refined = refineLabelMismatches(
    shared,
    new Map(selectors.map((s, i) => [s, pieces[i] ?? null])),
  );
  const frameSelectors = frameTitleUniqueSelectors(refined);
  const frames = collectFrames(frameSelectors);
  const settled =
    frames.frames.length < 2
      ? refined
      : refineFrameFindings(
          refined,
          {
            frames: frames.frames,
            targets: new Map(frameSelectors.map((s, i) => [s, frames.targets[i] ?? null])),
          },
          ref,
        );
  return [...settled, ...metaViewportFindings(collectMetaViewports(), ref, settled)];
}
