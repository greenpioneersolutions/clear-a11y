import type { Finding, PassRecord } from '@clear-a11y/core';
import { SCROLL_REGION_REACHED } from '@clear-a11y/engine-keyboard';

/** axe-core's rule for scrolling boxes the keyboard can't reach (2.1.1, ACT 0ssw9k). */
export const SCROLL_REGION_RULE = 'static/scrollable-region-focusable';

const QUESTION =
  'This box has no tabindex: the scanning browser let Tab reach it and the arrow keys scroll it on its own, as recent Chrome and Firefox do, but Safari does not. Can keyboard users in every browser you support read all of its content?';

/**
 * Settles axe's `static/scrollable-region-focusable` with what engine-keyboard measured (#193).
 * When the Tab walk stopped on the same box in the same page view and an arrow key scrolled it
 * (a `keyboard/scroll-region-reached` pass), the result depends on the browser: recent Chromium
 * and Firefox put such boxes in the Tab order themselves, Safari doesn't. So a `violation`
 * becomes `needs-review` with that question, and every matched finding gets the measurement in
 * `evidence.data.keyboard`. Findings on boxes the walk never reached keep their tier.
 *
 * The keyboard passes are returned apart from the others (`passes`), so they never resolve a
 * finding on their own in `resolveWithPasses`: a box the browser made reachable is not a pass for
 * the markup. Idempotent. Pure.
 */
export function settleScrollRegions(
  findings: readonly Finding[],
  passes: readonly PassRecord[],
): { findings: Finding[]; passes: PassRecord[] } {
  const reached = passes.filter(
    (p) => p.ruleId === SCROLL_REGION_REACHED && p.engine === 'engine-keyboard',
  );
  const rest = passes.filter((p) => p.ruleId !== SCROLL_REGION_REACHED);
  if (!reached.length) return { findings: [...findings], passes: rest };
  const settled = findings.map((f) => {
    if (f.ruleId !== SCROLL_REGION_RULE) return f;
    const pass = reached.find(
      (p) =>
        p.selector === f.target.selector &&
        p.page.url === f.page.url &&
        p.page.state === f.page.state &&
        p.page.viewport === f.page.viewport,
    );
    if (!pass) return f;
    const evidence = {
      ...f.evidence,
      data: { ...f.evidence.data, keyboard: { ...(pass.evidence?.data ?? {}) } },
    };
    if (f.tier !== 'violation') return { ...f, evidence };
    return {
      ...f,
      tier: 'needs-review' as const,
      confidence: Math.min(f.confidence, 0.5),
      message: `${f.message} The scanning browser let Tab reach this box on its own and the arrow keys scrolled it; Safari does not.`,
      question: QUESTION,
      evidence,
    };
  });
  return { findings: settled, passes: rest };
}
