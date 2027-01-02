# @clear-a11y/crawler

URL discovery and recorded-flow replay for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Breadth-first from the targets you list, limited to their origins by default, with include/exclude patterns and a page limit. It never crawls beyond what you asked for.

## Install

```sh
npm install @clear-a11y/crawler
npx playwright install chromium   # the browser it drives
```

## Usage

```ts
import { crawl, browserLinkSource } from '@clear-a11y/crawler';

const urls = await crawl(
  {
    start: ['http://localhost:3000/'],
    maxPages: 20,
    sameOrigin: true,
    include: [],
    exclude: ['/admin/*'],
  },
  browserLinkSource(session),
);
```

### Sitemaps and robots.txt

Pass a text source as the third argument to start from sitemaps and to honour robots.txt:

```ts
import { crawl, browserLinkSource, browserTextSource } from '@clear-a11y/crawler';

const urls = await crawl(
  {
    start: ['https://staging.example.com/'],
    maxPages: 50,
    sameOrigin: true,
    include: [],
    exclude: ['/admin/*'],
    sitemap: true,
    robots: true,
  },
  browserLinkSource(session),
  browserTextSource(session),
);
```

- `sitemap: true` reads the `Sitemap:` lines of each origin's robots.txt (or `/sitemap.xml` when there are none), follows sitemap indexes, and queues the pages after the start targets. Only sitemaps and pages on the start origins are used; at most 10 sitemap files and 5,000 URLs. Gzipped sitemaps, and sitemaps not served as XML or text, are skipped.
- `robots: true` skips discovered pages that robots.txt disallows for the `clear-a11y` agent (RFC 9309: the most specific group, longest matching rule, `Allow` wins a tie, `*` and `$` patterns). The start targets are always kept: you asked for them.
- `browserTextSource` fetches through the browser, so the same network rules apply as to scanned pages. `parseRobots`, `robotsAllows`, `parseSitemap` and `sitemapUrls` are exported for other callers.

## Replaying recorded flows

`replayFlow(page, flow, options)` runs the steps of a validated recorded flow ([ADR 0035](../../docs/adr/0035-recorded-flow-format.md), [the flow format](../../docs/flows.md)) on a Playwright page and calls `onScan(step, index)` at each `scan` step, with the live page in that state:

```ts
import { flowAllowedOrigins, replayFlow } from '@clear-a11y/crawler';
import { resolveFlowValues } from '@clear-a11y/core';

const values = resolveFlowValues(flow, { env: process.env });
if (values.ok) {
  const result = await replayFlow(page, flow, {
    values: values.values,
    allowedOrigins: flowAllowedOrigins(['https://shop.example.test/']),
    onScan: async (step) => console.log('scan', step.state, page.url()),
  });
  if (!result.ok) console.error(`step ${result.step + 1}: ${result.reason}`);
}
```

