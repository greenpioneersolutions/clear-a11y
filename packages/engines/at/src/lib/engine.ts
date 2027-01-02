import { captureElement, type Engine, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { Cdp } from './cdp.js';
import { probeCanvasText } from './canvas-text.js';
import { runContentChecks } from './content-checks.js';
import { runHiddenAlternativeChecks } from './hidden-alternatives.js';
import { runImageOfTextChecks } from './images-of-text.js';
import { runFormChecks } from './form-checks.js';
import { runLabelChecks } from './label-checks.js';
import { runMediaAndFormChecks } from './media-form-checks.js';
import { runStructureChecks } from './structure-checks.js';
import { runSensoryChecks } from './sensory-checks.js';
import { runCaptchaChecks } from './captcha-checks.js';
import { runSignInChecks } from './sign-in-checks.js';
import { probeSignIn } from './sign-in-probes.js';
import { runSequenceChecks } from './sequence-checks.js';
import { runLanguageChecks } from './language-checks.js';
import {
  checkSwitchedState,
  findLanguageSwitcher,
  probeLanguageSwitcher,
} from './language-switcher.js';
import { runPageTitleChecks } from './page-title-checks.js';
import { parseAtConfig } from './config.js';
import { ENGINE_NAME } from './engine-name.js';
import { confirmFindings } from './confirm.js';
import { loadGuidepup, readAloud } from './guidepup.js';
import { addImageScreenshots } from './image-shots.js';
import { addOrderScreenshots } from './order-shots.js';
import { Prober } from './probes.js';
import { confirmWithReaderActions } from './reader-actions.js';
import { probeToggles } from './toggle-probes.js';
import { probeTimedMessages } from './timed-messages.js';
import { probeTransientMessages } from './transient-messages.js';
import { runTreeChecks } from './tree-checks.js';
import { runVirtualChecks } from './virtual-checks.js';

export { ENGINE_NAME };

/** Screenshot crops per page are capped to keep scans fast. */
const MAX_SCREENSHOTS = 5;

const FORM_STATES = new Set(['form-invalid', 'form-empty']);

/** Which phases run in a state. Probes start from a fresh load, so they run once per page. */
export function phasesFor(ctx: Pick<PageContext, 'state' | 'stateMeta'>): {
  tree: boolean;
  titles: boolean;
  buttons: boolean;
  forms: boolean;
  replay: boolean;
} {
  const kind = ctx.stateMeta?.kind ?? (ctx.state === 'default' ? 'default' : 'other');
  const isDefault = ctx.state === 'default' && kind === 'default';
  return {
    tree: true,
    // The title belongs to the page, not to a state: read it once.
    titles: isDefault,
    buttons: isDefault,
    forms: isDefault,
    replay: FORM_STATES.has(kind) && typeof ctx.stateMeta?.replay === 'function',
  };
}

/**
 * Accessibility tree engine: names, roles, states, labels, live regions and error
 * announcements as assistive technology sees them.
 *
 * 1. Tree checks read the CDP accessibility tree of the page in its current state; content checks
 *    flag alt text and link text that code can judge on its own (file names, generic duplicates);
 *    sensory checks ask about sentences that point at something only by its position, shape,
 *    size or a sound ("the menu on the right") and don't name it; CAPTCHA checks read the host
 *    page only (never a provider's frame, never a click) for CAPTCHAs without purpose text or an
 *    alternative, CAPTCHA services to ask about, and puzzles in sign-in forms; sign-in checks read
 *    partial-password prompts, password fields that aren't type="password" or are read-only
 *    behind a keypad, and autocomplete="off" on a sign-in username (a probe later pastes a code
 *    into split code boxes and tries to copy a sign-in code shown on the page);
 *    structure checks compare computed styles with the markup (text styled as a heading or a list,
 *    a header row made of data cells, a hint not linked to its field, text inserted with CSS);
 *    sequence checks read words spelled with spaces between their letters, columns and tables
 *    made of spaces, and layout tables that break a sentence or numbered steps read row by row;
 *    form checks read radio and checkbox groups with no question or group name and required
 *    markers that aren't exposed, or required fields nothing visible marks; label checks read
 *    the wording of field labels (the same label twice with nothing to tell the fields apart, a
 *    label that is only a symbol or a number, a label that says nothing of the field's purpose);
 *    language checks ask an offline n-gram detector whether text is in the language its `lang`
 *    says (page and parts); page-title checks flag default and placeholder titles, a second
 *    `<title>` that fits better than the first, and a title that names only the site;
 *    the virtual screen reader reads the page as a screen reader would and checks what it says
 *    (reading order, heading and landmark navigation, repeated announcements). Its findings are
 *    never `violation`.
 * 2. Probes reload the page with an announcement recorder installed before the page's scripts,
 *    press buttons and submit forms (or replay a form-invalid state), type into search and
 *    counted fields and change selects and checkboxes, and compare what changed on screen
 *    (including messages that come late or go away again) with what a screen reader would have
 *    been told. One language switcher (a "Français" button that rewrites the page in place) is
 *    pressed and the page's language judged again. Switchers in menus and `<select>` pickers are
 *    tried by the state explorer; in the `language` state it records, the page's language is
 *    judged against the language chosen. After the field probe, the page is loaded again and
 *    left alone, to find status messages its own timers show after load (a session warning, an
 *    autosave "Saved") that no live region announces.
 */
export function createAtEngine(): Engine {
  return {
    name: ENGINE_NAME,
    // On a recorded flow's step (state `<flow>/<label>`, `stateMeta.kind` "flow") the probes, which
    // load the page again with the announcement recorder, don't run (`phasesFor`): only the checks
    // that read the page do, so it never loads a flow step's address (ADR 0035, section 4).
    runsOnFlowSteps: true,
    async run(ctx: PageContext): Promise<Finding[]> {
      const config = parseAtConfig(ctx.config.at);
      const phases = phasesFor(ctx);
      const findings: Finding[] = [];

      const cdp = await Cdp.open(ctx.page);
      try {
        findings.push(...(await runTreeChecks(ctx, cdp)));
      } finally {
        await cdp.close();
      }
      findings.push(...(await runContentChecks(ctx)));
      findings.push(...(await runSensoryChecks(ctx)));
      findings.push(...(await runCaptchaChecks(ctx)).findings);
      findings.push(...(await runSignInChecks(ctx)));
      const alternatives = await runHiddenAlternativeChecks(ctx);
      findings.push(...alternatives.findings);
      findings.push(...(await runImageOfTextChecks(ctx)));
      findings.push(...(await runMediaAndFormChecks(ctx)));
      findings.push(...(await runFormChecks(ctx)));
      findings.push(...(await runLabelChecks(ctx)));
      findings.push(...(await runStructureChecks(ctx)));
      findings.push(...(await runSequenceChecks(ctx)));
      // In a state the explorer reached by choosing another language, judged against that language.
      findings.push(...(await checkSwitchedState(ctx, await runLanguageChecks(ctx))));
      // Read before any probe changes the page; pressed with the probes below.
      const switcher = phases.buttons ? await findLanguageSwitcher(ctx, config) : null;
      if (phases.titles) findings.push(...(await runPageTitleChecks(ctx)));
      findings.push(...(await runVirtualChecks(ctx, config)));
      // Crops for the reading-order findings, taken before any probe changes the page so the
      // item boxes still match the screen.
      await addOrderScreenshots(ctx, findings);
      // Crops of the images whose alt text describes nothing (#191), for the same reason.
      await addImageScreenshots(ctx, findings);

      const screenReader = await loadGuidepup(config.guidepup, ctx.log);
      if (screenReader) {
        // A real screen reader can only raise confidence on what the checks above found. The
        // probe findings (state and status) are checked by pressing their controls, after the probes.
        try {
          const log = await readAloud(screenReader, ctx.page, config.guidepupMaxStops);
          const confirmed = confirmFindings(findings, log, screenReader.name);
          findings.splice(0, findings.length, ...confirmed);
          ctx.log.info(
            `engine-at: ${screenReader.name} read ${log.length} phrase(s) on ${ctx.url} and confirmed ${confirmed.filter((f) => f.evidence.data?.['confirmedBy']).length} finding(s)`,
          );
        } catch (err) {
          ctx.log.warn(`engine-at: ${screenReader.name} could not read ${ctx.url}: ${String(err)}`);
        }
      }

      if (phases.buttons || phases.forms || phases.replay) {
        const prober = new Prober(ctx, config);
        await prober.install();
        // What canvases drew can only be read in a load the recorder watched.
        if (phases.buttons)
          findings.push(...(await probeCanvasText(prober, alternatives.canvases)));
        if (phases.buttons) findings.push(...(await prober.probeButtons()));
        if (phases.buttons && !prober.outOfTime())
          findings.push(...(await probeToggles(prober, config.probeButtons > 0)));
        if (phases.forms && !prober.outOfTime()) findings.push(...(await prober.probeForms()));
        if (phases.replay) findings.push(...(await prober.probeReplay()));
        if (phases.buttons && !prober.outOfTime())
          findings.push(...(await prober.probeInteractions()));
        // Split code boxes that ignore a pasted code, and sign-in codes that can't be copied.
        if (phases.buttons && !prober.outOfTime()) findings.push(...(await probeSignIn(prober)));
        if (phases.buttons && !prober.outOfTime())
          findings.push(...(await probeTransientMessages(prober, config)));
        if (phases.buttons && !prober.outOfTime()) findings.push(...(await prober.probeFields()));
        // Status messages the page's own timers show after load, with no action (4.1.3).
        if (phases.buttons && !prober.outOfTime())
          findings.push(...(await probeTimedMessages(prober, config)));
        if (switcher && !prober.outOfTime())
          findings.push(...(await probeLanguageSwitcher(prober, switcher, findings)));
        if (screenReader && phases.buttons) {
          // The real reader presses the controls of state and status findings and listens: it
          // raises confidence, or records a contradiction that turns a `likely` finding into a
          // `needs-review` question; it never raises a tier (ADR 0015, Amendment 1).
          const count = (list: readonly Finding[], key: string) =>
            list.filter((f) => f.evidence.data?.[key] === screenReader.name).length;
          const before = count(findings, 'confirmedBy');
          try {
            const checked = await confirmWithReaderActions(
              screenReader,
              ctx.page,
              findings,
              () => prober.fresh(false),
              ctx.log,
            );
            findings.splice(0, findings.length, ...checked);
            ctx.log.info(
              `engine-at: ${screenReader.name} pressed controls on ${ctx.url}: confirmed ${count(checked, 'confirmedBy') - before}, contradicted ${count(checked, 'contradictedBy')} finding(s)`,
            );
          } catch (err) {
            ctx.log.warn(
              `engine-at: ${screenReader.name} could not press controls on ${ctx.url}: ${String(err)}`,
            );
          }
        }
        if (findings.some((f) => f.tier === 'violation')) {
          await prober.fresh().catch(() => undefined);
          await addScreenshots(ctx, findings);
        }
      } else {
        await addScreenshots(ctx, findings);
      }
      return findings;
    },
  };
}

async function addScreenshots(ctx: PageContext, findings: Finding[]): Promise<void> {
  let shots = 0;
  for (const f of findings) {
    if (f.tier !== 'violation' || shots >= MAX_SCREENSHOTS) continue;
    const shot = await captureElement(ctx, f.target.selector, f.ruleId.replace('/', '-'));
    if (shot) {
      f.evidence.screenshot = shot;
      shots++;
    }
  }
}
