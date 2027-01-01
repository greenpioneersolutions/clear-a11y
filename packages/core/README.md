# @clear-a11y/core

Shared foundation of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): the canonical **Finding** schema, the trust tiers (`violation`, `likely`, `needs-review`) and the policy that keeps AI findings out of `violation`, the WCAG 2.2 success-criterion map, the scan configuration and the scan result shape. It has no browser or AI dependencies (only `zod`), so you can use it anywhere you read or write Clear A11Y results.

## Install

```sh
npm install @clear-a11y/core
```

## Usage

```ts
import { createFinding, getSuccessCriterion, resolveConfig, tierAtLeast } from '@clear-a11y/core';

// A validated finding with a stable id (rule + target + page state).
const finding = createFinding({
  ruleId: 'keyboard/focus-order-backward',
  wcag: ['2.4.3'],
  tier: 'violation',
  confidence: 0.95,
  engine: 'engine-keyboard',
  page: { url: 'http://localhost:3000/' },
  target: { selector: '#search' },
  message: 'Tab moves focus backward from "Search" to the logo, against the reading order.',
});

getSuccessCriterion('2.4.3')?.understanding; // W3C "Understanding" URL
tierAtLeast(finding.tier, 'likely'); // true: use it to gate CI
resolveConfig({ viewports: [{ name: 'mobile', width: 375, height: 812 }] }); // validated, defaults filled in
```

`needs-review` findings must carry a yes/no `question` for the human reviewer; `createFinding` throws otherwise. Reports from `clear-a11y scan` are `ScanResult` objects: validate them with `ScanResultSchema`. A retest adds an optional `retest` block (`RetestSummarySchema`): one `RetestItem` per previous finding with its status (`RETEST_STATUSES`), and `decideRetestStatus` is the pure rule that assigns it (see [ADR 0016](../../docs/adr/0016-retest-status-model.md)). An optional `checked` list holds the pass records AI judges made for elements they reviewed and judged sufficient (`checkedRecords`, [ADR 0017](../../docs/adr/0017-ai-set-judges.md)); they never drop a finding. With `ai.recommend` on, AI findings carry an `AiRecommendation` in `evidence.data.recommendation` (always `aiGenerated: true`); read it with `recommendationOf` and label it with `recommendationText` ([ADR 0020](../../docs/adr/0020-ai-recommendations.md)).

`findInstructionLikeText(input)` returns the first snippet of page text that reads like instructions to an AI ("Ignore previous instructions…", "Note to the AI:"), searching a string or any nested object of strings, or `undefined`; engine-at's `at/alt-text-instructions` rule and the AI layer's prompt-injection guard use the same patterns (`INSTRUCTION_PATTERNS`).

`colorFamily(color)` sorts a computed CSS colour into the families sites use to mark a form field's state: `red` or `amber` for an error, `green` for success, or `undefined` for anything else (greys, blues, teals, browns, near-whites, nearly transparent). `parseColor` reads `rgb()`/`rgba()`, `oklch()`, `oklab()` and `color(srgb …)`; `rgbaColorFamily` sorts channels you parsed yourself. engine-states (`states/error-color-only`, `states/valid-color-only`) and engine-at (`at/error-not-identified`) share them. `hueName(color)` gives a colour's everyday name (`red`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `brown`) or `undefined` for greys and dull or nearly transparent colours; engine-states matches it against colour words in instructions and legends. `relativeLuminance(rgb)` and `contrastRatio(a, b)` are the WCAG 2.x formulas for colours already parsed into channels (engine-visual and engine-keyboard keep their own pixel maths).

`GENERIC_LINK_PHRASES` is the one list of link texts that say nothing about where a link goes on their own ("Read more", "Click here"; WCAG 2.4.4), keyed by primary language subtag: `en`, `es` ("Leer más"), `fr` ("En savoir plus") and `de` ("Weiterlesen"). `isGenericLinkText(text, lang)` checks a link's text against its language's list plus English (English only when `lang` is missing or has no list); `primaryLanguageSubtag` reads `es-MX` as `es`. `normalizeLinkText` is how link rules compare names (lower case, punctuation and spaces folded to one space, accents kept), and `linkPhraseKey` also folds accents for phrase lookups ("Leer mas" matches). `allGenericLinkPhrases()` lists every language as written, for source checks with no `lang`. engine-at's link rules, the AI link-purpose judge and the repo layer's `anchor-ambiguous-text` all use it.

```ts
import { isGenericLinkText } from '@clear-a11y/core';

isGenericLinkText('Leer más', 'es-MX'); // true
isGenericLinkText('Read more', 'fr'); // true: English counts on every page
isGenericLinkText('Hier', 'fr'); // false: "hier" is generic in German, "yesterday" in French
```

