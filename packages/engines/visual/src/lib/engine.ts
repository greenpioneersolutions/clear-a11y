import type { Engine, PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { parseVisualConfig } from './config.js';
import { checkNonTextContrast, checkTextContrast } from './contrast.js';
import { ENGINE_NAME, VisualRun } from './context.js';
import { checkHoverContent, discoverHoverTriggers, HoverMemory } from './hover.js';
import { checkAnimatedImages } from './animated-images.js';
import { checkFlash } from './flash.js';
import { checkGraphicContrast } from './graphic-contrast.js';
import { measureLayout } from './layout.js';
import { checkLinkColorOnly } from './links.js';
import { checkMotion } from './motion.js';
import { checkOrientation } from './orientation.js';
import { ensureProbe } from './probe.js';
import { checkReflow } from './reflow.js';
import { checkTextResize, checkZoomShortcuts } from './resize.js';
import { checkTextSpacing } from './spacing.js';
import { checkHoverFocusTextContrast } from './state-contrast.js';
import { checkStateIndicatorContrast } from './state-indicator-check.js';
import { checkTargetSize } from './targets.js';

export { ENGINE_NAME };

/** Share of the runner's per-state timeout the engine plans to use; slow checks stop early. */
const BUDGET_SHARE = 0.8;

/**
 * Measures what low-vision and mobile users see: reflow, text resize, text spacing, real-pixel
 * contrast, links told apart by color alone, target size and content on hover or focus.
 *
 * The engine changes the viewport, injects styles and moves the pointer, so it keeps the default
 * `mutatesPage` (the runner gives it a fresh page). Each check restores what it changed.
 */
export function createVisualEngine(): Engine {
  // One scan visits each page's states in turn, default first: 1.4.13 tests a component once.
  const hoverMemory = new HoverMemory();
  // The opt-in flash check (`visual.flash`) failed or was cut short on some page view of this scan.
  let flashIncomplete = false;
  return {
    name: ENGINE_NAME,
    // So the run doesn't claim the `flash` family (core `OPT_IN_FAMILIES`) when the check didn't
    // finish somewhere: its missing findings then never count as fixed (ADR 0026).
    incompleteFamilies: () => (flashIncomplete ? ['flash'] : []),
    // On a recorded flow's step (state `<flow>/<label>`) only the checks that restore what they
    // change run; the motion check, the only one that loads the page again, is default-state only.
    // So it never loads a flow step's address (ADR 0035, section 4).
    runsOnFlowSteps: true,
    async run(ctx: PageContext): Promise<Finding[]> {
      const config = parseVisualConfig(ctx.config.visual);
      const deadline = Date.now() + Math.max(5_000, ctx.config.timeoutMs * BUDGET_SHARE);
      const run = new VisualRun(ctx, config, deadline);
      // SC 2.2.2 watches the page for seconds; it runs on its own page of the same context, in
      // parallel with the other checks, and only for the default state (motion is page-wide).
      const motion =
        config.motion && ctx.state === 'default'
          ? checkMotion(run, {
              shortMs: config.motionObserveMs,
              longMs: config.motionCarouselObserveMs,
              maxEntries: 300,
              timeoutMs: ctx.config.timeoutMs,
            }).catch((err: unknown) => {
              ctx.log.warn('engine-visual: motion check failed', {
                url: ctx.url,
                error: String(err),
              });
            })
          : Promise.resolve();
      // SC 2.3.1 (opt-in): records the page for a few seconds on its own page, in parallel too.
      const flash =
        config.flash && ctx.state === 'default'
          ? checkFlash(run, {
              observeMs: config.flashObserveMs,
              timeoutMs: ctx.config.timeoutMs,
            })
              .then((finished) => {
                if (!finished) flashIncomplete = true;
              })
              .catch((err: unknown) => {
                flashIncomplete = true;
                ctx.log.warn('engine-visual: flash check failed', {
                  url: ctx.url,
                  error: String(err),
                });
              })
          : Promise.resolve();
      await ensureProbe(ctx.page);
      const base = await measureLayout(ctx.page);

      const phases: [boolean, string, () => Promise<void>][] = [
        [config.targetSize, 'target size', () => checkTargetSize(run)],
        [config.contrast, 'contrast', () => checkTextContrast(run)],
        [config.nonTextContrast, 'non-text contrast', () => checkNonTextContrast(run)],
        // Informative graphics (#194 item 4): under the same switch and cap as the controls.
        [config.nonTextContrast, 'graphic contrast', () => checkGraphicContrast(run)],
        // States of ARIA widgets (#194 item 2b): sets and puts back state attributes, no events.
        [
          config.nonTextContrast,
          'state indicator contrast',
          () => checkStateIndicatorContrast(run),
        ],
        [config.linkColor, 'link color', () => checkLinkColorOnly(run)],
        // Moves the pointer and focus; the page's own state only (it would close what another
        // state opened by hover).
        [
          config.contrast && ctx.state === 'default',
          'hover and focus text contrast',
          () => checkHoverFocusTextContrast(run),
        ],
        [config.textSpacing, 'text spacing', () => checkTextSpacing(run, base)],
        [config.textResize, 'text resize', () => checkTextResize(run, base)],
        [config.reflow, 'reflow', () => checkReflow(run, base)],
        [
          config.hover,
          'hover content',
          () => checkHoverContent(run, discoverHoverTriggers, hoverMemory),
        ],
        [config.orientation && ctx.state === 'default', 'orientation', () => checkOrientation(run)],
        // Near the end: it may click a pause control.
        [
          config.animatedImages && ctx.state === 'default',
          'animated images',
          () => checkAnimatedImages(run),
        ],
        // Last: the page may answer the zoom keys with a zoom of its own.
        [
          config.textResize && ctx.state === 'default',
          'zoom shortcuts',
          () => checkZoomShortcuts(run),
        ],
      ];
      for (const [enabled, name, phase] of phases) {
        if (!enabled) continue;
        try {
          await phase();
        } catch (err) {
          ctx.log.warn(`engine-visual: ${name} check failed`, { url: ctx.url, error: String(err) });
        }
      }
      await motion;
      await flash;
      return run.findings;
    },
  };
}
