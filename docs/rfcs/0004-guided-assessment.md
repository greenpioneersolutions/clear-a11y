# RFC 0004: Guided assessment, with a draft ACR and EU accessibility statement

- Status: Accepted (2027-01-01)
- Author(s): Clear A11Y maintainers
- Date: 2027-01-01
- Issue: #118

## Summary

Clear A11Y finds most of what a human audit finds. It doesn't help a tester finish the rest. This RFC adds a **guided assessment** to guided review:

- **Criterion coverage.** For every WCAG 2.2 A and AA success criterion on each page of an audit sample, show what the automated checks did: found something, found nothing in the parts they check, or didn't check it at all.
- **Guided checks.** For every criterion a person still has to judge, ask one short yes/no question on the live page, with what to look at, how to test it and what a failure looks like.
- **A draft ACR.** Export the answers as a draft Accessibility Conformance Report in the VPAT 2.x WCAG layout (HTML, Markdown, CSV).
- **A draft EU accessibility statement.** Export the same data in the structure of the EU model accessibility statement.

Both drafts are for a person to review, complete and sign. **Conformance levels come only from people's answers.** Automated results appear only as remarks and evidence. Anything nobody decided says "Not evaluated".

Everything is built in `@clear-a11y/review`, from data scans and review sessions already record. There's no change to `ScanResult`, the Finding schema or `@clear-a11y/core`.

## Motivation

