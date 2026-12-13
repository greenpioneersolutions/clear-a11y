import { NOT_CONFORMANCE } from './sc.js';
import type { RuleEntry } from './types.js';

/**
 * What to re-scan: a page (with its viewport and state), a local repo, or a native app screen
 * (`screen` is the name in the finding's `app://<appId>/<screen>` URL; `state` is a state reached
 * by exploring, such as "tap:id=open_menu").
 */
export type VerifyTarget =
  | { kind: 'url'; url: string; viewport?: string; state?: string }
  | { kind: 'repo'; path: string }
  | {
      kind: 'app';
      appId: string;
      screen?: string;
      platform?: 'android' | 'ios';
      state?: string;
    };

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

/** AI judges that run on native app screens (an app scan with an AI provider configured). */
const NATIVE_AI_RULES = new Set(['ai/native-label-quality']);

/** Native rules found by the external-keyboard walk: the re-scan needs `keyboard: true`. */
const NATIVE_KEYBOARD_RULES = new Set([
  'native/keyboard-unreachable',
  'native/keyboard-trap',
  'native/focus-order',
  'native/focus-visible',
]);

/**
 * The screen name an app scan gives the launch screen (no deep link opens it). The runner
 * reserves it (`screensFromConfig`), so a deep-linked screen is never named this.
 */
const LAUNCH_SCREEN = 'launch';

/** True for rules that check native app screens: the native layer and the native AI judges. */
export const isNativeRule = (layer: string, ruleId: string): boolean =>
  layer === 'native' || ruleId.startsWith('native/') || NATIVE_AI_RULES.has(ruleId);

/**
 * The app and screen of a native finding's page URL (`app://<appId>/<screen>`), or undefined
 * when the URL is not an app URL or names no app.
 */
export function appTargetOfUrl(url: string): { appId: string; screen?: string } | undefined {
  const match = /^app:\/\/([^/?#]+)(?:\/([^?#]*))?/i.exec(url);
  const appId = match?.[1];
  if (!appId) return undefined;
  const raw = match?.[2] ?? '';
  let screen: string;
  try {
    screen = decodeURIComponent(raw);
  } catch {
    screen = raw;
  }
  return screen ? { appId, screen } : { appId };
}

/** A manual check per layer, for what a re-scan can't confirm on its own. */
const MANUAL_CHECK: Record<string, string> = {
  static:
    'Read the linked axe-core rule page on Deque University for what the check needs, and confirm the fix holds on every page that shares the component.',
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
  native:
    'Check the screen on a device or emulator yourself: move through it with TalkBack (Android) or VoiceOver (iOS), set the largest text size, turn the device to landscape, and use it with an external keyboard (Tab, arrow keys, Enter).',
};

/** The static layer's manual check for an axe rule that has a page of ours. */
const staticPageCheck = (url: string) =>
  `Read the rule page (${url}) for what the check needs and the correct pattern, and confirm the fix holds on every page that shares the component.`;

/** Single-quotes a value for POSIX shells. */
export const shellQuote = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

type AppTarget = Extract<VerifyTarget, { kind: 'app' }>;

/**
 * The app re-scan for a native rule: scan_app with the same app, platform and screen (a deep link
 * placeholder, since the finding only records the screen's name), plus `keyboard: true` for
 * keyboard-walk rules and `explore: true` for screens reached by exploring. Native AI judges need
 * a model provider, so only the CLI can re-run them.
 */
function appRescan(
  ruleId: string,
  target: AppTarget | undefined,
): { rescan: ToolCall | null; cli: string; steps: string[] } {
  const appId = target?.appId ?? '<app id>';
  const screen = target?.screen;
  // The launch screen needs no deep link: a scan without screens opens it.
  const screens =
    screen === LAUNCH_SCREEN
      ? []
      : [screen ? `<deep link that opens ${screen}>` : '<deep link that opens the screen>'];
  const platform = target?.platform;
  const keyboard = NATIVE_KEYBOARD_RULES.has(ruleId);
  const explore = Boolean(target?.state && target.state !== 'default');
  const ai = NATIVE_AI_RULES.has(ruleId);
  const args: Record<string, unknown> = {
    appId,
    ...(platform ? { platform } : {}),
    ...(screens.length ? { screens } : {}),
    ...(keyboard ? { keyboard: true } : {}),
    ...(explore ? { explore: true } : {}),
  };
  const cli = [
    `clear-a11y scan ${shellQuote(`app://${appId}`)}`,
    ...(platform ? [`--platform ${platform}`] : []),
    ...screens.map((link) => `--screen ${shellQuote(link)}`),
    ...(keyboard ? ['--keyboard'] : []),
    ...(explore ? ['--explore'] : []),
    ...(ai ? ['--config clear-a11y.json'] : []),
  ].join(' ');
  const steps = [
    'Rebuild the app with the fix and install it on the device (or pass the new build as app, CLI --app), so the re-scan sees the changed code.',
  ];
  const rescan: ToolCall | null = ai ? null : { tool: 'scan_app', args };
  if (rescan)
    steps.push(
      `Re-scan the app: scan_app ${JSON.stringify(args)} (CLI: ${cli}).${screens.length ? ' Replace the deep link placeholder with the link you scanned before.' : ''}`,
    );
  else
    steps.push(
      `The MCP server can't re-run AI judges (it never calls a model), and scan_app runs only the deterministic native checks. Re-run from a terminal with a provider configured in clear-a11y.json: ${cli}.${screens.length ? ' Replace the deep link placeholder with the link you scanned before.' : ''}`,
    );
  if (!platform)
    steps.push(
      'Pass the same platform ("android" or "ios", CLI --platform) or app build as the first scan, and use the same device and Appium server.',
    );
  if (keyboard)
    steps.push(
      'This rule comes from the external-keyboard walk, which runs on Android only: keep keyboard: true (CLI --keyboard).',
    );
  if (explore)
    steps.push(
      'The barrier is on a screen reached by exploring (location.page.state names the control that was tapped). Keep explore: true (CLI --explore) so the re-scan reaches it again.',
    );
  return { rescan, cli, steps };
}

/**
 * How to verify a fix for `ruleId`: the re-scan (MCP and CLI), filtering to the rule, and a manual
 * check. Without a target the commands use placeholders. Native rules and app targets re-scan the
 * app with scan_app.
 */
export function verifyPlan(
  rule: RuleEntry | undefined,
  ruleId: string,
  target?: VerifyTarget,
): VerifyPlan {
  const layer = rule?.layer ?? ruleId.split('/')[0] ?? '';
  const engineKey = rule ? rule.engineKey : layer === 'repo' ? null : layer;
  const repo = layer === 'repo' || target?.kind === 'repo';
  const app = !repo && (target?.kind === 'app' || isNativeRule(layer, ruleId));
  const steps: string[] = [];
  let rescan: ToolCall | null = null;
  let cli: string;

  if (app) {
    const plan = appRescan(ruleId, target?.kind === 'app' ? target : undefined);
    rescan = plan.rescan;
    cli = plan.cli;
    steps.push(...plan.steps);
  } else if (repo) {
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
  // App findings also get the device check (native AI judges get the AI note first).
  const manualKeys = app ? [...new Set([layer, 'native'])] : [layer];
  for (const key of manualKeys) {
    const manual =
      key === 'static' && rule?.source === 'axe' && !rule.doc.shared
        ? staticPageCheck(rule.doc.url)
        : MANUAL_CHECK[key];
    if (manual) steps.push(manual);
  }
  return { rescan, thenFilter, cli, steps, note: NOT_CONFORMANCE };
}
