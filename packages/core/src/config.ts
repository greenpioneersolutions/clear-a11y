import { z } from 'zod';
import { AnalyticsConfigSchema } from './analytics.js';
import { ColorSchemeSchema, DEFAULT_COLOR_SCHEMES } from './color-scheme.js';
import { TierSchema } from './finding.js';
import { FixConfigSchema } from './fix.js';
import { DEFAULT_FLOW_SECRETS_FILE } from './flow-credentials.js';
import { FLOW_LIMITS } from './flow.js';
import { TicketsConfigSchema } from './tickets.js';

export const ViewportSchema = z.object({
  name: z.string().describe('A name for the viewport, shown in findings ("desktop", "mobile").'),
  width: z.number().int().positive().describe('Width in CSS pixels.'),
  height: z.number().int().positive().describe('Height in CSS pixels.'),
});
export type Viewport = z.infer<typeof ViewportSchema>;

/**
 * Why `value` can't be used in `flows.allowOrigins`, or undefined when it can: an http:// or
 * https:// origin (scheme, host and optional port; a trailing `/` is allowed), with no path,
 * query, user name or wildcard.
 */
export function flowOriginProblem(value: string): string | undefined {
  const problem = 'must be an http:// or https:// origin, such as https://login.example.com';
  if (value.length > 2048 || value.includes('*')) return problem;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return problem;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return problem;
  if (url.username !== '' || url.password !== '') return problem;
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    return `${problem} (no path, query or #fragment)`;
  }
  if (value.includes('?') || value.includes('#')) return `${problem} (no path, query or #fragment)`;
  return undefined;
}

export const DEFAULT_VIEWPORTS: Viewport[] = [{ name: 'desktop', width: 1280, height: 800 }];

export const AI_PROVIDERS = [
  'none',
  'mock',
  'anthropic',
  'openai',
  'bedrock',
  'vertex',
  'azure',
  'ollama',
  'cli',
] as const;
export const AiProviderSchema = z.enum(AI_PROVIDERS);
export type AiProviderName = z.infer<typeof AiProviderSchema>;

/** Per-engine options. Each engine validates its own section, so engines can add options without changing core. */
const looseSection = (description: string) =>
  z.record(z.string(), z.unknown()).default({}).describe(description);

const engineToggles = z
  .object({
    static: z.boolean().default(true).describe('axe-core rules (the static layer).'),
    states: z
      .boolean()
      .default(true)
      .describe(
        'Opens menus, dialogs, accordions and form error states so every engine also tests them.',
      ),
    keyboard: z
      .boolean()
      .default(true)
      .describe('Walks the page with the Tab key: focus order, focus visible, traps, skip links.'),
    visual: z
      .boolean()
      .default(true)
      .describe(
        'Reflow at 320 px, text resize and spacing, real-pixel contrast, target size, hover content.',
      ),
    at: z
      .boolean()
      .default(true)
      .describe('The accessibility tree: names, roles, states, labels, errors and announcements.'),
    widgets: z
      .boolean()
      .default(true)
      .describe(
        'Keyboard contracts of ARIA widgets: tabs, menus, comboboxes, listboxes, grids, dialogs, disclosures, sliders, radio groups and tree views.',
      ),
    voice: z
      .boolean()
      .default(true)
      .describe(
        'Voice control: says "click <visible label>" for every control and checks what "show numbers" can reach, like Dragon, Voice Control and Voice Access.',
      ),
    pdf: z
      .boolean()
      .default(false)
      .describe(
        'Validates PDFs linked from scanned pages (and PDFs in repo scans) with veraPDF. Off by default: it needs veraPDF and Java installed. See PDF checks.',
      ),
    ocr: z
      .boolean()
      .default(false)
      .describe(
        'Reads the words in images with offline OCR (tesseract.js) and asks about images whose text is missing from their alt text. Off by default: it needs the optional @clear-a11y/engine-ocr package installed. See OCR checks.',
      ),
  })
  .prefault({})
  .describe('Turn individual engines on or off. All are on by default, except `pdf` and `ocr`.');

/**
 * The config file. Every field carries a `.describe()` text: it is the user-facing description in
 * the generated configuration reference (and in `z.toJSONSchema(ConfigSchema)`).
 */
