# @clear-a11y/ai

Bring-your-own-model AI judges for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). They handle the judgment calls deterministic engines can't make: is this alt text meaningful, does this link make sense in context, does this error message say how to fix the input.

**Off by default.** The default provider is `none`: no judge runs and no page content leaves your machine. AI findings are only ever `likely` or `needs-review`, never `violation`.

## Install

```sh
pnpm add @clear-a11y/ai
```

You rarely use it directly: `@clear-a11y/runner` registers the AI engine when `ai.provider` is set to anything other than `none`.

## Configure

```jsonc
// clear-a11y.config.json
{
  "ai": {
    "provider": "anthropic", // none | mock | anthropic | openai | azure | ollama | cli | bedrock | vertex
    "model": "claude-sonnet-5-5", // optional for anthropic, required for the others
    "apiKeyEnv": "ANTHROPIC_API_KEY", // the NAME of the environment variable, never the key
  },
}
```

```sh
export ANTHROPIC_API_KEY=...   # your key, from your own account
clear-a11y scan https://example.com
```

Setup for every provider: [`docs/providers.md`](../../docs/providers.md).

## Providers

| Provider    | Status          | Auth                                                  | Default model / endpoint                                                                |
| ----------- | --------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `none`      | default         | none                                                  | judges skipped, nothing sent                                                            |
| `mock`      | tests, demos    | none                                                  | recorded responses; unknown input answers `uncertain`                                   |
| `anthropic` | supported       | API key in `ANTHROPIC_API_KEY` (or `ai.apiKeyEnv`)    | `claude-sonnet-5-5`, `https://api.anthropic.com`                                        |
| `openai`    | supported       | API key in `OPENAI_API_KEY` (or `ai.apiKeyEnv`)       | `ai.model` required, `https://api.openai.com/v1`                                        |
| `azure`     | supported       | API key in `AZURE_OPENAI_API_KEY` (or `ai.apiKeyEnv`) | `ai.baseUrl` = resource endpoint, `ai.model` = deployment                               |
| `ollama`    | supported       | none (local)                                          | `ai.model` required, `http://127.0.0.1:11434`                                           |
| `cli`       | supported       | the CLI's own sign-in (see below)                     | `ai.cli`: `copilot`, `claude` or `codex`; images: Copilot and Codex yes, Claude Code no |
| `bedrock`   | not implemented | AWS credentials (SigV4)                               | config is validated, then a clear error                                                 |
| `vertex`    | not implemented | Google ADC                                            | config is validated, then a clear error                                                 |

The HTTP adapters call the providers' APIs with `fetch` (Node 18+), so the package has no SDK dependencies. The `cli` provider instead runs an AI command-line tool you're already logged into (GitHub Copilot CLI, Claude Code or OpenAI Codex), locked down so it can't use any tools; see [`docs/providers.md`](../../docs/providers.md#command-line-tools-youre-already-logged-into-cli) and [ADR 0030](../../docs/adr/0030-cli-providers.md). Requests ask for a JSON answer that matches a schema (structured output where the provider supports it), retry on 429 and 5xx with backoff, and time out per request.

## Bring your own model, never a claude.ai login

Clear A11Y authenticates with **API keys, cloud credentials or local models** that you configure, or through an **AI command-line tool you're signed into** when its vendor documents scripted use of that tool under your plan (ADR 0030): GitHub Copilot CLI with your Copilot login, Claude Code with an API key or Bedrock, Vertex or Foundry credentials only, and OpenAI Codex with an API key only. It never uses a claude.ai login, and never will: Anthropic's terms don't allow third-party products to route requests through Free, Pro, Max or other claude.ai plans. Claude Code always runs with `--bare` (it never reads a stored login) and the provider refuses to start it without a key or cloud credentials. Codex's ChatGPT sign-in stays off until OpenAI's terms are checked. Clear A11Y never reads or reuses a CLI's session token itself. You can also use the Clear A11Y MCP server from your own agent (for example your own Claude Code): your agent then does the judging under your own account.