`instanceKey(finding)` identifies the same problem repeated across pages, states, viewports and component instances (#177), so a reviewer can answer it once and a ticket can list every place it appears. It is the rule id plus a signature of the target, computed from fields the finding already has, so nothing is stored on the finding. The signature uses the best evidence there is: the source location (`source.file`, `line`, `column`) when source mapping knows it; else the element's html from `evidence.html` with text and ids removed (`htmlSignature`: tag names, class names, attribute names, `role` and `type` values, and children, with repeated siblings counted once); else the normalized selector (`normalizeSelector`: canonical spacing, `:nth-child(3)` read as `:nth-child(*)`). The target's role is always part of it. `instanceKeyOf` also returns which `basis` decided it and the readable `signature`; `groupByInstance(findings)` groups a list by key and lists each group's pages ("appears 23 times on 9 pages"). When in doubt the key splits rather than merges: a split costs one more question, a wrong merge would put one verdict on a different problem.

```ts
import { groupByInstance } from '@clear-a11y/core';

for (const g of groupByInstance(report.findings)) {
  console.log(g.ruleId, `${g.findings.length} times on ${g.pages.length} pages`, g.basis);
}
```

**Recorded flows** ([ADR 0035](../../docs/adr/0035-recorded-flow-format.md), [ADR 0036](../../docs/adr/0036-flow-credentials.md); replayed by `@clear-a11y/runner`, see [recorded flows](../../docs/flows.md)). `FlowSchema` is the strict Zod schema of a `*.flow.json` file (`format: "clear-a11y-flow"`, `version: 1`), and `parseFlow(textOrValue)` checks one before anything runs: it returns `{ ok: true, flow }` or `{ ok: false, issues }`, each issue with a path such as `steps[3].target.css`, and `formatFlowIssues` prints them one per line. It refuses files over 256 KiB (`FLOW_LIMITS`), unknown fields and step kinds, URLs that aren't `http:` or `https:` (`flowUrlProblem`, `resolveFlowUrl`), CSS targets that would reach Playwright's other selector engines (`flowCssProblem`), and newer format versions. `flowState(flow, step)` is the page state a `scan` step gives its findings (`checkout/basket`), and `describeFlowStep(step)` describes a step for reports with placeholders as written (`type into label "Password": ${secret:shop-password}`). `ScanResult.flows` (`FlowRunSchema`) records each flow replayed: its steps, where it stopped and why, and each `scan` step with the engines that didn't run there, its replays (`limit`, `used`, `failed`) and the controls the explorer skipped. The config's `flows` section holds `files`, `allowOrigins` (checked by `flowOriginProblem`), `secretsFile` and `maxReplaysPerScan` (0 to 50, default 3: the replays each `scan` step may make, set only in the user's config, never in a flow file; ADR 0035, Amendment 2).

Credentials are pure functions that take the environment and the secrets as arguments: `parseFlowValue` reads a `type` value as literal text or one placeholder (`${env:CLEAR_A11Y_FLOW_…}` only, or `${secret:name}`), `flowPlaceholders` lists the ones a flow uses, `resolveFlowValues(flow, { env, secrets })` resolves them all before the first step or names every missing one (never a value), `literalIntoSecretFieldProblem` refuses literal text in password, one-time-code and payment fields, and `createRedactionSet(resolved)` replaces each value with `[redacted]` in text or in any object (`redactDeep`), in every form `redactionForms` lists: as typed, URL- and form-encoded, HTML-escaped, with spaces collapsed, and CSS-escaped as `CSS.escape` puts it in a selector (`cssEscapeIdentifier`). `parseSecretsFile` and `secretsFileModeProblem` check the secrets file's contents and permission bits; reading it, and asking git whether it is ignored, is the caller's job.

```ts
import { createRedactionSet, parseFlow, resolveFlowValues } from '@clear-a11y/core';

const parsed = parseFlow(flowText);
if (parsed.ok) {
  const values = resolveFlowValues(parsed.flow, { env: process.env, secrets });
  if (values.ok) {
    const redaction = createRedactionSet(values.resolved);
    redaction.redact('Signed in as tester@example.test'); // "Signed in as [redacted]"
  }
}
```

**Press safety** (#119, [decision](../../docs/decisions/2026-12-31-one-never-press-list.md)). Every engine that presses, clicks, types into or changes controls to probe a page, and the runner's native app explorer, refuses the controls named in `NEVER_PRESS_PHRASES`: names that delete or wipe data, close or cancel an account or subscription, end the session, or spend or move money. `isUnsafeToActivate(name)` reads the whole name as words (letters and digits, normalized to NFC, zero-width characters dropped) and matches the phrases as whole words, ignoring case and the punctuation between words, in linear time: "Log-out" and "Close my account" match; "Payment options help", "Clear filters" and "Close" don't. Code that runs inside the page sends `NEVER_PRESS_PATTERN.source` instead, a regex with no overlapping quantifiers. An engine may refuse words of its own on top with `phraseMatcher([...NEVER_PRESS_PHRASES, ...extra])` (engine-at adds send and submit), never fewer. The flow list `COMMIT_PHRASES` (`isCommitLikeName`, ADR 0035) is built from it: `NEVER_PRESS_PHRASES` plus `COMMIT_ONLY_PHRASES` (order, send, submit, confirm, reserve, book, subscribe, clear, cancel), which a page reached by a recorded flow never presses either.

```ts
import { isUnsafeToActivate } from '@clear-a11y/core';

isUnsafeToActivate('Close my account'); // true
isUnsafeToActivate('Clear filters'); // false
```

The Finding schema is a public API. Changes to it go through an architecture decision record and are called out in the changelog.

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (concepts, configuration reference, rules)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/core

## License

Apache-2.0
