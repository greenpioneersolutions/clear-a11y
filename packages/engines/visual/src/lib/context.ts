import { captureElement, padRect, takeScreenshot, type PageContext } from '@clear-a11y/browser';
import {
  compareTiers,
  createFinding,
  type Evidence,
  type Finding,
  type RuleMeta,
  type Tier,
} from '@clear-a11y/core';
import type { VisualConfig } from './config.js';
import type { Box } from './geometry.js';

export const ENGINE_NAME = 'engine-visual';

/** Screenshot crops per page are capped to keep scans fast. */
const MAX_SCREENSHOTS = 10;

const CONFIDENCE: Record<Tier, number> = { violation: 0.95, likely: 0.75, 'needs-review': 0.5 };

export interface EmitInput {
  selector: string;
  message: string;
  tier?: Tier;
  wcag?: string[];
  evidence?: Evidence;
  question?: string;
  /** A fix written for this finding; the rule's general fix otherwise. */
  fix?: string;
  confidence?: number;
  /** Take a screenshot crop of the selector now (while the page shows the problem). */
  screenshot?: boolean;
}

/** Shared state for one engine run: findings, config, time budget. */
export class VisualRun {
  readonly findings: Finding[] = [];
  private shots = 0;
  private cut = false;

  constructor(
    readonly ctx: PageContext,
    readonly config: VisualConfig,
    /** Epoch ms after which slow checks are skipped so the run finishes inside the runner timeout. */
    readonly deadline: number,
  ) {}

  timeLeft(): number {
    return this.deadline - Date.now();
  }

  /**
   * True when less than `needMs` is left before the deadline, so a check should stop before its
   * next item. Call it only when that item would really be worked on: the first time it says
   * stop, it tells the runner the page view was cut short (`ctx.reportIncomplete`, ADR 0026), at
   * most once per run (one page view).
   */
  outOfTime(needMs: number): boolean {
    if (this.timeLeft() >= needMs) return false;
    if (!this.cut) {
      this.cut = true;
      this.ctx.reportIncomplete?.('time-budget');
    }
    return true;
  }

  async emit(rule: RuleMeta, input: EmitInput): Promise<void> {
    const tier = input.tier ?? rule.tier;
    const evidence: Evidence = { ...input.evidence };
    if (input.screenshot && this.shots < MAX_SCREENSHOTS) {
      const shot = await captureElement(this.ctx, input.selector, rule.id.replace('/', '-'));
      if (shot) {
        evidence.screenshot = shot;
        this.shots++;
      }
    }
    const finding = createFinding({
      ruleId: rule.id,
      wcag: input.wcag ?? rule.wcag,
      tier,
      confidence: input.confidence ?? CONFIDENCE[tier],
      engine: ENGINE_NAME,
      page: { url: this.ctx.url, state: this.ctx.state, viewport: this.ctx.viewport.name },
      target: { selector: input.selector },
      evidence,
      message: input.message,
      fix: input.fix ?? rule.fix,
      ...(input.question ? { question: input.question } : {}),
    });
    // One finding per rule + target: keep the most severe.
    this.pushFinding(finding);
  }

  /**
   * Captures part of the viewport (viewport coordinates, padded by `pad` and cut to the viewport)
   * as PNG bytes, without saving it. It never scrolls or resizes the page, so hover content stays
   * open while it is taken. Undefined when the area is empty or the capture fails. With `evidence`
   * (the default) the capture gets the mask on a flow step that typed a value (ADR 0036, section
   * 4), and fails when the mask can't be computed. Pass `evidence: false` for a capture only
   * measured: the mask would change its pixels, and it is not stored on such a step. Pass
   * `animations: 'allow'` to capture a frame the caller paused an animation at (#188): Playwright's
   * `'disabled'` cancels infinite animations for the shot and restarts them.
   */
  async grabViewportArea(
    area: Box,
    pad = 16,
    evidence = true,
    animations: 'allow' | 'disabled' = 'disabled',
  ): Promise<{ png: Uint8Array; clip: Box } | undefined> {
    try {
      const size = await this.ctx.page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      const clip = padRect(area, pad, size);
      if (clip.width < 2 || clip.height < 2) return undefined;
      const options = { clip, animations, caret: 'initial' } as const;
      const png = evidence
        ? await takeScreenshot(this.ctx, options)
        : await this.ctx.page.screenshot(options);
      return { png, clip };
    } catch (err) {
      this.ctx.log.debug('screenshot failed', { error: String(err) });
      return undefined;
    }
  }

  /** True when screenshots are on and the per-page cap is not reached. */
  canSaveShot(): boolean {
    return this.ctx.config.output.screenshots && this.shots < MAX_SCREENSHOTS;
  }

  /** Saves a capture as evidence, within the per-page cap. Undefined when it can't be saved. */
  async saveShot(name: string, png: Uint8Array | undefined): Promise<string | undefined> {
    if (!png || !this.canSaveShot()) return undefined;
    try {
      const path = await this.ctx.artifacts.save(name, png);
      // '' from a sink that stores nothing (a flow step drops captures taken without the mask).
      if (!path) return undefined;
      this.shots++;
      return path;
    } catch (err) {
      this.ctx.log.debug('screenshot save failed', { name, error: String(err) });
      return undefined;
    }
  }

  /**
   * Adds a success criterion to this run's finding of `ruleId` on `selector`, with a sentence for
   * its message, when the same box fails a second criterion for the same reason. False when there
   * is no such finding.
   */
  alsoCite(ruleId: string, selector: string, sc: string, note: string): boolean {
    const f = this.findings.find((x) => x.ruleId === ruleId && x.target.selector === selector);
    if (!f) return false;
    if (!f.wcag.includes(sc)) {
      f.wcag = [...f.wcag, sc];
      f.message += note;
    }
    return true;
  }

  /**
   * Adds entries to `evidence.data` of this run's finding of `ruleId` on `selector`, such as a crop
   * taken after the finding was emitted. False when there is no such finding.
   */
  addEvidenceData(ruleId: string, selector: string, data: Record<string, unknown>): boolean {
    const f = this.findings.find((x) => x.ruleId === ruleId && x.target.selector === selector);
    if (!f) return false;
    f.evidence = { ...f.evidence, data: { ...f.evidence.data, ...data } };
    return true;
  }

  private pushFinding(finding: Finding): void {
    const i = this.findings.findIndex((f) => f.id === finding.id);
    const prev = this.findings[i];
    if (!prev) this.findings.push(finding);
    else if (compareTiers(finding.tier, prev.tier) < 0) this.findings[i] = finding;
  }
}

export const round = (n: number, digits = 2): number => Number(n.toFixed(digits));