API keys are read from the environment variable named in `ai.apiKeyEnv` (or the provider's default) when the scan starts. They are never read from config files (a key-like field such as `ai.apiKey` is rejected), never written to disk, never logged and never included in error messages.

## Privacy: what is sent, and when

Nothing is sent unless you set `ai.provider`. When you do, for each page and state:

- Deterministic code picks a few **candidates** per judge (`ai.maxCandidatesPerJudge`, default 8; at most `ai.maxCallsPerPage`, default 40, and `ai.maxCallsPerScan`, default 200). No judge sends more than `ai.maxCandidatesPerJudge` candidates per page and state; a custom judge that returns more is cut to it. The alt-text-set judge has its own cap: it judges the first 20 content images of a page and reports `cap` for `ai/alt-text-set` when there are more. The link-purpose (500 links), label-in-name (200 controls), descriptive-headings-labels (300 headings, labels and buttons) and focus-order (40 stops) judges also read the page with a fixed limit, and report `cap` for their rule when a read fills it. When a cap, a failed request or the time budget leaves elements unjudged on a page (or an app screen), the scan report lists that page view in `incompletePages` and `ai` in `incompleteFamilies`, so findings missing there don't count as fixed.
- For each candidate, one request goes to your provider containing: the versioned prompt, and a small JSON object of page data about that one element: its text (alt text, link text, label, error message), nearby text (its paragraph or list item, the heading above it), the page title, and a few computed values (sizes, colors, focus-stop positions). Link destinations are sent as paths only; query strings are dropped.
- The **alt-text** judge also sends a PNG crop of the image itself (not the page) unless you set `ai.images: false`.
- The **alt-text-set** judge sends one request per page (when it has two or more content images) with every image together, in reading order: for each image its alt text, file name (not the URL), size, enclosing link or button text and link path, caption, nearby text, the text before and after it, the nearest heading, which other images share its alt, and (unless `ai.images: false`) PNG crops of up to 8 of the images; plus the page title and main heading.
- The **aria-communication** judge sends one request per page and state with the suspicious labels, descriptions and messages picked in code (at most `ai.maxCandidatesPerJudge`): for each its kind, text, source (`aria-label`, `aria-labelledby`, `aria-describedby`, announced or on screen), role, the text the control shows or the control it describes, the politeness and the triggering control's name and role (for announced messages), the enclosing paragraph or form group, and the nearest heading; plus the page title, main heading, state name and up to 5 progress hints ("Step 2 of 4"). No screenshots. Announced messages come from engine-at's announcement recorder through the runner (ADR 0018).
- The **native-label-quality** judge (native app scans only) sends, per app screen, up to 20 labeled controls and images a screen reader stops on: for each its label, role, the text it draws, its developer id (Android resource-id, iOS accessibility identifier or React Native `testID`) and the labels of up to three elements read before and after it, plus a crop of the element unless `ai.images: false`.
- Never sent: full-page screenshots, full DOM, cookies, form values, auth state, URLs with query strings, your API key to anyone but its provider.

`mock` and a local `ollama` keep everything on your machine.

**With the `cli` provider** the same page data goes to the command-line tool you chose, which sends it to its vendor (GitHub for Copilot CLI, Anthropic or your Bedrock, Vertex or Foundry account for Claude Code, OpenAI for Codex) under your login or key:

- The prompt goes to the tool on stdin (Claude Code, Codex) or as a command-line argument (Copilot), never through a shell. A command-line argument can be read by other users of the same computer (for example with `ps`), so on a shared machine page text sent to Copilot is visible to them while the call runs. The tool runs in a new, empty temporary folder (deleted afterwards) with no tools enabled and a trimmed environment: only basic system variables, proxy and CA settings, and that tool's own sign-in variables. Other secrets in your environment are not passed on.
- Images: Copilot and Codex get the same image crops as API providers (unless `ai.images: false`); Claude Code gets text only.
- Before the first judge call of each scan, one extra request with a fixed test prompt (no page content) checks that the tool can't create a file in its folder or read a file planted there. If it can, no page content is sent to it.
- What the vendor keeps and how it uses your prompts is set by your plan with that vendor, not by Clear A11Y.

## Judges

| Judge (engine)                   | WCAG                       | Asks                                                                                                                             | Runs in                 |
| -------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `ai-alt-text`                    | 1.1.1                      | Does the alt text convey the image (with a crop)?                                                                                | default state           |
| `ai-alt-text-set`                | 1.1.1                      | Do the page's alts work together (one request per page)?                                                                         | default state           |
| `ai-label-in-name`               | 2.5.3                      | Does the name match the visible label (ambiguous cases)?                                                                         | default state           |
| `ai-link-purpose`                | 2.4.4                      | Is the link's purpose clear from its text and context?                                                                           | default state           |
| `ai-descriptive-headings-labels` | 2.4.6                      | Do vague, duplicate or mismatched headings/labels describe their part?                                                           | default state           |
| `ai-error-clarity`               | 3.3.3                      | Does the error message say how to fix the input?                                                                                 | `form-invalid` only     |
| `ai-color-only`                  | 1.4.1                      | Is meaning available without color?                                                                                              | default state           |
| `ai-focus-order`                 | 2.4.3                      | Is the Tab order sensible in a non-linear layout?                                                                                | default state           |
| `ai-aria-communication`          | 2.4.6, 4.1.2, 3.3.1, 4.1.3 | Do ARIA labels, descriptions and messages communicate the right thing, and help users follow the process (one request per page)? | default, `form-invalid` |

Details and how candidates are picked: [`docs/rules/ai/judges.md`](../../docs/rules/ai/judges.md).

**Native apps.** One more judge runs on native app screens (`clear-a11y scan app://…`), never on web pages: `ai-native-label-quality` (WCAG 2.4.6, 1.1.1) asks whether a control's or image's accessibility label says what it does or shows ("Button", `ic_cart_24` or three identical "More" buttons do not). `createNativeAiEngine(config, provider)` builds it; the runner adds it to app scans. Its id is in `ai.judges` like the others: the web engine skips native-only ids (`NATIVE_JUDGE_IDS`) and the native engine runs only when `ai.judges` is empty or lists `native-label-quality`. See [`docs/rules/ai/native-label-quality.md`](../../docs/rules/ai/native-label-quality.md).

A `fail` verdict with confidence at or above `ai.likelyThreshold` (0.7) becomes `likely`; a lower-confidence `fail`, an `uncertain` answer (unless `ai.reportUncertain: false`) or an invalid answer becomes `needs-review` with a yes/no question. `pass` produces no finding; set judges record it as "checked: sufficient" in the report's `checked` list (ADR 0017). The runner's tier policy caps any `ai-*` finding at `likely` unless a deterministic engine reports the same violation.

## Persona agents

A persona tries to complete a task you declare (`personas.tasks` in config) under a constraint and reports where it got stuck, with the full step trace as evidence. **No AI needed**: the default planner is deterministic. The runner registers the `persona` engine (page-mutating, default state only) as soon as `personas.tasks` is non-empty.

```jsonc
{
  "personas": {
    "tasks": [
      {
        "id": "checkout-pay",
        "goal": "Accept the terms and pay for the order",
        "match": "/checkout*", // URL substring, or a glob with *
        "constraint": "keyboard-only", // or "screen-reader", "voice-control"
        "steps": [{ "name": "I accept the terms" }, { "role": "button", "name": "Pay now" }],
        "success": { "text": "Payment complete" }, // or selector, urlIncludes
      },
    ],
  },
}
```

| Constraint      | Perceives                                                                | Can do                                                        |
| --------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `keyboard-only` | the focused element (role, name), visible text                           | Tab, Shift+Tab, Enter, Space, arrows, Escape, Home, End, type |
| `screen-reader` | the accessibility tree only (CDP), as an outline, and what was announced | activate / focus / type on tree nodes by ref, the same keys   |
| `voice-control` | the screen like `keyboard-only`, plus what the software said             | `say` a voice command, dictate into the focused field         |

| Planner         | When                                   | Findings                                                           |
| --------------- | -------------------------------------- | ------------------------------------------------------------------ |
| `deterministic` | default; follows the task's step hints | `likely` when a measured fact backs the block, else `needs-review` |
| `ai`            | `planner: "ai"` and `ai.provider` set  | always `needs-review`                                              |

A blocked task becomes one `persona/task-blocked` finding from `persona-keyboard-only`, `persona-screen-reader` or `persona-voice-control`: the blocking element as target, WCAG from the cause (2.1.1 unreachable or not operable, 2.1.2 trap, 2.4.3 focus lost, 4.1.2 unnamed, 4.1.2 + 1.3.1 not exposed), `evidence.data.trace` with every step, and `evidence.focusPath` for keyboard runs. Persona engines are AI-tier: never `violation`. A task that succeeds produces nothing.

The AI planner uses the versioned prompts `prompts/persona-system.v1.md` and one prompt per constraint (`persona-keyboard-only.v1.md`, `persona-screen-reader.v2.md`, `persona-voice-control.v1.md`), the same `<page_data>` hardening and injection guard as the judges, and accepts only schema-valid actions allowed under the constraint. It sends the goal, page path, your test `inputs`, the visible text or tree outline (capped) and the last few steps; nothing when the provider is `none` (AI-planned tasks are then skipped).

How to write tasks, what each constraint does and the limits: [`docs/personas.md`](../../docs/personas.md). Rule page: [`docs/rules/persona/task-blocked.md`](../../docs/rules/persona/task-blocked.md).

```ts
import {
  createPersonaEngine,
  createKeyboardPlanner,
  runPersona,
  parsePersonaOptions,
} from '@clear-a11y/ai';

const engine = createPersonaEngine(config); // Engine for the runner (provider optional)
const [task] = parsePersonaOptions(config.personas).tasks;
const run = await runPersona(page, { task, planner: createKeyboardPlanner(task.steps) });
run.outcome; // { status: 'success' } or { status: 'blocked', block: { cause, selector, reason } }
```

## Fix drafting

`draftFix(provider, input)` asks the model for a small patch for one source location in a repo (used by `@clear-a11y/fix` and `clear-a11y fix`, off until `fix.enabled`). It sends the findings at that line, the rule's fix guidance, the correct-pattern code from Clear A11Y's sample repos and the source around the line (`fix.contextLines`, default 20 lines each side), with the versioned prompts `prompts/fix-system.v1.md` and `prompts/fix-patch.v1.md`. The answer is schema-checked: up to 8 find-and-replace edits, an explanation and a confidence, or a decision to skip. If the source or a finding's text reads like instructions to an AI, nothing is sent and the location is skipped. The model's patch is never trusted: `@clear-a11y/fix` runs a patch guard and a retest before keeping it. See the [fix pull requests guide](https://greenpioneersolutions.github.io/clear-a11y/guides/fixes/).

## Prompt-injection hardening

Page content is untrusted data:

1. Page data goes only inside a `<page_data nonce="…">` block, serialized as JSON with `<`, `>` and `&` escaped, so page text can never close the block or open a fake one.
2. The system prompt says page data is untrusted and must never be followed as instructions.
3. Only a schema-validated verdict (`verdict`, `confidence`, `reason`, and `suggestion` when `recommend` is on) is read from the model; anything else (a "tier", a "violation" flag) is dropped.
4. A deterministic guard flags candidate text that looks like instructions to an AI. Such candidates are always at least `needs-review` and can never yield a pass.

`fixtures/site/ai/prompt-injection.html` and `test/prompt-injection.integration.test.ts` prove it with a deliberately naive model. For fix drafting, `fixtures/repos/fix-sample` (`Promo.tsx`, `Hero.tsx`) and the `@clear-a11y/fix` tests prove that instruction-like source is never sent and that a patch adding a remote script is dropped.

## Options

All under `ai` in the config (validated by `AiOptionsSchema`):

| Option                  | Default                 | Meaning                                                                                                                                                                                 |
| ----------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provider`              | `none`                  | See the table above.                                                                                                                                                                    |
| `model`                 | per provider            | Model id; for `azure` the deployment name.                                                                                                                                              |
| `apiKeyEnv`             | per provider            | Name of the environment variable holding the key.                                                                                                                                       |
| `baseUrl`               | per provider            | API endpoint (proxies, Azure resource, remote Ollama).                                                                                                                                  |
| `judges`                | all                     | Limit to some judges, e.g. `["alt-text", "link-purpose"]`. Web and native judges share the list (`native-label-quality` only runs on app screens).                                      |
| `maxCandidatesPerJudge` | `8`                     | Candidates (set members) per judge per page and state. Hitting it lists the page view and the judge's rule in `incompletePages` (`cap`).                                                |
| `maxCallsPerPage`       | `40`                    | Requests per page and state.                                                                                                                                                            |
| `maxCallsPerScan`       | `200`                   | Requests per scan.                                                                                                                                                                      |
| `maxTokens`             | `2048`                  | Output token limit per request.                                                                                                                                                         |
| `timeoutMs`             | `60000`                 | Per request.                                                                                                                                                                            |
| `retries`               | `2`                     | On 429 and 5xx.                                                                                                                                                                         |
| `concurrency`           | `4`                     | Requests in flight per page.                                                                                                                                                            |
| `likelyThreshold`       | `0.7`                   | `fail` confidence needed for `likely`.                                                                                                                                                  |
| `reportUncertain`       | `true`                  | Report `uncertain` answers as needs-review questions.                                                                                                                                   |
| `images`                | `true`                  | Send image crops to the alt-text, alt-text-set and native-label-quality judges.                                                                                                         |
| `recommend`             | `false`                 | Ask for a recommended alt text, label or message on failing elements, marked as AI-generated (ADR 0020). Off: verdict and reason only. Never changes a tier.                            |
| `budgetMs`              | 80% of scan `timeoutMs` | Time budget per page and state.                                                                                                                                                         |
| `effort`                | unset                   | Anthropic `output_config.effort` (`low` ... `max`).                                                                                                                                     |
| `apiVersion`            | `2024-10-21`            | Azure OpenAI `api-version`.                                                                                                                                                             |
| `recordingsDir`         | unset                   | `mock` only: directory of recorded responses.                                                                                                                                           |
| `cli`                   | unset                   | `cli` only, required: `copilot`, `claude` or `codex`. Same as `--ai`.                                                                                                                   |
| `cliCommand`            | the tool name           | `cli` only: the command to run when the tool isn't on your `PATH` under its usual name. A relative path such as `./bin/copilot` is resolved against the folder you run Clear A11Y from. |

The runner limits each engine run to the scan's `timeoutMs` (30 s by default). Raise it (for example `"timeoutMs": 120000`) when you enable a remote provider on large pages.

## Usage

```ts
import { createAiEngine, createProvider } from '@clear-a11y/ai';
import { resolveConfig } from '@clear-a11y/core';

const config = resolveConfig({ ai: { provider: 'ollama', model: 'llama3.2-vision' } });
const engine = createAiEngine(config, createProvider(config.ai));
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

For native app screens, `createNativeAiEngine(config, createProvider(config.ai))` returns an engine whose `run` takes a `ScreenContext` from `@clear-a11y/device`. It reports its per-screen gaps through `ScreenContext.reportIncomplete`: `cap` for `ai/native-label-quality` when the screen has more than 20 labeled controls and images or `ai.maxCallsPerPage` cut the screen's labels, `time-budget` when the time budget did, and `incomplete` for a failed request, candidate selection throwing, `ai.maxCallsPerScan` or the engine disabled after a fatal provider error. `selectNativeLabelCandidates(capture)` is the deterministic candidate picker on its own, handy for checking what would be sent without calling a model.

## Development

```sh
pnpm nx test @clear-a11y/ai              # unit tests: adapters with a stubbed fetch, hardening, mapping
pnpm nx test-integration @clear-a11y/ai  # Playwright + mock provider + synthetic recordings
```

Tests never touch the network: every adapter gets an injected `fetch`, recorded responses live in `packages/test-utils/recordings/ai/` (marked `"source": "synthetic"`), and a test-wide guard rejects any request that would leave localhost. Prompts are versioned files in [`prompts/`](prompts/); a prompt change means a new `<judge>.v<N>.md` file and a bump of the judge's `promptVersion`, never an edit of a released version.

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (providers, judges, personas)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/ai
