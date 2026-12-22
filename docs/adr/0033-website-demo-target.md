# ADR 0033: The website's marketing pages are a demo target with known issues

- Status: Accepted (2026-12-21)
- Date: 2026-12-19

## Context

AGENTS.md principle 7, "Practice what we test", says everything we ship with a UI (the HTML report, the docs site, the desktop app) passes Clear A11Y with zero `violation`s, and CI scans our own outputs. In practice the bar is higher than the principle's wording:

- `apps/docs/test/dogfood.integration.test.ts` fails on **any finding of any tier** (`violation`, `likely` or `needs-review`) on the pages it scans, with every engine at 1280 and 320 CSS px and with the search dialog open. It also fails on a request to any other origin, a script error, a broken internal link or anchor, and sideways scrolling at 320 px.
- `.github/workflows/dogfood.yml` runs the same kind of scan on every pull request for the HTML reports, the desktop renderer and the extension side panel, and `.github/workflows/docs.yml` scans the docs site again before each deploy.

The website tracker (#213) adds marketing pages to the site we deploy from `apps/docs`: the home page, Why it matters now, How it works, Vision, What we believe and Scan this page. They are for people who don't yet take accessibility seriously (leaders, product owners, engineering managers). Telling them a tool works persuades less than showing it, so those pages will carry a small set of real, common accessibility problems on purpose, and Clear A11Y will find them in front of the audience. That directly contradicts principle 7 as written, so it needs a recorded decision, not a quiet exception in a test file.

Constraints:

- Credibility with accessibility experts. Planted problems on our own site could read as carelessness or hypocrisy unless they are disclosed, realistic and bounded.
- The people who arrive on a marketing page include disabled people. The demo can't make the content unusable for them.
- Principle 4 ("Measure everything") and principle 2 ("Protect trust"). A demo only proves something if we check that we find exactly what we planted, every deploy.
- Everything else we ship keeps today's standard. An exception for the marketing pages must not become a way to let findings through on the docs, the reports or the apps.

## Decision

1. **Principle 7 gets one exception: the website's marketing pages.** These are the home page, Why it matters now, How it works, Vision, What we believe and Scan this page, and nothing else. The list of marketing pages is an explicit allowlist kept next to the expected-findings list (item 3). A page that isn't on the allowlist is held to the full standard in item 2. Adding a page to the allowlist means amending this ADR.

2. **Everything else keeps today's standard, unchanged.** That covers every docs page (guides, references, rule pages, concepts, contributing, ADRs and the blog posts in the docs, such as the Top 25 WCAG failures post), the HTML report, the coverage and analytics reports, the desktop app and the extension side panel. Each dogfood test keeps its current bar (for the docs site, zero findings of any tier, plus the link, origin, script error and 320 px checks). Nothing in this ADR loosens a dogfood test, a deploy scan or the pull request checklist for those surfaces.

3. **Marketing pages follow an exact-match contract.** A committed expected-findings list names every planted problem. Each entry records:
   - the rule id,
   - the page,
   - the target (selector),
   - the tier, and
   - the reason: which common failure it demonstrates (drawn from the Top 25) and why it is there.

   CI scans the marketing pages with every engine, at the same viewports as the docs dogfood test, and compares the findings with the list. It fails if:
   - any finding of any tier appears that isn't on the list (an accidental problem is fixed, never added to the list to make CI pass), or
   - a listed finding is no longer found, or is found at a different tier (a detection regression, or a plant that was removed without updating the list).

   The check itself is built in #225. Until it exists, no planted problem ships: marketing pages stay under the docs dogfood test's zero-findings rule.

4. **Every other check still applies to marketing pages.** No requests to other origins, no script errors, no broken internal links or anchors, and no sideways scrolling at 320 px. Only the accessibility scan result changes from "zero findings" to "exactly the listed findings".

5. **Guardrails on what may be planted.**
   - **Realistic:** each problem is a common real-world failure, drawn from the Top 25 WCAG failures page, not a contrived trick.
   - **Imperfect, never unusable:** all content and every link and control stays reachable and understandable by keyboard and by screen reader. A plant may make something harder (for example, low contrast on a secondary line of text, or a vague link text next to a clear one); it may not hide content, trap focus, or remove the only way to do something.
   - **Disclosed:** every marketing page carries one plain line near the top, before the main content in reading order so screen reader users hear it first, saying the page has known accessibility problems on purpose and linking to Scan this page. Scan this page carries the full note: what was planted, where, why, and the latest found/not-found report.
   - **Reviewed like code:** adding, changing or removing a planted problem is a pull request that updates the expected-findings list with its reason. The planted markup is marked in the source so it isn't "fixed" by accident.

6. **Marketing pages are not part of the benchmark.** They don't count toward the recall or precision numbers we publish. The benchmark keeps using `fixtures/` and the external suites.

## Consequences

- The website can demonstrate Clear A11Y live on its own pages, and CI proves on every deploy that the demo still works, which is a stronger claim than "it passed once".
- The rule for contributors gets one more sentence. Every place that states principle 7 (AGENTS.md, CLAUDE.md, CONTRIBUTING.md, STRATEGY.md, the architecture and docs site pages, the pull request template and the RFC template) names the exception and links here.
- The docs dogfood test today scans the site root (`''`). When the marketing home page takes the root (#216), the docs home moves to its own path and stays in the strict list, and the root moves to the exact-match check. The site root must never drop out of both.
- A detection change that alters a marketing-page finding (new rule, changed tier, fixed false negative) now also updates the expected-findings list in the same pull request. That is intended: it makes the change visible.
- Experts may still object to planted problems on an accessibility tool's site. The disclosure line, the usability guardrail and the published found/not-found report are how we answer that; if they don't, this ADR can be superseded.
- No change to the Finding schema or any public package API.

## Alternatives considered

- **A fully clean marketing site.** Keeps principle 7 as is, but the site could only describe the tool, not show it working. The audience we need to persuade responds to seeing it.
- **A separate demo page only, with the marketing pages kept clean.** Simpler to bound, but most visitors never open a separate demo page, and "scan this page" loses its point when the page you are reading is clean. Rejected in the tracker decision of 2026-12-14.
- **A separate repository or site for the demo.** Keeps this repo's rule simple, but splits the brand, doubles the deploy and dogfood setup, and lets the demo drift from the detection it is meant to prove.
- **Allow findings on marketing pages without an exact list (for example, "no `violation`s, anything else is fine").** Rejected: an unlisted problem would go unnoticed, and a planted problem we stopped detecting would go unnoticed too. Both would undermine the demo's credibility.
