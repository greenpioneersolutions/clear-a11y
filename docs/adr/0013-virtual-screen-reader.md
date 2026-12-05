# ADR 0013: A virtual screen reader layer in engine-at

- Status: Accepted
- Date: 2026-12-04

## Context

engine-at reads the accessibility tree node by node: names, roles, states. Some barriers only show up when the page is read the way a screen reader reads it, in sequence: content that CSS shows in one order and the DOM reads in another, a heading outline with holes in it, two landmarks that sound the same, an icon whose alt text is said right after the same words. A real screen reader (VoiceOver, NVDA through Guidepup) needs a desktop session and can't run in CI or in a fresh fork.

[`@guidepup/virtual-screen-reader`](https://github.com/guidepup/virtual-screen-reader) (MIT) simulates a screen reader's virtual cursor in the page: "next item", "next heading", "next landmark", with the phrase a screen reader would speak at each stop. It runs offline in any browser. Its own docs say it augments testing with real screen readers rather than replacing it.

The screen-reader persona perceives the accessibility tree but did not hear live-region announcements, which engine-at's probes already record with an in-page recorder.

## Decision

1. **engine-at reads every page state with the virtual screen reader** (`at.virtualScreenReader`, default on; `at.virtualMaxStops`, default 1500). The package's self-contained browser bundle is read from `node_modules`, its final `export{...}` clause is rewritten into a `window.__clearA11yVsr` assignment (`toClassicScript`, which fails loudly if the bundle's layout changes), and it is evaluated through the DevTools protocol, so a page's Content-Security-Policy doesn't block it. The walk is read-only: the virtual cursor never focuses or clicks.
2. **Five rules** built on what it says, as pure functions in `spoken.ts`:

   | Rule                        | WCAG         | Tier                  |
   | --------------------------- | ------------ | --------------------- |
   | `at/reading-order`          | 1.3.2        | needs-review          |
   | `at/heading-outline`        | 1.3.1, 2.4.6 | likely / needs-review |
   | `at/landmark-navigation`    | 1.3.1        | needs-review          |
   | `at/announcement-redundant` | 1.1.1, 2.4.4 | needs-review          |
   | `at/announcement-order`     | 1.3.2        | likely                |

3. **Never `violation`.** `capVirtualTier` downgrades anything these checks produce to at most `likely`, and every finding carries `evidence.data.source: "virtual-screen-reader"` and the phrase in `evidence.announcement`. A real screen reader (the opt-in Guidepup adapter) may only raise confidence on these findings; it never creates findings.
4. **The announcement recorder moves to `@clear-a11y/browser`** (`installAtRecorder` and its types). engine-at re-exports it from its old path, and the screen-reader persona in `@clear-a11y/ai` installs it to hear live-region announcements after each action. Engines still never import each other; `browser` is the shared data-access layer both may use.

## Consequences

- Reading order, heading and landmark navigation and repeated announcements are measured offline, with the spoken phrase as evidence.
- One new runtime dependency for `@clear-a11y/engine-at` (MIT, listed in `NOTICE`). The bundle is injected into the scanned page, so it runs with the page's privileges; it makes no network requests.
- The virtual screen reader's phrasing can differ from VoiceOver or NVDA. Rules parse only its stable parts (role prefixes, "level N", "end of"), and tests pin the version (catalog `0.33.0`); a version bump must rerun the fixtures.
- `@clear-a11y/browser` exports a new function and types. No Finding schema change.
- The persona's observations grow by the announcements since the last step; traces show them, and the AI planner gets them as `announced` only when there are any, so existing recordings keep their keys. The screen-reader prompt moves to `persona-screen-reader.v2.md`; prompt versions are now per constraint (`PERSONA_PROMPT_VERSIONS`), so the keyboard and voice prompts stay at v1.

## Alternatives considered

- **Use a real screen reader in CI.** Rejected: needs a desktop session per OS, can't run on forks without setup, and is slow. It stays an opt-in workflow that only raises confidence.
- **Compute reading order from the DOM alone.** Possible, but the virtual screen reader follows the accessibility tree (including `aria-owns` and hidden content) the way a screen reader does, and gives the spoken phrase as evidence.
- **Add the bundle with `page.addScriptTag`.** Rejected: an inline script is blocked by a strict Content-Security-Policy, which our own HTML report has.
- **Report these as `violation`.** Rejected: a model of a screen reader, and three of the five criteria need human judgment.
