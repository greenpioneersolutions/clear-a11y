# @clear-a11y/review

Guided review for Clear A11Y. A human accessibility tester opens the reviewed site in a real browser window, and each finding from a scan is highlighted on the live page. They agree or disagree with one keystroke, add a note, log issues the scan missed, and export an audit report to hand to a product team.

The tester judges findings that are already filled in instead of hunting for issues from scratch.

## Install

```sh
npm install @clear-a11y/review
npx playwright install chromium
```

Most people use it through the CLI: `clear-a11y review <report.json>` or `clear-a11y review <url>`. See the [guided review guide](https://greenpioneersolutions.github.io/clear-a11y/guides/review/).

## Minimal example

```ts
import { readFile } from 'node:fs/promises';
import { parseScanResult } from '@clear-a11y/reporter';
import { createSession, runLiveReview, sessionDir, writeSessionOutputs } from '@clear-a11y/review';

const result = parseScanResult(await readFile('.clear-a11y/report.json', 'utf-8'));
let session = createSession({ result, reportPath: '.clear-a11y/report.json', tester: 'Sam' });
const dir = sessionDir('.clear-a11y/review', session.id);
const tool = { name: 'clear-a11y', version: '0.1.0' };

const out = await runLiveReview({
  session,
  save: (s) => writeSessionOutputs(dir, s, tool).then(() => undefined),
});
await writeSessionOutputs(dir, out.session, tool); // session.json, calibration.json, audit.json, audit.html
```

## What it provides

- **Session model** (`createSession`, `applyVerdict`, `addManualFinding`): tester, source report, scope, per-item verdict and time, saved as JSON after every action and resumable.
- **Queue** (`buildQueue`, `orderFindings`): needs-review first, then likely, then violation, grouped by page and state so each page loads once. The same problem repeated across pages (one instance key from `@clear-a11y/core`) is queued once.
- **Group verdicts** (`decideItem`, `applyGroupVerdict`, `applySpotCheck`): judge a repeated problem once and apply the verdict to all instances, to all with two spot-checks, or judge them one by one. Each instance keeps its own verdict record pointing to the group decision; a spot-check that disagrees withdraws the group verdict.
- **Image galleries** (`pageGalleries`, `applyGalleryAnswer`, `skipGallery`, `galleryImages`): `at/image-of-text` questions (1.4.5) are asked once per page view (#210): the overlay shows every candidate with a crop taken on the live page and what the scan read, and the tester ticks the images that show words which could be real text. Each image still gets its own verdict (ticked: confirmed, not ticked: rejected) pointing to the gallery through `Verdict.group`; the same image on other pages (same instance key) without an answer gets it too, so a site banner is answered once. Skip never spreads. Turned off with `groups: false` or `galleries: false`.
- **Carry verdicts forward** (`carryVerdicts`, `findEarlierSessions`, `reopenCarried`, `reuseKey`, `evidenceFingerprint`): when a new scan or retest of the same pages is reviewed, an earlier verdict is filled in when the finding's id, instance key and evidence still match, so nobody answers the same question twice. Changed questions are asked again with the earlier verdict shown. Group decisions carry over too (#177): the latest earlier answer for a repeated problem (same instance key) fills in its new or unchanged instances, instances whose evidence changed become its spot-checks, and `reopenCarriedGroup` undoes it. Carried verdicts are marked, left out of calibration, and can be re-opened.
- **Decisions for other tools** (`decidedVerdicts`, `findReportSessions`): the confirmed and rejected verdicts of a session on a list of findings, used only where the evidence has not changed, with the group decision that covered them; and the sessions that reviewed a given scan. Ticket export (`clear-a11y issues`) uses them. Read only.
- **Live review** (`runLiveReview`): a headed Playwright browser with the scan's storage state, state replay from the states engine, the states engine's route guard (no form posts, no navigation away), and an accessible overlay in a shadow root.
- **Titles, headings and labels** (`titleTable`, `titleRowsFromScan`, `recordTitleRow`, `headingOutline`, `readFormLabels`): 2.4.2 questions show every scanned page's title next to its main heading and address in one table, with one question for the site; the table starts from the scan and takes what the live page shows when the review opens it (the crawler's title reader). The heading outline question shows the outline with the start of each section, and label questions show the labels of the form, read on the live page. Display only: no finding is created or changed.
- **Page sample walk** (`parseSampleFile`, `buildSteps`, `markSamplePage`, `sampleCoverage`, `auditSample`): a session started with a WCAG-EM sample from `clear-a11y sample` (#183) has the sampled pages as its scope, in the sample's order, pages without findings included. The live review walks them one at a time: each page's findings, then a page stop where the tester checks the rest of the page and marks it reviewed (or moves on). The overlay lists the sample with each page's template and status. The audit report states the sample, its seed, each sampled page's template, reason, findings decided and status, and the coverage: sampled pages reviewed, templates with a reviewed page, and the pages found in those templates. A mark never creates, changes or clears a finding.
- **Verdicts** are `confirmed`, `rejected` or `skipped`. They never change a finding's tier and never remove a finding (ADR 0019).
- **Calibration** (`sessionCalibration`): every verdict in the desktop app's calibration format. `calibrationChanges(before, after, scanId, appVersion)` says what to save and what to withdraw between two saves of a session, for a store that keeps one answer per finding (the desktop app uses it).
- **Import** (`importReportAnswers`): answers downloaded from the HTML report's needs-review queue.
- **Screen reader panel** (`screenReaderView`): what a screen reader would say for the finding under review, from the evidence it already carries: the announcement, engine-at's virtual screen reader reading (the order it reads parts in next to the order shown, the landmark list), the opt-in real screen reader's confirmation (`confirmedBy`) with what it said (`confirmedSpeech`, shown as "What VoiceOver said", apart from the virtual reading) and the accessibility-tree snippet. Shown in the overlay and the audit report, with a note that the virtual screen reader is a model, not a specific screen reader. Nothing is read again. Display only. A logged issue's reading gets its own note: it was read when the issue was logged.
- **Live reading** (`readInOverlay`, `liveReading`): the overlay's **Read element** button (Alt+Shift+R) reads the page element that had focus last, or the element chosen for a new issue, with engine-at's virtual screen reader (`readSpokenAround`) on request, within 15 seconds, and shows the stops before, at and after it as text, clipped like a logged issue's reading. It is labelled as the offline virtual screen reader, says when the element was never reached, and is not stored. Display only (#398).
- **Reading order on the page** (`readingOrderView`): for `at/reading-order`, `at/announcement-order` and `at/layout-table-reading-order` findings that carry each item's box (`evidence.data.itemBoxes`), the overlay numbers the items over the live page in the order a screen reader reads them, following scrolling, with a toggle. Decorative and `aria-hidden`; the panel says what the numbers mean. Display only.
- **Logged issues for ticket export** (`loggedIssues`, `reviewsScan`): the issues a tester logged in a session, for `clear-a11y issues` to file, only when the session reviewed the scan being filed.
- **Evidence for logged issues** (`captureLoggedEvidence`, `assembleEvidence`): when a tester logs an issue, a screenshot of the element with a margin, a screenshot of the visible page, the keyboard path to the element (when it was reached with the keyboard), its accessibility-tree snippet and what engine-at's virtual screen reader says for it and the items just before and after it (`evidence.announcement`, one stop per line, from engine-at's `readSpokenAround`) are stored with it, in the standard evidence fields. Screenshots stay in the session folder as data URIs and follow `output.screenshots`.
- **Audit report** (`buildAuditReport`, `renderAuditHtml`): confirmed, rejected and manual findings (with their evidence), success criteria covered, tester, dates, review time, and the page-title table.
- **Fixture drafts** (`buildMissedExport`, `writeMissedExport`, `sanitizeSnapshot`): each issue the tester logged becomes a minimal fixture page, an expected-findings entry and a missed-issue report. The page copy is sanitized before it is saved (text replaced by placeholders; URLs, scripts, classes and data attributes removed; ids renamed). Local files only; a person checks them before sharing.

## Docs

- [Guided review](https://greenpioneersolutions.github.io/clear-a11y/guides/review/)
- [ADR 0019: Human verdicts are a separate layer](https://greenpioneersolutions.github.io/clear-a11y/architecture/adr/0019-human-verdict-layer/)