- **An audit isn't done at 80% recall.** Even if our automated layer finds 80% of what a human audit finds, the remaining criteria still need a person. Today Clear A11Y gives that person no path through them. ROADMAP's aim is to make human audits faster, not to replace them.
- **Other free tools have this path.** Accessibility Insights for Web has an Assessment mode that walks a tester through every AA requirement. axe DevTools asks guided questions. Deque's axe Auditor and Stark draft ACRs linked to evidence. Clear A11Y's automated layer is stronger, but it stops where theirs hand over to a person.
- **Buyers ask for an ACR.** Procurement, public-sector contracts and enterprise sales ask for one. EN 301 549 v4.1.1 (aligned with WCAG 2.2 AA) was published in September 2026, and the US ADA Title II deadline moved to April 2027. Small teams and nonprofits pay vendors to write ACRs today.
- **EU enforcement starts with statements.** The first European Accessibility Act fines, in Czechia in August 2026, were for missing accessibility statements.
- **The condition for this work is met.** The vision page parked "compliance report drafts" until guided review produced human verdicts. Guided review (`clear-a11y review`, desktop "Review live"), group answers (#177), carried verdicts (#178) and the WCAG-EM page sample (#183) have all shipped.

## Detailed design

### What exists today

- **Guided review** ([docs/review.md](../review.md)): confirm or reject findings on the live page, log missed issues, save and resume, and export `audit.json` and `audit.html`.
- **Human verdicts** ([ADR 0019](../adr/0019-human-verdict-layer.md)): verdicts live next to findings, never in them. Logged issues are `human/manual` findings.
- **The page sample** ([coverage map](../coverage-map.md#choose-a-sample-first-wcag-em), #183): `clear-a11y sample` proposes a WCAG-EM sample by template, and `review --sample` walks it with a stop at each page.
- **The coverage map** ([RFC 0002](0002-scan-index-and-coverage.md)): which page views were scanned cleanly. It says nothing about which **criteria** were checked.
- **The knowledge package**: every rule's WCAG criteria, engine and tier, and per-criterion rule counts ([`wcag.ts`](../../packages/knowledge/src/lib/wcag.ts)).
- **Core**: `criteriaForLevel('AA')` lists the 55 WCAG 2.2 A and AA criteria (4.1.1 Parsing is obsolete and left out).
- **Pass records** ([ADR 0003](../adr/0003-engine-pass-records.md)) and **observations** ([ADR 0018](../adr/0018-engine-observations.md)): engines can say "measured this, it's fine" and share what they saw. Only passes that resolved a finding reach the report (`ScanResult.resolved`).

### 1. Criterion coverage

For each **page view** (page, state, viewport) and each A and AA criterion, one status:

| Status                        | Meaning                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Has findings**              | At least one finding for this criterion, shown by tier. A `likely` or `needs-review` finding is a possible failure until a person decides. |
| **Partly checked**            | Our rules for this criterion ran and found nothing, but they check only part of it, or one of them didn't finish here.                     |
| **Checked, nothing found**    | Our rules ran to the end and found nothing, and they cover every check the criterion page lists. Rare by design.                           |
| **Not applicable (detected)** | A reliable detector found nothing the criterion applies to. Only for a short list of detectors (see below).                                |
| **Needs a person**            | No rule of ours covers it, or the rules that do didn't run (engine narrowed, opt-in family off or unfinished).                             |

**Has findings** is what #118 called "Failed": until a person confirms a finding, it's a possible failure, so the label doesn't say failed. The word "passes" never appears. "Checked, nothing found" means our checks found nothing, in the words of the existing `NOT_CONFORMANCE` note in the knowledge package.

**Where it's computed.** A pure function in `@clear-a11y/review`:

```ts
criterionCoverage(input: {
  scan: ScanResult;
  entry?: ScanIndexEntry; // RFC 0002; tells us about narrowing and opt-in families
  rules: RuleCriteriaMap; // from @clear-a11y/knowledge: rule id -> criteria, engine, opt-in family
  criteria: CriterionPage[]; // from @clear-a11y/knowledge: what each criterion page says our rules cover
}): CriterionCoverage[]; // one row per page view and criterion
```

It reads only what the report and the index entry already hold:

- `findings` give **Has findings**. `resolved` (questions a measured pass settled) only adds remarks.
- `pages`, `errors`, `incompletePages` and `incompleteFamilies` say which page views loaded and which engines or rules didn't finish there.
- The index entry's `narrowed` and `optIn` say whether every default engine ran and which opt-in families finished. Without an entry (an old report, or one passed in by hand), the function assumes opt-in families didn't run, and an engine-narrowed scan gives **Needs a person** for every criterion without findings.
- The knowledge package's rule map says which rules and engines test each criterion.

So **no `ScanResult` or Finding schema change** in v1. `@clear-a11y/review` gains a dependency on `@clear-a11y/knowledge` (both `type:feature`, both `publish:public`).

**Known limit.** A report doesn't list the rules that ran, so the function uses the rule map of the Clear A11Y version reading it. When the report's `tool.version` differs, the function caps every criterion without findings at **Partly checked** and says why. A later ADR could add "which rules ran on each page view" to `ScanResult` to make this exact. That is a core change, so it's out of this RFC; the orchestrator would land it after an ADR.

### 2. Not applicable

A wrong "not applicable" is a silent miss, so:

- **Detection happens on the live page during review**, where `@clear-a11y/review` already runs scripts in the page (titles, galleries, the screen reader). The report holds no element inventory, and adding one would change `ScanResult`.
- **Only a short list of detectors**, each with a fixture and a unit test. For example: no `<video>`, `<audio>`, `<object>`, `<embed>`, `<canvas>` or `<iframe>` in any state for 1.2.x; no form control and no element with an input role for 3.3.1–3.3.4 and 3.3.7. Each criterion page names its detector, or says there is none. Criteria whose subject is hard to find in the DOM (3.3.8 Accessible Authentication, 1.4.5 Images of Text) get none and are always asked.
- **A detector only proposes.** The review panel shows "Not applicable? No video, audio or embedded media found on this page", and a person confirms it with one key (or confirms the same proposal for every sampled page at once). Only a confirmed "not applicable" counts as a human answer.
- In the coverage table without a live review (for example the CLI's `--no-browser`), those criteria show **Needs a person**.

### 3. Guided checks

One yes/no item per criterion per sampled page, for every criterion that isn't **Not applicable** (confirmed). A few criteria compare pages, so they're asked **once per site**: 2.4.5 Multiple Ways, 3.2.3 Consistent Navigation, 3.2.4 Consistent Identification and 3.2.6 Consistent Help. The site-level item shows what the cross-page checks from #119 found.

Each item shows:

- what our checks did on this page (its coverage status and any findings, linked to their items in the queue);
- **What to look at:** the elements or area, highlighted on the page where we can find them (all media for 1.2.x, all form fields for 3.3.2);
- **How to test it:** keys to press, settings to change, zoom levels;
- **What a failure looks like;**
- a link to the W3C Understanding document;
- the question.

**Questions** follow the existing rules (ADR 0019 and the batch brief):

- Context first, the question last, ending with the question mark.
- **Yes means the person found no barrier.** For example: "This page has video with speech. Turn captions on and watch part of each video. Do the captions show all the speech and the sounds that matter?"
- The answers are **Yes**, **No**, **Not applicable** and **Skip**.
- **No** opens **New issue** with the criterion filled in, so every failure has an element, a note and evidence, as logged issues do today. A problem across the whole page can pick `<body>`.

**Content.** One page per criterion, in our own words, in a new `docs/criteria/` folder (`docs/criteria/1.2.2.md` and so on, 55 files). Front matter: criterion, scope (`page` or `site`), detector (optional) and the question. Sections: what to look at, how to test it, what a failure looks like, and what our checks cover and leave to a person. No copied W3C or vendor text.

- The knowledge index, built from `docs/rules/` today, also reads `docs/criteria/`. The docs site gets one page per criterion ("Check 1.2.2 by hand").
- The knowledge tests gain three checks: every A and AA criterion has a page; every question ends with `?`; and the same no-conformance pattern used on rule pages runs over these pages too.

**Answers are human verdicts** (ADR 0019 layer). A review session gains one optional field, in the `@clear-a11y/review` schema (not core), so older sessions still load:

```ts
interface CriterionAnswer {
  sc: string; // "1.2.2"
  page?: string; // the sampled page URL; absent for site-level criteria
  answer: 'yes' | 'no' | 'not-applicable' | 'skipped';
  issues?: string[]; // ids of the human/manual findings logged from a "No"
  note?: string;
  decidedAt: string;
  timeSpentMs: number;
  source: 'live' | 'import';
}
// ReviewSession.criteria?: Record<string, CriterionAnswer>  (key: `${sc}|${page ?? 'site'}`)
```

An answer never creates, changes or clears a finding. This extends the behaviour ADR 0019 describes, so the first implementation PR comes with **ADR 0019 Amendment 1 (Proposed)**, held for the maintainer.

**When guided checks run.** With `review --sample --assess`, each page stop shows the page's guided checks after its findings. The sample's existing "Page reviewed" mark stays. A page counts as assessed when every criterion on it has an answer other than Skip. Site-level items come at the end of the walk.

### 4. The audit sample

The sample already exists (#183): `clear-a11y sample` proposes common pages, essential flows, one or two pages per template and a few random pages, and the review walks them. The assessment reuses it as is:

- The assessment's scope is the sample's pages, in the states and viewports the scan covered.
- **Guided checks are per page, not per state.** Hidden states reach the tester through findings and through the "how to test it" text ("open each menu", "submit the form empty"). An ACR describes a product, so the roll-up is per criterion across the sample.
- Without a sample, `--assess` works on the review's pages, and the draft ACR says no WCAG-EM sample was used.
- **Later work:** carrying one answer to the other pages of a template, with spot-checks like group answers (#177); adding states to the sample.

### 5. The draft ACR

An ACR in the layout of the **VPAT 2.x WCAG edition**: a header (product, version, date, contact, evaluation methods, the standard and level), then one table each for Level A and Level AA, with the columns Criteria, Conformance Level, and Remarks and Explanations.

**Conformance levels come only from human answers**, by fixed rules per criterion across the sample:

| Human answers for the criterion                                                                                    | Level in the draft                                                                   |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Every sampled page (or the site) answered **Yes**, no confirmed finding or logged issue, no finding left undecided | Supports                                                                             |
| Every sampled page answered **Not applicable**                                                                     | Not Applicable                                                                       |
| A confirmed finding, a logged issue or a **No**                                                                    | The person chooses Partially Supports or Does Not Support; until then, Not Evaluated |
| Anything else: a page unanswered or skipped, or a finding for the criterion not yet reviewed                       | Not Evaluated                                                                        |

- **Automated results go only into remarks and evidence**, for example "Checked on 12 of 14 pages. 3 confirmed failures on /checkout: form fields without labels (2), error not announced (1)." Unreviewed findings are listed as such: "2 possible failures not yet reviewed."
- **An unreviewed `violation` never sets a level.** It keeps the criterion at Not Evaluated until a person decides it, so it can't hide behind a "Supports".
- **VPAT only allows "Not Evaluated" for Level AAA.** A draft with Not Evaluated in an A or AA row isn't a finished ACR. The draft says so at the top and lists the rows left.
- **Labelled as a draft** at the top and in every file: "Draft prepared with Clear A11Y from a person's review. Conformance levels are that person's answers, not automated results. Review, complete and sign it before you share it." The signature block (name, role, date) is left blank for a person to fill in after export.
- **Formats:** HTML (self-contained, no scripts, like `audit.html`), Markdown and CSV. DOCX is later work.
- **Exported from a session:** `clear-a11y review <session> --export-acr <dir> --product "<name>"`, with no browser needed.

The ITI VPAT template terms must be checked before we reproduce its layout or use the name "VPAT" (see Unresolved questions). Until then the design says "VPAT 2.x WCAG layout" and the export is called an ACR.

### 6. The draft EU accessibility statement

The same session can draft a statement in the structure of the EU model accessibility statement (Commission Implementing Decision (EU) 2018/1523), with the same rule: a person completes and signs it.

| Section of the model statement        | What the draft fills in                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Compliance status                     | Nothing. A placeholder for the person to choose (fully, partially or not compliant), with the ACR's rows left to decide.             |
| Non-accessible content                | The confirmed findings and logged issues, grouped by criterion, in plain words: what's wrong, where, who it affects.                 |
| Disproportionate burden, out of scope | Placeholders.                                                                                                                        |
| Preparation of the statement          | The date of the latest review and the method used (automated scan plus guided review of N sampled pages), for the person to confirm. |
| Feedback and contact                  | A placeholder for the feedback mechanism.                                                                                            |
| Enforcement procedure                 | A placeholder; it differs by country.                                                                                                |

Output: HTML and Markdown, with `--export-statement <dir>`. English only in v1.

### 7. Where it lives

| Project                 | Tags                                             | Change                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@clear-a11y/review`    | `type:feature`, `scope:review`, `publish:public` | `criterionCoverage`, live detectors, guided checks in the overlay, the session's `criteria` field, the ACR and statement builders and renderers. Gains a dependency on `@clear-a11y/knowledge`. |
| `@clear-a11y/knowledge` | `type:feature`, `scope:shared`, `publish:public` | Reads `docs/criteria/`; exports the criterion pages and the rule-to-criteria map.                                                                                                               |
| `cli`                   | `type:app`                                       | `review --assess`, `--export-acr`, `--export-statement`. Parses options and calls `@clear-a11y/review`.                                                                                         |
| `desktop`               | `type:app`                                       | "Review live" gains an assessment switch; the review screen shows the criteria table and the export buttons.                                                                                    |
| `docs`                  | `type:app`                                       | One page per criterion, generated from `docs/criteria/`; a guide to running an assessment.                                                                                                      |

- Apps stay thin: they render what `@clear-a11y/review` builds.
- No engine changes, no runner changes, no core changes.
- **Atlas later.** Atlas v1 ([RFC 0003](0003-atlas.md)) stores scans, not review sessions. Showing the criteria table per site, across people, needs Atlas to store sessions, which is a later RFC.

### Deterministic or AI, tiers and evidence

- Nothing here produces findings or changes tiers. Coverage statuses are derived from existing findings and records.
- Detectors for "not applicable" are deterministic and only propose.
- **AI never sets a conformance level** and never answers a guided check. AI-suggested answers (#181) may later appear next to a question as a suggestion with its reasoning. A person confirms or changes it, and the answer records that it started as a suggestion, so calibration (#117) can tell them apart.

### Trust: never claim conformance

- The coverage table, guided checks, criterion pages and knowledge text never say a page passes, conforms or meets WCAG. The knowledge tests enforce this for `docs/criteria/`.
- The words "Supports" and "Not Applicable" appear only in the ACR's level column, as the person's answer.
- The compliance status in the EU statement is always left for the person.
- The MCP server instructions keep saying "never say a page passes or conforms to WCAG". The assessment doesn't add an MCP tool in v1.

### Public API changes

- `@clear-a11y/review`: new exports (`criterionCoverage`, the ACR and statement builders and their types) and the optional `ReviewSession.criteria` field. Additive; session `version` stays `1`.
- `@clear-a11y/knowledge`: new exports for criterion pages.
- CLI: new `review` options.
- **Core, `ScanResult`, Finding schema: none.**

## Measurement

- **No detection change**, so the benchmark doesn't move. Each implementation PR still reports "no change" from CI's bench job.
- **Tests:** unit tests for `criterionCoverage` over fixture reports (narrowed, unnarrowed, with and without an index entry, incomplete page views, old tool versions); for the level rules (every row of the table above); and for the ACR and statement renderers. Each "not applicable" detector gets a fixture page with the content and one without it.
- **Tester time:** sessions already record time per item. The audit report adds time per guided check and time to finish the sample. A timed trial on the fixture site and on a real site, against a spreadsheet checklist by the same tester, gives the baseline (#117).
- **Success:** a tester can take a site from the first scan to a full WCAG 2.2 A and AA checklist and a draft ACR in one tool.

## Security and privacy

- **Reports stay local.** Sessions, ACRs and statements are files in the session folder. Nothing is uploaded and no model is called. The session folder must not be committed, as today.
- **Page text is untrusted.** Finding messages, accessible names and page titles quoted in remarks are escaped for HTML and Markdown. CSV cells that start with `=`, `+`, `-` or `@` are escaped against formula injection.
- **No screenshots in the ACR or statement** by default. They link to `audit.html` for evidence, which keeps its own rules.
- **The live page keeps the review's protections:** the route guard, trusted-event checks and the per-session token (ADR 0019). Detectors only read the page.

## Accessibility of anything we ship

- The ACR and statement HTML, the new overlay panels and the desktop criteria table must have **zero findings of any tier** in Clear A11Y, like `audit.html` and the desktop app today.
- Tables have a caption and header cells with `scope`. At 320 CSS px, rows stack as label–value pairs instead of scrolling sideways.
- The overlay's guided checks use the existing panel and keyboard shortcuts. Every answer has a key and a button.
- A generated sample ACR and statement join the dogfood scan. That needs a line in `dogfood.yml`, which the orchestrator owns; the PR that adds the renderers will ask for it.

## Drawbacks

- **55 criterion pages to write and keep current.** They need careful, plain writing and review by someone with audit experience.
- **A draft can be mistaken for a finished ACR.** The banner, the blank signature and "Not Evaluated" rows reduce that risk, but can't remove it.
- **Legal weight.** ACRs and statements go into contracts. We must be clear that the tool drafts and a person decides.
- **`@clear-a11y/review` grows.** It already holds sessions, verdicts, the sample and the audit report. If the ACR code gets large, it can move to its own package later.
- **Coverage without a "rules that ran" record is approximate** for reports from other versions (see the known limit above).

## Alternatives

- **One synthetic `needs-review` finding per criterion per page.** Rejected: it fills reports, SARIF, CI gates and the benchmark with items no engine found, and mixes engine output with a checklist.
- **Compute coverage in core or add it to `ScanResult`.** Rejected for v1: it changes a public schema for data the review package can derive. The "rules that ran" field stays a possible later ADR.
- **Let strong automated results set levels** (for example "Does Not Support" from a `violation`). Rejected: levels are a person's statement. An automated result can keep a level at Not Evaluated, never set one.
- **Detect "not applicable" and apply it automatically.** Rejected: a wrong N/A hides a criterion with no trace. Proposals a person confirms cost one key.
- **A new `@clear-a11y/assessment` package.** Not yet: it would need the session, verdicts, sample and overlay that live in `@clear-a11y/review`.
- **Reuse W3C or Accessibility Insights text for the checks.** Rejected: licensing and tone. We write our own and link to the Understanding documents.
- **Build it in Atlas first.** Rejected: Atlas v1 has no review sessions, and a single tester needs this on one machine first.

## Unresolved questions

The RFC was accepted with these still open. Each is settled in the pull request it affects, and the maintainer decides the ITI and EU questions before the ACR and statement renderers.

- **ITI VPAT terms.** Can we reproduce the VPAT 2.x WCAG edition layout and use the name "VPAT" in output? Which VPAT revision do we follow? Needs a check of ITI's current terms before the ACR renderer PR.
- **EU statement scope.** The model statement comes from the Web Accessibility Directive (public sector). What do EAA services need beyond it, and which countries' variants matter first? English only in v1, or the 24 EU languages' section headings?
- **Partially Supports or Does Not Support.** Should the draft suggest one from the share of sampled pages with failures, or always leave it to the person (this RFC's choice)?
- **Viewports.** Should 1.4.4 Resize Text and 1.4.10 Reflow be asked once per page at 320 px, or once per page and viewport?
- **4.1.1 Parsing.** The VPAT WCAG edition still lists it, with a note. Do we show the row with W3C's note and leave the level to the person, or leave the row out for WCAG 2.2 reports?
- **Reports from other versions.** Is capping at "Partly checked" enough, or should the assessment refuse to run and ask for a fresh scan?
- **Other standards.** AAA, EN 301 549 and Section 508 tables: which comes next after WCAG A and AA?

## Delivery

Small PRs, each on its own:

1. **ADR 0019 Amendment 1 (Proposed):** criterion answers as a human record, and the rule that ACR levels come only from them. Held for the maintainer.
2. **Criterion pages:** `docs/criteria/` for principle 1, then 2, 3 and 4 (four PRs), with the knowledge index and tests.
3. **`criterionCoverage`** and a **Criteria** section in `audit.json` and `audit.html`.
4. **Guided checks in the overlay:** `--assess`, the session's `criteria` field, page stops.
5. **"Not applicable" detectors,** one PR per group of criteria, each with its fixtures.
6. **Site-level checks** (2.4.5, 3.2.3, 3.2.4, 3.2.6).
7. **The draft ACR:** builder and HTML, Markdown and CSV renderers, after the VPAT terms check.
8. **The draft EU accessibility statement.**
9. **Desktop:** the assessment switch, criteria table and exports.
10. **Docs:** the assessment guide, the CLI reference and the per-criterion docs pages.

Later: AI-suggested answers (#181), carrying answers across a template, states in the sample, DOCX, other standards' tables, and Atlas.
