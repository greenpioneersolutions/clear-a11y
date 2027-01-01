import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createFinding, type Finding, type PageRef, type Tier } from '@clear-a11y/core';
import type { ScannerOptions } from '@clear-a11y/runner';
import { runAceInPage, type IbmRawResult } from './ibm-page.js';

/** An engine as the scanner takes it (`ScannerOptions.engines`). */
export type ScanEngine = NonNullable<ScannerOptions['engines']>[number];

/** The engine name IBM findings carry. */
export const IBM_ENGINE = 'ibm-equal-access';
/** IBM's default policy, the one its own tools check with. */
export const IBM_POLICY = 'IBM_Accessibility';
/** The npm package that holds the engine IBM's tools inject (Apache-2.0). */
export const IBM_PACKAGE = 'accessibility-checker-engine';

const WCAG_SC = /^[1-4]\.[0-9]{1,2}\.[0-9]{1,2}$/;

/**
 * Clear A11Y tier for an IBM result: a failed VIOLATION rule is a `violation`, a failed
 * RECOMMENDATION rule is `likely`, and what IBM asks a person to check (POTENTIAL and MANUAL) is
 * `needs-review`. Passes and INFORMATION results are left out (undefined).
 */
export function ibmTier(level: string, outcome: string): Tier | undefined {
  if (level !== 'VIOLATION' && level !== 'RECOMMENDATION') return undefined;
  if (outcome === 'FAIL') return level === 'VIOLATION' ? 'violation' : 'likely';
  if (outcome === 'POTENTIAL' || outcome === 'MANUAL') return 'needs-review';
  return undefined;
}

/** The text without its trailing full stops, question marks and exclamation marks (no regex). */
export function withoutEndPunctuation(text: string): string {
  let end = text.length;
  while (end > 0 && '.?!'.includes(text.charAt(end - 1))) end--;
  return text.slice(0, end);
}

const CONFIDENCE: Record<Tier, number> = { violation: 0.9, likely: 0.7, 'needs-review': 0.5 };
const RANK: Record<Tier, number> = { violation: 0, likely: 1, 'needs-review': 2 };

/**
 * Findings for the IBM results of one page view. The criteria are the WCAG success criteria of the
 * policy's checkpoints that list the rule (IBM's own mapping). One finding per rule and element:
 * when IBM reports both with different reasons, the most certain tier is kept.
 */
export function ibmFindings(results: readonly IbmRawResult[], page: PageRef): Finding[] {
  const byId = new Map<string, Finding>();
  for (const r of results) {
    const tier = ibmTier(r.level, r.outcome);
    if (!tier) continue;
    const text = r.message.trim() || `IBM rule ${r.ruleId} reported this element.`;
    const finding = createFinding({
      ruleId: `ibm/${r.ruleId}`,
      wcag: [...new Set(r.checkpoints.filter((c) => WCAG_SC.test(c)))],
      tier,
      confidence: CONFIDENCE[tier],
      engine: IBM_ENGINE,
      page,
      target: { selector: r.selector ?? r.xpath },
      evidence: {
        ...(r.snippet ? { html: r.snippet } : {}),
        data: { xpath: r.xpath, reasonId: r.reasonId, level: r.level, outcome: r.outcome },
      },
      message: `IBM Equal Access (${r.ruleId}): ${text}`,
      ...(tier === 'needs-review'
        ? {
            question: `IBM Equal Access asks a person to check this element: ${withoutEndPunctuation(text)}. Does the element have this problem?`,
          }
        : {}),
    });
    const kept = byId.get(finding.id);
    if (!kept || RANK[finding.tier] < RANK[kept.tier]) byId.set(finding.id, finding);
  }
  return [...byId.values()];
}

/** Where the IBM engine file is, or why the IBM adapter is skipped. */
export type IbmEngineLocation = { path: string } | { skipped: string };

/**
 * Finds `ace.js`: the path given with `--ibm-engine`, otherwise the `accessibility-checker-engine`
 * package when it is installed. It is not a dependency of the repo, so without either the adapter
 * is skipped with the reason (the run stays offline and needs nothing extra). A given path that
 * doesn't exist is an error, because the person asked for it.
 */
export function locateIbmEngine(
  explicit: string | undefined,
  resolvePackage: (id: string) => string = (id) => createRequire(import.meta.url).resolve(id),
): IbmEngineLocation {
  if (explicit) {
    const path = resolve(explicit);
    if (!existsSync(path)) throw new Error(`--ibm-engine: ${path} doesn't exist`);
    return { path };
  }
  try {
    return { path: resolvePackage(`${IBM_PACKAGE}/ace.js`) };
  } catch {
    return {
      skipped:
        `${IBM_PACKAGE} is not installed. It is not a dependency of the repo: install it ` +
        `(\`pnpm add -w -D ${IBM_PACKAGE}\`, without committing the change) or pass ` +
        '`--ibm-engine=<path to ace.js>` to add the IBM Equal Access row',
    };
  }
}

/**
 * The IBM Equal Access adapter as a scanner engine: adds `ace.js` to the page, runs IBM's checker
 * with its default policy on the document, and maps the results with `ibmFindings`. It reads only
 * the local engine file; the engine makes no network requests.
 */
export async function createIbmEngine(enginePath: string): Promise<ScanEngine> {
  const source = await readFile(enginePath, 'utf-8');
  return {
    name: IBM_ENGINE,
    // The script tag it adds is a change to the page.
    mutatesPage: true,
    async run(ctx) {
      await ctx.page.addScriptTag({ content: source });
      const results = await ctx.page.evaluate(runAceInPage, IBM_POLICY);
      return ibmFindings(results, { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name });
    },
  };
}
