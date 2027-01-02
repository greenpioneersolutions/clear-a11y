import {
  captureElement,
  deadlineIn,
  isOwnPageState,
  pastDeadline,
  type Engine,
  type PageContext,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { rules } from '../rules/index.js';
import { parseWidgetsConfig, type WidgetsConfig } from './config.js';
import { runCarousel } from './contracts/carousel.js';
import { runCombobox } from './contracts/combobox.js';
import { runConsentBanner } from './contracts/consent-banner.js';
import { runCustomControl } from './contracts/custom-control.js';
import { probeOrphanDialogs, runDialog } from './contracts/dialog.js';
import { runLightbox } from './contracts/dialog-controls.js';
import { runDisclosure } from './contracts/disclosure.js';
import { runDrag } from './contracts/drag.js';
import { runGrid } from './contracts/grid.js';
import { runListbox } from './contracts/listbox.js';
import { runMenuButton, runMenubar } from './contracts/menu.js';
import { runNavMenu } from './contracts/nav-menu.js';
import { runRadioGroup } from './contracts/radio-group.js';
import { runSlider } from './contracts/slider.js';
import { runTabs } from './contracts/tabs.js';
import { runTree } from './contracts/tree.js';
import { runTreegrid } from './contracts/treegrid.js';
import { runFeed } from './contracts/feed.js';
import { runUnmarked } from './contracts/unmarked.js';
import { detectWidgets, type Detection } from './detect.js';
import { Driver, NoFreshPage } from './driver.js';
import { KEYBOARD_CONTRACTS } from './contracts/index.js';
import { widgetRelationshipsRule } from '../rules/widget-relationships.js';
import { checkPageRelationships } from './schema/index.js';
import { ENGINE_NAME } from './engine-name.js';
import { problemsToFindings } from './findings.js';
import type { Problem, Widget, WidgetKind } from './types.js';

export { ENGINE_NAME };

const CONTRACTS: Record<WidgetKind, (drv: Driver, widget: Widget) => Promise<Problem[]>> = {
  tabs: runTabs,
  'menu-button': runMenuButton,
  menubar: runMenubar,
  combobox: runCombobox,
  listbox: runListbox,
  dialog: runDialog,
  disclosure: runDisclosure,
  grid: runGrid,
  slider: runSlider,
  radiogroup: runRadioGroup,
  tree: runTree,
  treegrid: runTreegrid,
  feed: runFeed,
  'custom-control': runCustomControl,
  'unmarked-tabs': runUnmarked,
  'unmarked-accordion': runUnmarked,
  'unmarked-menu': runUnmarked,
  drag: runDrag,
  'nav-menu': runNavMenu,
  lightbox: runLightbox,
  carousel: runCarousel,
  'consent-banner': runConsentBanner,
};

/** Screenshot crops per page are capped to keep scans fast. */
const MAX_SCREENSHOTS = 5;

/**
 * Widget scripts start from a fresh load of the page, so they give the same answer in every
 * state. They run once per page/viewport, in the page's own state, to avoid duplicate findings:
 * the default state, or a recorded flow's step, where every fresh load is a replay of the journey
 * (ADR 0035, Amendment 2).
 */
export function runsInState(ctx: Pick<PageContext, 'state' | 'stateMeta'>): boolean {
  return isOwnPageState(ctx);
}

/**
 * The engine's rules a widget kind's script reports (the relationship rule is read before any
 * script runs), for `incompletePages` when a flow step stops the script. Pure.
 */
export function contractRules(kind: WidgetKind): string[] {
  return KEYBOARD_CONTRACTS[kind].ruleIds.filter(
    (id) => id.startsWith('widgets/') && id !== widgetRelationshipsRule.id,
  );
}

/** Pure: which detected widgets to drive, honoring `contracts` and `maxPerKind`. */
export function planWidgets(detection: Detection, config: WidgetsConfig): Widget[] {
  const counts = new Map<WidgetKind, number>();
  return detection.widgets.filter((w) => {
    if (!config.contracts.includes(w.kind)) return false;
    const n = counts.get(w.kind) ?? 0;
    counts.set(w.kind, n + 1);
    return n < config.maxPerKind;
  });
}

/**
 * Widget engine: drives custom widgets with the keyboard and checks them against the ARIA
 * Authoring Practices keyboard contracts (tabs, menu button, menubar, combobox, listbox, dialog,
 * disclosure, grid, slider, radio group, tree, custom controls), plus components recognized by
 * structure without ARIA (unmarked tabs, accordions and menus), plus drag-and-drop interactions
 * with no keyboard way (widgets/drag-keyboard), plus a schema check of the
 * relationships between widget parts (widgets/widget-relationships). Violations only when keyboard
 * operation is blocked (2.1.1) or reported state is wrong (4.1.2); other APG deviations are
 * needs-review, and unmarked components are never violations.
 */
export function createWidgetsEngine(): Engine {
  return {
    name: ENGINE_NAME,
    // On a recorded flow's step every fresh load is a replay (`ctx.restore`), never a load of its
    // address, and no commit-like control is pressed (ADR 0035, Amendment 2).
    runsOnFlowSteps: true,
    async run(ctx: PageContext): Promise<Finding[]> {
      if (!runsInState(ctx)) return [];
      const config = parseWidgetsConfig(ctx.config.widgets);
      const drv = new Driver(ctx);
      await drv.fresh();
      const detection = await detectWidgets(ctx.page);
      // Waiting for a replay of a flow step isn't the engine's own time (Amendment 2).
      const deadline = deadlineIn(ctx, config.budgetMs);
      // Checked only before work that would otherwise run, so the first true means the budget cut
      // this page short: tell the runner once (ADR 0026).
      let cut = false;
      const outOfTime = () => {
        if (!pastDeadline(ctx, deadline)) return false;
        if (!cut) {
          cut = true;
          ctx.reportIncomplete?.('time-budget');
        }
        return true;
      };

      const problems: Problem[] = [];
      // Widget relationships, read before any script touches the page: the page as it loaded.
      try {
        problems.push(...(await checkPageRelationships(ctx.page)));
      } catch (err) {
        ctx.log.debug('engine-widgets: relationship check failed', { error: String(err) });
      }
      for (const widget of planWidgets(detection, config)) {
        if (outOfTime()) {
          ctx.log.info('engine-widgets: time budget used up, skipping remaining widgets');
          break;
        }
        drv.clearStop();
        let found: Problem[] = [];
        try {
          found = await CONTRACTS[widget.kind](drv, widget);
        } catch (err) {
          ctx.log.debug('engine-widgets: widget script failed', {
            kind: widget.kind,
            selector: widget.selector,
            error: String(err),
          });
        }
        const stopped = drv.stoppedBy();
        if (stopped) {
          // A flow step stopped the script: a commit-like control it would have pressed, or no
          // replay left. What it saw so far isn't a verdict (ADR 0035, Amendments 1 and 2).
          const reason = stopped instanceof NoFreshPage ? 'cap' : 'incomplete';
          for (const ruleId of contractRules(widget.kind)) {
            ctx.reportIncomplete?.(reason, { ruleId });
          }
          ctx.log.debug('engine-widgets: script stopped on a flow step', {
            kind: widget.kind,
            selector: widget.selector,
            reason,
          });
          continue;
        }
        problems.push(...found);
      }
      const probing =
        config.contracts.includes('dialog') &&
        config.maxDialogProbes > 0 &&
        detection.orphanDialogs.length > 0;
      if (probing && ctx.flowStep) {
        // The probe presses Enter on buttons it knows nothing about ("Archive", "Add to cart"),
        // so it never runs on a page a recorded flow reached, which may act for a signed-in
        // account: the dialogs it would have opened are left unchecked (ADR 0035, Amendment 2).
        for (const ruleId of contractRules('dialog')) {
          ctx.reportIncomplete?.('incomplete', { ruleId });
        }
      } else if (probing && !drv.stoppedBy()) {
        const refused = drv.refused;
        problems.push(
          ...(await probeOrphanDialogs(
            drv,
            detection.orphanDialogs,
            detection.probeButtons,
            config.maxDialogProbes,
            outOfTime,
          )),
        );
        const stopped = drv.stoppedBy();
        if (drv.refused > refused || stopped) {
          for (const ruleId of contractRules('dialog')) {
            ctx.reportIncomplete?.(stopped instanceof NoFreshPage ? 'cap' : 'incomplete', {
              ruleId,
            });
          }
        }
      }
      drv.clearStop();

      const findings = problemsToFindings(
        problems,
        { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
        rules,
      );
      if (findings.length) await addEvidence(drv, findings);
      return findings;
    },
  };
}

/** HTML snippet for every finding and a screenshot crop for violations, from a clean load. */
async function addEvidence(drv: Driver, findings: Finding[]): Promise<void> {
  try {
    await drv.fresh();
  } catch {
    // No fresh copy (a flow step with no replay left): the findings keep their own evidence.
    drv.clearStop();
    return;
  }
  let shots = 0;
  for (const f of findings) {
    const html = await drv.page
      .locator(f.target.selector)
      .first()
      .evaluate((el) => window.__clearA11y!.snippet(el), undefined, { timeout: 1_000 })
      .catch(() => undefined);
    if (html) f.evidence.html = html;
    if (f.tier === 'violation' && shots < MAX_SCREENSHOTS) {
      const shot = await captureElement(drv.ctx, f.target.selector, f.ruleId.replace('/', '-'));
      if (shot) {
        f.evidence.screenshot = shot;
        shots++;
      }
    }
  }
}
