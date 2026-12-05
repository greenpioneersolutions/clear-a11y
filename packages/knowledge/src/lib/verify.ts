import { NOT_CONFORMANCE } from './sc.js';
import type { RuleEntry } from './types.js';

/** What to re-scan: a page (with its viewport and state) or a local repo. */
export type VerifyTarget =
  { kind: 'url'; url: string; viewport?: string; state?: string } | { kind: 'repo'; path: string };

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface VerifyPlan {
  /** The MCP call that re-runs the check, or null when the MCP server can't run it (AI, personas). */
  rescan: ToolCall | null;
  /** Then filter the new scan to this rule (scanId comes from the re-scan result). */
  thenFilter: ToolCall | null;
  /** The same re-scan from a terminal. */
  cli: string;
  /** Ordered steps, including a manual check for what automation can't see. */
  steps: string[];
  /** What a clean re-scan means (and doesn't). */
  note: string;
}

/** Engine keys the MCP server's scan_url accepts (it never runs AI judges or personas). */
const MCP_ENGINES = new Set(['static', 'keyboard', 'states', 'visual', 'at', 'widgets']);

/** A manual check per layer, for what a re-scan can't confirm on its own. */
const MANUAL_CHECK: Record<string, string> = {
  static:
    'Read the linked axe-core rule page for what the check needs, and confirm the fix holds on every page that shares the component.',
  keyboard:
    'Put the mouse aside and use Tab, Shift+Tab, Enter, Space and Escape through the changed area: focus should stay visible, move in a logical order and never get stuck.',
  states:
    'Open the state the finding names (menu, dialog, accordion, form error) and check the fix there, not only on the page as it loads.',
  visual:
    'Check the page at 320 CSS px wide (or 400% zoom), with larger text spacing and in the state the finding names, and look at what moved or got cut off.',
  at: "Check the element's accessible name, role and state in the browser's accessibility tree (DevTools > Accessibility), and with a screen reader if you can.",
  widgets:
    'Operate the widget with the keys of its keyboard contract (aria_pattern) and confirm focus and ARIA state follow each key.',
  ai: "AI judges answer a judgment call: decide the finding's question from its evidence yourself. AI findings are likely or needs-review, never violation.",
  persona:
    'Do the task the way the persona does (keyboard only, or with a screen reader) from start to finish.',
  repo: 'Lint sees source only. Also scan the running page with scan_url for keyboard, states, reflow and contrast.',
};

/** Single-quotes a value for POSIX shells. */
export const shellQuote = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

/**
 * How to verify a fix for `ruleId`: the re-scan (MCP and CLI), filtering to the rule, and a manual
 * check. Without a target the commands use placeholders.
 */
export function verifyPlan(
  rule: RuleEntry | undefined,
  ruleId: string,
  target?: VerifyTarget,
): VerifyPlan {
  const layer = rule?.layer ?? ruleId.split('/')[0] ?? '';
  const engineKey = rule ? rule.engineKey : layer === 'repo' ? null : layer;
  const repo = layer === 'repo' || target?.kind === 'repo';
  const steps: string[] = [];
  let rescan: ToolCall | null = null;
  let cli: string;

  if (repo) {
    const path = target?.kind === 'repo' ? target.path : '<repo path>';
    rescan = { tool: 'scan_repo', args: { path } };
    cli = `clear-a11y scan ${shellQuote(path)}`;
    steps.push(`Re-scan the repo: scan_repo { path: ${JSON.stringify(path)} } (CLI: ${cli}).`);
  } else {
    const url = target?.kind === 'url' ? target.url : '<page url>';
    const viewport =
      target?.kind === 'url' && target.viewport && target.viewport !== 'desktop'
        ? target.viewport
        : undefined;
    const viewportFlag = viewport ? ` --viewport ${shellQuote(viewport)}` : '';
    if (engineKey && MCP_ENGINES.has(engineKey)) {
      rescan = {
        tool: 'scan_url',
        args: { url, engines: [engineKey], ...(viewport ? { viewports: [viewport] } : {}) },
      };
      cli = `clear-a11y scan ${shellQuote(url)} --engines ${engineKey}${viewportFlag}`;
      steps.push(
        `Re-scan the page with the ${engineKey} engine: scan_url ${JSON.stringify(rescan.args)} (CLI: ${cli}).`,
      );
    } else {
      // AI judges and personas need a provider or a personas file: only the CLI can re-run them.
      const key = engineKey ?? layer;
      cli = `clear-a11y scan ${shellQuote(url)} --engines ${key}${viewportFlag} --config clear-a11y.json`;
      steps.push(
        `The MCP server can't re-run ${key === 'ai' ? 'AI judges' : 'persona agents'} (it never calls a model). Re-run from a terminal with a provider configured in clear-a11y.json: ${cli}.`,
      );
    }
    if (target?.kind === 'url' && target.state && target.state !== 'default')
      steps.push(
        `The barrier is in the "${target.state}" state. Keep state exploration on (states: true, the default) so the re-scan opens it again.`,
      );
  }
  const thenFilter = rescan
    ? { tool: 'get_findings', args: { scanId: '<scanId from the re-scan>', ruleId } }
    : null;
  if (thenFilter)
    steps.push(
      `Check that no ${ruleId} finding remains for the same element: get_findings { scanId, ruleId: "${ruleId}" }.`,
    );
  const manual = MANUAL_CHECK[layer];
  if (manual) steps.push(manual);
  return { rescan, thenFilter, cli, steps, note: NOT_CONFORMANCE };
}