export const ConfigSchema = z.object({
  targets: z
    .array(z.string())
    .default([])
    .describe(
      'URLs to scan, in addition to the ones on the command line. Clear A11Y never scans anything you did not list (plus same-origin links when crawling is on).',
    ),
  crawl: z
    .object({
      enabled: z
        .boolean()
        .default(false)
        .describe('Also scan same-origin pages linked from the targets. Same as `--crawl`.'),
      maxPages: z
        .number()
        .int()
        .positive()
        .default(20)
        .describe('Stop after this many pages. Same as `--max-pages`.'),
      sameOrigin: z
        .boolean()
        .default(true)
        .describe('Only follow links to the same origin as the target.'),
      include: z
        .array(z.string())
        .default([])
        .describe('Only follow links whose URL matches one of these patterns.'),
      exclude: z
        .array(z.string())
        .default([])
        .describe('Never follow links whose URL matches one of these patterns.'),
      sitemap: z
        .boolean()
        .default(false)
        .describe(
          "Also start from the pages in the targets' sitemaps (the `Sitemap:` lines of robots.txt, else `/sitemap.xml`). Same-origin sitemaps and pages only; include and exclude still apply.",
        ),
      robots: z
        .boolean()
        .default(false)
        .describe(
          'Skip discovered pages that robots.txt disallows for the `clear-a11y` agent. The targets you list are always scanned. Off by default because staging sites often disallow every crawler.',
        ),
    })
    .prefault({})
    .describe('Following links from the targets. Off by default.'),
  viewports: z
    .array(ViewportSchema)
    .min(1)
    .default(DEFAULT_VIEWPORTS)
    .describe(
      'Screen sizes to scan each page at. Every page and state is scanned once per viewport. Same as `--viewport`.',
    ),
  colorSchemes: z
    .array(ColorSchemeSchema)
    .min(1)
    .refine((schemes) => schemes.includes('light'), {
      message:
        'must include "light": every scan runs in the light scheme, and "dark" adds a second pass',
    })
    .default(DEFAULT_COLOR_SCHEMES)
    .describe(
      'Colour schemes to scan in (`prefers-color-scheme`). The default `["light"]` scans as the browser loads the page. `["light", "dark"]` loads each page again at each viewport with the dark scheme emulated and runs the checks where the scheme changes what people see: text and non-text contrast, links told apart by colour only, and focus visible (axe-core, engine-visual and engine-keyboard). Their findings have the page state `color-scheme:dark`. Opened states, recorded flows and the other engines stay light only. Same as `--color-scheme`.',
    ),
  engines: engineToggles,
  ai: z
    .looseObject({
      provider: AiProviderSchema.default('none').describe(
        'Which model to use. The default `none` means no page content ever leaves your machine. Bring your own API key, cloud credentials or local model, or use an AI command-line tool you are already logged into (`cli`). A claude.ai subscription login is never used.',
      ),
      model: z
        .string()
        .optional()
        .describe(
          'Model name for the provider, for example a Claude or GPT model, or an Ollama model tag.',
        ),
      apiKeyEnv: z
        .string()
        .optional()
        .describe(
          'Name of the environment variable that holds the API key. Keys are never stored in the config file.',
        ),
      cli: z
        .enum(['copilot', 'claude', 'codex'])
        .optional()
        .describe(
          'With provider `cli`: the command-line tool to run: `copilot` (GitHub Copilot CLI), `claude` (Claude Code, API key or cloud credentials only) or `codex` (OpenAI Codex, API key only). Same as `--ai`.',
        ),
      cliCommand: z
        .string()
        .optional()
        .describe(
          "With provider `cli`: the command to run, when it isn't on your PATH under its usual name.",
        ),
      baseUrl: z
        .string()
        .optional()
        .describe(
          'Custom endpoint, for example a local Ollama server or an Azure OpenAI resource.',
        ),
      judges: z
        .array(z.string())
        .default([])
        .describe('Which AI judges to run. Empty runs every judge.'),
      region: z.string().optional().describe('Cloud region (Amazon Bedrock, Google Vertex AI).'),
      project: z.string().optional().describe('Cloud project (Google Vertex AI).'),
      recommend: z
        .boolean()
        .default(false)
        .describe(
          'Ask the AI judges for a recommended alt text, label or message on each failing element, marked as AI-generated in every report. Off: verdict and a short reason only. Never changes a tier. Same as `--recommend`.',
        ),
    })
    .prefault({})
    .describe(
      'Optional AI judges for judgment calls. See AI providers. AI findings are never `violation`s.',
    ),
  static: looseSection('Options for the static engine. Each engine checks its own options.'),
  keyboard: looseSection('Options for the keyboard engine.'),
  states: looseSection('Options for the state explorer.'),
  visual: looseSection('Options for the visual engine.'),
  widgets: looseSection('Options for the widget engine.'),
  voice: looseSection('Options for the voice control engine.'),
  repo: looseSection('Options for repo scanning (listed below).'),
  personas: looseSection('Persona tasks to run. See Persona agents.'),
  at: z
    .looseObject({
      guidepup: z
        .boolean()
        .default(false)
        .describe(
          'Confirm virtual-screen-reader findings with a real screen reader (VoiceOver on macOS, NVDA on Windows) through Guidepup. It only raises confidence on existing findings and never adds one. Opt-in, needs @guidepup/guidepup and a headed browser in a desktop session (CLI scans run headless, so they cannot use it yet), and is never required in CI.',
        ),
      virtualScreenReader: z
        .boolean()
        .default(true)
        .describe(
          "Read each page with Guidepup's Virtual Screen Reader (offline, in the page) and check reading order, heading and landmark navigation and repeated announcements. Its findings are never `violation`s.",
        ),
    })
    .prefault({})
    .describe('Options for the accessibility-tree engine.'),
  pdf: z
    .object({
      verapdf: z
        .string()
        .optional()
        .describe(
          'Path to the veraPDF command. Default: `verapdf` on the PATH. When it is missing, PDF checks are skipped with a one-line message and the scan carries on.',
        ),
      profile: z
        .string()
        .optional()
        .describe(
          "A veraPDF validation profile file to use instead of veraPDF's built-in PDF/UA-1 profile, for example the experimental WCAG 2.2 machine profile from the veraPDF-validation-profiles repository.",
        ),
      sameOrigin: z
        .boolean()
        .default(true)
        .describe(
          'Only download PDFs from the same origin as the page that links to them. Downloads go through the browser, so the egress guard and your login apply.',
        ),
      maxDocuments: z
        .number()
        .int()
        .positive()
        .default(20)
        .describe('Upper limit on PDFs validated per scan.'),
      maxBytes: z
        .number()
        .int()
        .positive()
        .default(25_000_000)
        .describe('PDFs larger than this (in bytes) are skipped.'),
      timeoutMs: z
        .number()
        .int()
        .positive()
        .default(120_000)
        .describe('Time limit for one veraPDF run, in milliseconds.'),
    })
    .prefault({})
    .describe('Options for PDF checks (`engines.pdf`).'),
  native: z
    .object({
      appId: z
        .string()
        .optional()
        .describe(
          'The app to scan: its Android package name or iOS bundle id, e.g. `com.example.shop`. Required for app scans (`clear-a11y scan app://<appId>`). Findings are reported on `app://<appId>/<screen>`.',
        ),
      app: z
        .string()
        .optional()
        .describe(
          'App build to install before scanning: `.apk` or `.aab` (Android), `.app` (iOS simulator) or `.ipa`. Omit when the app is already installed.',
        ),
      platform: z
        .enum(['android', 'ios'])
        .optional()
        .describe('`android` or `ios`. Default: from the `app` file extension.'),
      appiumUrl: z
        .string()
        .default('http://127.0.0.1:4723')
        .describe(
          'Appium server to drive the emulator, simulator or device. Appium is not bundled: install it with its `uiautomator2` (Android) or `xcuitest` (iOS) driver. When it does not answer, the app scan stops with a one-line message.',
        ),
      device: z
        .string()
        .optional()
        .describe(
          'Emulator, simulator or device name (Appium `deviceName`). Default: the one Appium picks.',
        ),
      screens: z
        .array(z.string())
        .default([])
        .describe(
          "Deep links to scan, one per screen, e.g. `myapp://settings`. Empty: scan the screen shown after launch. The screen name is the link's last path segment.",
        ),
      fontScales: z
        .array(z.number().gt(1).max(4))
        .default([2])
        .describe(
          'Larger text sizes to re-check each screen at (1.4.4 Resize text): 2 means 200%. Empty: skip.',
        ),
      orientation: z
        .boolean()
        .default(true)
        .describe(
          'Rotate each screen to landscape to check it is not locked to portrait (1.3.4 Orientation).',
        ),
      keyboard: z
        .boolean()
        .default(false)
        .describe(
          'Android only: walk each screen with an external keyboard (Tab) to check every control is reachable, focus is visible, focus order and keyboard traps.',
        ),
      maxTabStops: z
        .number()
        .int()
        .positive()
        .default(60)
        .describe(
          'Upper limit on Tab presses per screen for `native.keyboard`. A walk that uses every press is reported as a cap for the keyboard rules: the app run becomes partial and the screen loses its page hash. Raise it to trade that back, at one device round trip per press.',
        ),
      audit: z
        .boolean()
        .default(true)
        .describe(
          "iOS only: also run Xcode's accessibility audit (`performAccessibilityAudit`) as a second opinion. Its findings are never `violation`s.",
        ),
      screenReader: z
        .boolean()
        .default(false)
        .describe(
          'Android only, opt-in: swipe through each screen with TalkBack and use what it says to confirm findings. Needs TalkBack on the emulator. Never adds or removes findings.',
        ),
      explore: z
        .object({
          enabled: z
            .boolean()
            .default(false)
            .describe(
              'Tap each control on a scanned screen once and scan new screens it opens, within the limits below. Never types text.',
            ),
          maxScreens: z
            .number()
            .int()
            .positive()
            .default(10)
            .describe('Upper limit on new screens found by exploring, per scanned screen.'),
          maxTaps: z
            .number()
            .int()
            .positive()
            .default(30)
            .describe('Upper limit on taps while exploring, per scanned screen.'),
        })
        .prefault({})
        .describe('Bounded exploration of screens reached by tapping (off by default).'),
      sourceRoot: z
        .string()
        .optional()
        .describe(
          'React Native source folder: findings on elements with a `testID` get the file and line that sets it.',
        ),
      timeoutMs: z
        .number()
        .int()
        .positive()
        .default(120_000)
        .describe('Time limit for one screen (all its captures), in milliseconds.'),
    })
    .prefault({})
    .describe('Options for native app scans (`clear-a11y scan app://<appId>`).'),
  auth: z
    .object({
      storageState: z
        .string()
        .optional()
        .describe(
          'Path to a Playwright storage-state file with a logged-in session. Never commit this file.',
        ),
    })
    .prefault({})
    .describe('Scanning pages behind a login.'),
  flows: z
    .object({
      files: z
        .array(z.string().min(1))
        .default([])
        .describe(
          'Recorded flow files (`*.flow.json`) to replay, scanning the page at each `scan` step. Only flows you list run; nothing searches a folder for them. Same as `--flow`. Paths are relative to the folder the scan runs in.',
        ),
      allowOrigins: z
        .array(
          z.string().superRefine((value, ctx) => {
            const problem = flowOriginProblem(value);
            if (problem) ctx.addIssue({ code: 'custom', message: problem });
          }),
        )
        .default([])
        .describe(
          "Extra origins a flow may visit, besides the origins of the run's targets, such as your company's sign-in page (`https://login.example.com`). Only your config can add them; a flow file can't.",
        ),
      secretsFile: z
        .string()
        .min(1)
        .default(DEFAULT_FLOW_SECRETS_FILE)
        .describe(
          'Local JSON file of names and values for `${secret:name}` placeholders in flows. It must be ignored by git and readable only by you.',
        ),
      maxReplaysPerScan: z
        .number()
        .int()
        .min(0)
        .max(FLOW_LIMITS.maxReplaysPerScan)
        .default(FLOW_LIMITS.defaultReplaysPerScan)
        .describe(
          `How many times a flow may be replayed from its start at each \`scan\` step and viewport, to give the engines that change the page (keyboard, visual, accessibility tree, then the state explorer, widgets and the runner's joined checks) a fresh copy of the step. From 0 to ${FLOW_LIMITS.maxReplaysPerScan}, default ${FLOW_LIMITS.defaultReplaysPerScan}. Each replay repeats the journey, including any sign-in, so raise it only for a test account; about 20 lets the state explorer and widgets run, about 45 covers a typical checkout step. Only your config can set it; a flow file can't.`,
        ),
    })
    .prefault({})
    .describe(
      'Recorded flows: journeys such as sign-in or checkout, replayed step by step. A flow never holds a password: it uses placeholders, and `auth.storageState`, when set, is where every flow starts.',
    ),
  output: z
    .object({
      dir: z.string().default('.clear-a11y').describe('Report folder. Same as `--out`.'),
      formats: z
        .array(z.enum(['json', 'sarif', 'html']))
        .default(['json'])
        .describe('Report formats to write. Same as `--format`.'),
      screenshots: z
        .boolean()
        .default(true)
        .describe('Capture screenshot crops as evidence. Same as `--no-screenshots` when false.'),
    })
    .prefault({})
    .describe('Where and how reports are written.'),
  index: z
    .object({
      enabled: z
        .boolean()
        .default(true)
        .describe(
          'Add one line to the scan index for each saved scan, so you can list what you scanned. Set to false to keep no index.',
        ),
      path: z
        .string()
        .default('.clear-a11y/index.jsonl')
        .describe(
          'Where the scan index file is, relative to the folder the scan runs in. It lists scanned URLs, so keep it out of version control.',
        ),
    })
    .prefault({})
    .describe(
      'The local scan index: a list of every saved scan in this project, kept on your machine.',
    ),
  analytics: AnalyticsConfigSchema,
  tickets: TicketsConfigSchema,
  fix: FixConfigSchema,
  failOn: TierSchema.default('violation').describe(
    'Lowest tier that makes the command exit with code 1. `violation` (the default) is safe for CI. Same as `--fail-on`.',
  ),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(30_000)
    .describe('Time limit for each page and state, in milliseconds.'),
});

export type ClearA11yConfig = z.infer<typeof ConfigSchema>;
export type ClearA11yConfigInput = z.input<typeof ConfigSchema>;

export function resolveConfig(input: ClearA11yConfigInput = {}): ClearA11yConfig {
  return ConfigSchema.parse(input);
}
