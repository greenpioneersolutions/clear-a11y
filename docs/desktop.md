# The desktop app

Clear A11Y desktop is an Electron app for people who would rather not use a terminal. It runs the same engines as the CLI, on your own computer, and shows the results in an accessible interface. Developer details (build, security model, data formats, tests) are in [`apps/desktop/README.md`](../apps/desktop/README.md).

## Get started

```sh
pnpm install
pnpm nx run desktop:fetch-electron   # once: downloads the Electron binary
pnpm nx run desktop:start
```

`pnpm install` never downloads Electron, so the repo stays installable offline. `fetch-electron` is the one step that does (from Electron's GitHub releases).

The first time you scan a website, the app needs Playwright's Chromium. Settings explains what will be downloaded (about 170 MB) and where it is saved, and only downloads it when you press **Install browser**. Offline, choose **Use an existing browser folder** instead. Scanning a repo folder's source files works without it.

## Using it

1. **Targets.** Add a web address (`https://...`) or a source repo folder. Only what you list is scanned; turn on crawling in Settings to include same-site links. Native apps (`app://<appId>`) can be added too, but the app has no platform setting yet, so those scans stop with "Cannot tell the platform"; scan apps with the [CLI](native.md) for now.
2. **Scans.** Press **Scan** next to a target, or **Scan all targets**. Scans run one at a time with a progress bar; **Cancel** stops one between pages. Finished scans stay listed.
3. **Report.** Findings grouped by tier:
   - **Violation**: measured in code, high certainty.
   - **Likely issue**: a strong signal with a small chance of being wrong.
   - **Needs review**: a person has to decide.
     Open a finding to see the WCAG criterion, the element, the page, how to fix it and a screenshot. **Show the full HTML report** shows the same report the CLI writes.
4. **Focus path.** Where keyboard focus goes when you press Tab: numbered stops, with backward jumps drawn red, dashed and labelled, followed by the same path as a list.
5. **Review questions.** Answer each `needs-review` question with Yes, No or Skip (Alt+Shift+Y, Alt+Shift+N, Alt+Shift+S), with an optional note. Answers are saved on your computer as calibration data. They help measure how often each check is right; they never change a finding by themselves and are never sent anywhere. Export them from Settings as JSON.

   **Review live** opens the scan's pages in a separate browser window with every finding highlighted on the live page, not only the questions: the same [guided review](review.md) as `clear-a11y review`. Agree (Alt+Shift+A) or disagree (Alt+Shift+D) with one keystroke, log issues the scan missed, and close the window when you want to stop. Form posts and navigation away are blocked. Your verdicts are saved as calibration data too, so needs-review items you decided live show as answered here. The session and its audit report (`audit.html`, `audit.json`) are kept per scan in the app's data folder under `review/<scan id>/`; press **Review live** again to pick up where you left off.

   **Answered before.** When you review a new scan of pages you reviewed before (after a fix, for example), verdicts on questions that have not changed are carried over from the earlier review, as `clear-a11y review` does: the same finding, the same element and the same evidence. They are not asked again. The progress line and the summary say how many were carried. In the review window the first item says so too; go back with **Previous** to see a carried verdict and choose again to change it. A question whose evidence changed is asked again, with the earlier verdict shown. See [answered before](review.md#answered-before-verdicts-carried-from-an-earlier-review).

   Carried verdicts aren't saved as calibration data again: they were saved for the scan where you gave them. When you agree for a whole group of repeated findings, the answers copied to instances you didn't see are marked as copied from the group (`applied_from_group`). If a spot-check then disagrees, those copied answers are removed again, so the calibration data matches what the review recorded.

6. **Settings.** The AI provider is **None** by default: nothing leaves your computer. To use AI judges, choose Anthropic, OpenAI, Azure OpenAI or a local Ollama model and enter the **name** of the environment variable that holds your API key. The app never stores keys and never shows them; it only tells you whether the variable is set. Consumer chat subscription logins are not supported (see [providers.md](providers.md)).

   **Run analytics** is off by default. If your organization runs a [Clear A11Y server](self-hosting.md#run-analytics), enter its `/runs` URL and, if needed, a repo name and the **name** of the environment variable that holds the server token (set the variable before you start the app). When a live review ends, the app then sends one summary: how many findings you confirmed, rejected and skipped, and how many issues you logged yourself. It sends no findings, page text or URLs, and it never reads git information from its working folder, so the repo name is only what you type here. `DO_NOT_TRACK=1` turns it off.

   **Record scans in the scan index** (under Scan options) is on by default. It adds each finished scan to the app's scan index (see [Your data](#your-data)), which `clear-a11y history` and `clear-a11y coverage` read. A change applies to scans you start afterwards, like the other scan options. Turning it off doesn't delete existing entries, and the app's own list of scans is unaffected.

Ctrl+1 to Ctrl+6 (Cmd on macOS) open the six pages from anywhere.

## Your data

Everything stays in the app's data folder (on macOS `~/Library/Application Support/Clear A11Y`): your targets, settings, scan results, review answers and live review sessions with their audit reports. Scanned pages open in a separate Playwright browser, never inside the app window.

Each finished scan also adds one line to the app's scan index, `.clear-a11y/index.jsonl` in the data folder ([RFC 0002](rfcs/0002-scan-index-and-coverage.md)): source `desktop`, the scan's id, the page views it checked, finding counts and the path of its `report.json`. It is the same format the CLI, the extension and the MCP server write to a project's index, so `clear-a11y history --index <file>` and `clear-a11y coverage --index <file>` can read it. The app's own scan list is unchanged.

To stop adding entries, turn off **Record scans in the scan index** in Settings. The setting is saved with each scan when you start it, so a scan is indexed only if the setting was on at that moment. Existing entries stay until you remove them (with `clear-a11y history prune`, or by deleting the file).

## Accessibility

The app's own interface is scanned with Clear A11Y in CI and must have zero findings: landmarks, one heading per page, focus moved to the page heading on navigation and announced, visible focus, AA contrast in light and dark, reduced motion, and a layout that works at 320 CSS px.