- Every locator is built from the target's typed fields: `getByRole` with the exact name (ignoring case and spaces around it), `getByLabel`, `getByText`, or `css=` for CSS targets, which are checked again with `flowCssProblem`. Only visible elements count, and a target that matches none or several fails the step. No code from the flow runs.
- The page's origin is checked before the first step, after every step and right before typing: landing anywhere outside `allowedOrigins` stops the flow (`flowPageOriginProblem`). A `go` to another origin is refused before it loads.
- Literal text is never typed into a password, one-time-code or payment field (`literalIntoSecretFieldProblem` against the real field's `type` and `autocomplete`).
- A failure reason names the step and its target, never a typed value; for a `type` step a Playwright message is never passed on (`stepFailureReason`).
- `onControl(index, seen)`, when given, is called just before each `click` or targeted `press` acts. It gets the element's name parts (aria-label, aria-labelledby text, its text, a button input's value, alt text, title) and whether it is a form field (`FlowControlSeen`). The runner uses them to decide whether a later `scan` step may be replayed (ADR 0035, Amendment 1, Proposed). This is page data: compare it, don't log it. An element that can't be read is left out.
- `beforeStep(step, index)`, when given, is awaited right before each step runs, once the checks between steps have passed, with the page where the previous step left it. It must only read the page; an error it throws stops the replay like a failed step. The runner's text spacing journey check uses it on its control replay to read the element a step acts on before it acts (ADR 0035, Amendment 6).
- Clicks never use `force`, and they never send a trial click, which would send real mouse events the page can see. A `click` or `check` step first waits for the target's element states: in view, visible, stable and enabled. Those waits send no input. Then it checks the exact point it will click (`click-check.ts`). The point is a whole CSS pixel at the centre of one of the target's boxes, as the browser lays them out. The browser's own hit test runs there over the DevTools protocol (`DOM.getNodeForLocation`), and it reaches into closed shadow roots. The walk from that element up to the target runs in an isolated world, whose built-ins the page can't replace. The target is found there by a random attribute, put on it for the check and then removed. The step fails if the walk passes another control: a button, link, field, frame, embedded object, an element with a `tabindex` or ARIA widget role, a label of another control, or any shadow host other than the target. It also fails if the point is in a child frame. It also fails if an element between the point and the target hosts a shadow root (open or closed, read with `DOM.describeNode`). Click-type listeners of their own on those elements (`DOMDebugger.getEventListeners`) don't stop a live click, which clicks them as a plain click would; their signatures are recorded with the path (`ClickLeaf.heard`, by place on the event path), and the target's own in `ClickLeaf.own`. A signature (`listenerSignature`) is a 16-hex-digit hash of the listener's type, capture flag, line and column, and its handler's code; signatures are never logged or reported. The target is pinned by identity: the mark is checked to be on exactly one element, removed at once, and the target passed to the walk as an argument. If the walk passes, the replay moves the mouse to exactly that point, waits for animations and two animation frames in an isolated world, and checks the same point again, so a control shown on `:hover` is caught. Then it presses and releases the mouse there, with no further move. Playwright works out no offset. After each click the replay reports the element the click landed on, as a path from the target (`onClickLeaf`: child indexes, tag names and a fingerprint of each step's element, at most 32 deep, plus where in the element's box the click landed). A hit on the target's own pseudo-element counts as the target. A replay given those paths (`clickLeaves`, used by the runner's text spacing replays) clicks only that same element. It finds it from the target, comparing each fingerprint, and tries the live click's place and then the centres of its boxes, inside the target's box, with the full check. The hit must be that element. A click-type listener signature the live run didn't record at the same place, as often (`sigsWithin`, multisets; on the target, against `own`), declines the click (`nested`), as does an unreadable listener list. A changed `title`, `aria-*` or `data-*` attribute on the target (`ClickLeaf.self`, compared after hovering) declines it as `leaf`, and so does a shadow host where the walk stopped when the path reached it from its light DOM (`shadow`: content slotted into a closed root, or a host's text past the scan's bound of 1,000 text nodes or 20,000 children, can't be followed). Those rules, and the scan's bound, apply only with `clickLeaves`; a live click past the bound starts at the host. Listeners are read on the node resolved in the page's main world, because DevTools lists listeners per world. Click, press, `DOMActivate` and `selectstart` listeners count; touch, hover and focus ones don't. User-agent shadow roots (`<svg><use>`, broken images) aren't shadow hosts, while `video[controls]` and `audio[controls]` are controls. The walk follows the event path through `<slot>`s, and slotted text starts at its slot. On a live click, when every centre lands outside the target, it tries points in the target's padding (edge midpoints and corners, 2 px inside) that must land on the target itself. Fingerprints (which include `class` and `title`; steps above the clicked element hash only their own text) are compared only in the check after hovering, where the live run recorded them. If the element is gone or no point passes, it declines. So a nested element handled by a listener on the document (delegated events, as in React) can't receive a click the live run didn't send. Without `clickLeaves` (live replays), such an element, with no role or `tabindex`, can't be detected. Every refusal throws `ClickDeclinedError`, and `ReplayFlowResult.declined` says why, so callers can tell "the check declined to click" from "the step failed". This needs Chromium, the only browser the scanner launches. In another browser the step fails with a reason. The name read for the commit-like check (`describe`) is unchanged. The names of the controls inside the target go in a separate `nestedNames`, which core's `flowStepRisk` judges one by one. For this read, an element with an `onclick` attribute counts as a control too (a click can land on it), so `<div onclick aria-label="Delete">` makes the step commit-like; it never changes where a click lands. Hidden nested controls are read too, because hovering can show them, and text reads put a space at each element's edge. A nested control whose name has no letter or digit (an icon-only button, "×", a `title` of "-"), a frame, a shadow host with nothing readable, a shown custom element with no open shadow root, or a failed read sets `nestedUnreadable`. Core's `flowStepRisk` then treats the step as `unknown`.
- `runFlowSteps(driver, flow, options)` takes a `FlowDriver` instead of a page, for tests and other hosts; `playwrightFlowDriver(page)` is the real one.

