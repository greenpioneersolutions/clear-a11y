# ADR 0017: AI set judges and "checked: sufficient" records

- Status: Accepted
- Date: 2026-12-04

## Context

Every AI judge so far asks one narrow question about one element (ADR 0001, `packages/ai`). Some barriers only show when an auditor reads several elements together. The clearest case is a page's images. A screen reader reads the alt texts one after another, mixed with the page text, and each alt can be accurate on its own while the set fails:

- three product photos all called "Waxed cotton jacket" (front, back and lining can't be told apart);
- an accurate alt that misses why the image is on the page ("Four jackets on a rail" under "Colours");
- an icon whose alt repeats the words right next to it, or a chart marked decorative that holds the only figures;
- assembly steps whose alts don't give the step or what changes.

A per-image question can't see any of these. Auditors also record what they checked and found fine, not only what failed; an AI judge that answers `pass` currently leaves no trace.

Constraints: AI findings are never `violation` (AGENTS.md principle 2); page content is untrusted and a fooled model must not be able to clear anything (principle 7, prompt-injection hardening); the call caps (`ai.maxCallsPerPage`, `ai.maxCallsPerScan`) must hold; the Finding schema is a public API.

## Decision

### Set judges (`@clear-a11y/ai`)

A judge may declare `set` hooks. A set judge's candidate carries `members` (the elements it covers, each with its own selector, role, name and HTML snippet) and the request covers all of them in one call. Its answer is the normal verdict plus `items`:

```ts
interface SetVerdict {
  verdict: 'pass' | 'fail' | 'uncertain'; // the set as a whole
  confidence: number;
  reason: string;
  items: Array<{
    item: number; // 1-based member number in the request
    verdict: 'pass' | 'fail' | 'uncertain';
    confidence: number;
    issue?: string; // the judge's issue kinds; anything else is "other"
    reason: string;
    suggestion?: string; // "" = make it decorative
  }>;
}
```

The answer is schema-validated like every verdict (extra fields dropped, anything else invalid) and sent as the provider's structured-output schema. Each member is mapped on its own, with the existing tier rules: `fail` at or above `ai.likelyThreshold` is `likely`, below it `needs-review` with a yes/no question; `uncertain` is `needs-review` when `ai.reportUncertain` is on; invalid output becomes one `needs-review` question about the set; a provider error gives nothing. Never `violation`. One set request counts as one call against the caps.

The first set judge is `alt-text-set` (WCAG 1.1.1, rule `ai/alt-text-set`, engine `ai-alt-text-set`). It runs in the default state of pages with at least two content images (8 × 8 CSS px or larger), at least one with alt text, and sends up to 20 images in reading order with: alt (and whether it is decorative), file name, size, enclosing link or button text and path, caption, nearby text, the text before and after, the nearest heading, which other images share the alt (computed in code), and up to 8 PNG crops when `ai.images` is on; plus the page title and main heading. Issue kinds: `repeats-other`, `misses-purpose`, `should-be-decorative`, `decorative-carries-meaning`, `sequence-unclear`, `other`. The per-image `alt-text` judge is unchanged and still runs: it asks a different question.

### "Checked: sufficient" as pass records

A member the model judged `pass` is recorded through `ctx.recordPass` (ADR 0003) with `evidence.data.checked: "sufficient"`, the verdict and the reason. ADR 0003 already makes AI passes inert: they never resolve another engine's finding. The runner stamps each pass with the engine it called (`ai-judges`, as ADR 0003 requires; the rule id names the judge) and adds the passes from AI engines to the report as the optional `ScanResult.checked` list (`checkedRecords` in core: one per rule, element and page view), so a reader sees which elements were reviewed and judged sufficient. Deterministic passes stay out of the report, as ADR 0003 decided (they are per element and numerous); AI passes are bounded by the call caps.

### Prompt-injection hardening for sets

One answer covers the whole set, so a fooled answer could clear every member. Therefore:

- a member whose own data reads like instructions to an AI (the deterministic guard) is at least `needs-review`, whatever the model said; a `fail` on it keeps its tier with a note;
- when anything in the request reads like instructions (any member, the page title or heading), **no member is recorded as a pass**;
- instruction-like text outside every member (the page title or heading) gets one `needs-review` question about the set.

`fixtures/site/ai/image-set-injection.html` with a recorded answer that passes everything proves it.

### AI rules in `allRules()` and one page per judge

The runner's `allRules()` now includes the AI judges' rule metadata (tier `likely`), so reports and SARIF can name AI rules and the docs site generates one rule page per judge (`docs/rules/ai/<judge>.md`), checked for drift like every other rule. `docs/rules/ai/judges.md` stays as the layer overview.

### Measuring the AI layer offline

`bench:run -- --ai=mock` adds the AI layer with the mock provider answering from the synthetic recordings in `packages/test-utils/recordings/ai/` (`reportUncertain` off, so unmatched candidates add nothing). Its report says so at the top. The default benchmark stays without AI. This measures the plumbing (selection, mapping, hardening), not model quality.

## Consequences

- New config value: `alt-text-set` in `ai.judges` (all judges run by default when a provider is configured). New rule `ai/alt-text-set`.
- Report format: optional `ScanResult.checked` (pass records from AI engines). Older readers ignore it. The `Finding` schema does not change.
- Public API (changelog): `SetMember`, `SetJudgeHooks`, `Candidate.members`, `Candidate.images`, `SetVerdictSchema`, `SetVerdictItemSchema`, `SET_VERDICT_JSON_SCHEMA`, `parseSetVerdict`, `setVerdictToFindings`, `altTextSetJudge` (ai); AI rules in `allRules()` (runner).
- A set request is larger than a single-element request (up to 20 images and 8 crops). It is still one call, so the caps hold, but token use per call is higher; `ai.judges` can leave it out.
- The default benchmark's AI layer gains expected issues no deterministic rule catches, so its AI recall drops until a model is configured. The mock run shows the plumbing finds them.
- Part B (`aria-communication`) and later set judges reuse the same mapping.

## Alternatives considered

- **Compare images in code only** (identical alts). Cheap and deterministic, and the judge computes it as a hint (`sameAltAs`), but "misses the purpose", "should be decorative" and "sequence unclear" are judgment calls. Exact-duplicate alts alone are not always wrong (two identical thumbnails), so they stay a hint, not a rule.
- **One request per image with the other alts as context.** Keeps the single-verdict shape, but costs N calls per page and the model can't write suggestions that work together.
- **Store all passes in the report.** Rejected for deterministic passes in ADR 0003 (volume); kept for AI checks only, which are few and are what an auditor wants to see.