## Templates and WCAG-EM samples

Group pages into templates and propose a [WCAG-EM](https://www.w3.org/TR/WCAG-EM/) style sample (common pages, essential flows, one or two pages per template, a seeded random extra):

```ts
import { browserPageVisit, proposeSample } from '@clear-a11y/crawler';

const visit = browserPageVisit(session);
const shapes = [];
for (const url of urls) shapes.push((await visit(url)).shape);

const sample = proposeSample(shapes, {
  site: 'https://example.com/',
  seed: 'audit-2026',
  essential: ['https://example.com/checkout'],
});
// sample.templates, sample.sample (url, template, reasons), sample.coveredBy
```

- `browserPageVisit` loads a page once and returns its links and its shape: the `<title>` and a DOM skeleton with tag names and ARIA roles only. Text, ids, classes and attribute values are never kept.
- `groupByTemplate(shapes)` compares each page's skeleton paths with the first page of each template (weighted Jaccard similarity, 0.7 to join, 0.5 when the URLs share a variable pattern such as `/products/:n`). Paths on 90% or more of the pages (the shared header, navigation and footer) count a fifth as much as the rest. Pages without a skeleton join only by an identical variable URL pattern. Deterministic.
- `proposeSample(shapes, options)` picks the sample. The same pages and `seed` always give the same sample; the random pages are drawn from the remaining pages sorted by URL.
- `captureSkeleton`, `templateSignature`, `skeletonPaths`, `urlPattern`, `commonPageKind` and `seededPick` are exported for other callers.

## Title recording

Record the title of each page view in a flow someone drives (a test, a recorded flow), with how the view was reached:

```ts
import { TitleRecorder } from '@clear-a11y/crawler';

const titles = new TitleRecorder();
await page.goto('https://shop.example.com/orders');
await titles.record(page, { viewport: 'desktop' });
await page.getByRole('link', { name: 'Account settings' }).click(); // a client-side route
await titles.record(page, { viewport: 'desktop' });
titles.steps();
// [{ url: '.../orders', title: 'Orders – Shop', heading: 'Orders', load: 'document', ... },
//  { url: '.../settings', title: 'Orders – Shop', heading: 'Account settings', load: 'same-document', ... }]
```

- Each step has the address, `document.title`, the main heading (the first visible `<h1>` in `<main>`, else the first visible `<h1>`), a short hash of the start of the main text (`contentKey`; the text itself is never kept), the state name you gave (default `default`), the viewport name and `load`: `document` for a new document, `same-document` for a client-side route change. The load type comes from the document's `performance.timeOrigin`, so recording only reads the page.
- After a client-side route change that kept the previous title, `record` reads again for up to 1.5 s (`TITLE_SETTLE_MS`), because routers often set the title after the new view renders.
- The same view read twice in a row is one step, a read that fails (the page navigated or closed) records nothing, and a recorder keeps at most 500 steps.
- The checks are not here: `@clear-a11y/runner`'s `staleTitleFindings(steps)` reports `at/page-title-route-unchanged`, and `titleViewsOfSteps(steps)` feeds `siteTitlePass`. `@clear-a11y/playwright` records one recorder per page of a test. `readTitleSnapshot`, `titleLoadOf` and `mayBeUnsettled` are exported for other callers.

## Link text

What other pages call a page is evidence for its title (2.4.2). `readPageLinks(page)` reads every `a[href]` and `area[href]` to an `http:` or `https:` address on a page that is already loaded, with its text: the `aria-labelledby` text, else `aria-label`, else the link's text (image `alt` and SVG `<title>` included, `aria-hidden` content left out), else `title`.

```ts
import { readPageLinks } from '@clear-a11y/crawler';

const links = await readPageLinks(page);
// [{ href: 'https://shop.test/help/returns', text: 'Returns and refunds' }, ...]
```

- It only reads: nothing is clicked or fetched. Links without text are left out, the same address and text twice on one page is kept once, and a read keeps at most 500 links of at most 150 characters each (`PAGE_LINK_LIMITS`).
- The check is not here: `@clear-a11y/runner` reads the links of each scanned page and its `incomingLinkTitlePass` compares each page's title with the texts of links on other scanned pages that point at it ([`at/page-title-unlike-links`](../../docs/rules/at/page-title-unlike-links.md)).

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (CLI guide, configuration reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/crawler
