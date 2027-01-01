import {
  launchBrowser,
  type BrowserSession,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import { createFinding, summarize, type Finding } from '@clear-a11y/core';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStaticServer } from '@clear-a11y/browser';
import { createScanner, scan } from '@clear-a11y/runner';
import { startFixtureServer } from '@clear-a11y/test-utils';
import {
  addManualFinding,
  applyVerdict,
  captureLoggedEvidence,
  carryVerdicts,
  createManualFinding,
  createSession,
  markSamplePage,
  parseSampleFile,
  readInOverlay,
  recordRun,
  writeSessionOutputs,
  OVERLAY_GLOBAL,
  OVERLAY_TAG,
  overlayConfig,
  reviewOverlay,
  type LoggedEvidence,
  type OverlayItem,
  type OverlayPageStop,
} from '../src/index.js';

/** An item with a focus path through the elements of `blank.html`. */
const ITEM: OverlayItem = {
  findingId: 'dogfood',
  position: 3,
  total: 12,
  pending: 10,
  tier: 'needs-review',
  tierLabel: 'Needs review',
  criteria: '2.4.3 Focus Order (A)',
  rule: 'keyboard/focus-order-backward',
  message: 'Focus moves from the paragraph back to the heading against the reading order.',
  question: 'Does this focus order keep the meaning and operation of the page?',
  selector: 'h1',
  state: 'default',
  focusPath: [
    { index: 0, selector: 'p' },
    { index: 1, selector: 'h1', backward: true },
    { index: 2, selector: 'main' },
  ],
};

/** The same item as the representative of a repeated problem, after an earlier group verdict. */
const GROUP_ITEM: OverlayItem = {
  ...ITEM,
  notice: 'Agreed for 22 other instances of this problem.',
  group: {
    instances: 23,
    pages: 9,
    role: 'representative',
    modes: ['all', 'spot-check', 'one-by-one'],
    mode: 'spot-check',
  },
};

/** An item whose earlier verdict was carried forward, and one asked again (#178), in one view. */
const CARRIED_ITEM: OverlayItem = {
  ...ITEM,
  notice:
    '12 verdicts were carried from an earlier review because nothing they depend on has changed, so they are not asked again. Go back with Previous to see or change them.',
  verdict: {
    verdict: 'confirmed',
    carried:
      'Agreed, carried from the review by Sam on 2026-12-04 (session 20261204-101500-1a2b3c4d): nothing it depends on has changed.',
  },
  earlier:
    'Earlier verdict by Sam on 2026-12-04: Agreed. Asked again because the HTML and the measured values changed.',
  reopen: 'verdict',
};

/** The representative of a group whose answer was carried from an earlier review (#177). */
const CARRIED_GROUP_ITEM: OverlayItem = {
  ...GROUP_ITEM,
  verdict: {
    verdict: 'confirmed',
    carried:
      'Agreed, carried from the review by Sam on 2026-12-04 (session 20261204-101500-1a2b3c4d): nothing it depends on has changed.',
  },
  reopen: 'group',
};

/** The item without its focus path, for the views below. */
const { focusPath: _path, ...NO_PATH } = ITEM;

/** A 2.4.2 question with the site's page-title table (#203 item 5). */
const TITLES_ITEM: OverlayItem = {
  ...NO_PATH,
  criteria: '2.4.2 Page Titled (A)',
  rule: 'at/page-title-duplicate',
  message:
    '3 different pages have the same title, "Help": /help/delivery, /help/returns, /help/contact.',
  question: '3 pages are all titled "Help". Does that title say what each of them is?',
  selector: 'title',
  titles: {
    question: 'Does each title say what its page is about, and can you tell the pages apart?',
    rows: [
      {
        url: 'http://127.0.0.1:4173/',
        page: '/',
        state: 'default',
        title: 'Northwind Gardens',
        heading: 'Welcome to Northwind Gardens',
        sharedWith: 0,
        current: false,
        source: 'scan',
      },
      {
        url: 'http://127.0.0.1:4173/help/delivery',
        page: '/help/delivery',
        state: 'default',
        title: 'Help',
        heading: 'Delivery',
        sharedWith: 2,
        current: true,
        source: 'review',
      },
      {
        url: 'http://127.0.0.1:4173/help/delivery',
        page: '/help/delivery',
        state: 'dialog:open#map',
        title: 'Help',
        sharedWith: 2,
        current: false,
        source: 'review',
      },
      {
        url: 'http://127.0.0.1:4173/help/returns?ref=footer-navigation-link',
        page: '/help/returns?ref=footer-navigation-link',
        state: 'default',
        title: 'Help',
        sharedWith: 2,
        current: false,
        source: 'scan',
      },
      {
        url: 'http://127.0.0.1:4173/untitled',
        page: '/untitled',
        state: 'default',
        title: '',
        sharedWith: 0,
        current: false,
        source: 'scan',
      },
    ],
    more: 12,
  },
};

/** The heading outline question (#202 item 4), with notes and the start of each section. */
const OUTLINE_ITEM: OverlayItem = {
  ...NO_PATH,
  criteria: '1.3.1 Info and Relationships (A), 2.4.6 Headings and Labels (AA)',
  rule: 'at/heading-outline',
  message: "Heading navigation reveals 3 problems in this page's outline.",
  question:
    'Read the outline in the evidence, with the start of each section. Does each heading say what its section is about, with a level that matches how the sections nest?',
  outline: {
    sections: [
      { level: 1, heading: 'Garden centre', notes: [] },
      {
        level: 2,
        heading: 'Section 1',
        lead: 'We sell plants, seeds and tools for every season.',
        notes: ['Gives a number, not a topic'],
      },
      {
        level: 4,
        heading: 'Opening hours',
        lead: 'Open daily from 9 to 5.',
        notes: ['Skips from h2 to h4'],
      },
      { level: 3, heading: 'Details', notes: ['Same heading more than once in this section'] },
    ],
    more: 0,
  },
};

/** A label question (#202 item 4) with the labels of the form. */
const LABELS_ITEM: OverlayItem = {
  ...NO_PATH,
  criteria: '2.4.6 Headings and Labels (AA)',
  rule: 'at/label-duplicate',
  message: 'Two fields in this form are both labelled "Street".',
  question: 'Can someone tell these fields apart by their labels?',
  labels: {
    scope: 'form',
    fields: [
      { label: 'Street', kind: 'text', group: 'Billing address', flagged: true },
      { label: 'Street', kind: 'text', flagged: true },
      { label: '', kind: 'email', flagged: false },
      { label: 'Country', kind: 'menu', flagged: false },
    ],
    more: 3,
  },
};

/**
 * A reading-order question with the screen reader block (#182 item 3): every part at once, the
 * spoken lines, the order read and shown, landmarks, a real screen reader's confirmation and the
 * accessibility tree, with more entries than shown.
 */
const SPEECH_ITEM: OverlayItem = {
  ...NO_PATH,
  criteria: '1.3.2 Meaningful Sequence (A)',
  rule: 'at/reading-order',
  message:
    'A screen reader reads these items as "Pay", "Ship", "Review", but the page shows them as "Review", "Ship", "Pay".',
  question: 'Does reading these items in the order "Pay", "Ship", "Review" change their meaning?',
  screenReader: {
    source: 'virtual',
    note: "From Clear A11Y's virtual screen reader during the scan: an offline model of how a screen reader reads the page, not a specific screen reader. Real screen readers word things differently.",
    speech: { items: ['list, 3 items', 'Pay', 'Ship', 'Review', 'end of list'], more: 2 },
    order: {
      read: { items: ['Pay', 'Ship', 'Review'], more: 0 },
      shown: { items: ['Review', 'Ship', 'Pay'], more: 1 },
    },
    landmarks: { items: ['banner', 'navigation, Main', 'main', 'contentinfo'], more: 0 },
    confirmedBy: 'VoiceOver',
    confirmed:
      'VoiceOver said the same words in the same order when the scan ran with the real screen reader check turned on.',
    axTree:
      '- list:\n  - listitem: Pay\n  - listitem: Ship\n  - listitem: Review with a long name that has to wrap inside the narrow review panel without scrolling',
  },
};

/**
 * A reading-order question with its numbers drawn over the page (#199 item 6): one box on the
 * paragraph and one on the heading of `blank.html`, read paragraph first.
 */
const ORDER_ITEM: OverlayItem = {
  ...SPEECH_ITEM,
  readingOrder: {
    boxes: [
      { n: 1, x: 8, y: 80, width: 280, height: 24 },
      { n: 2, x: 8, y: 21, width: 200, height: 37 },
    ],
    text: '2 items are numbered on the page in the order a screen reader reads them, at the places the scan saw them.',
  },
};

/** A 1 × 1 PNG: the crop of a gallery image, as the review takes it on the live page. */
const CROP =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

/**
 * An images-of-text gallery (#210 item 5): three images of the page, one with a crop, one answered
 * on another page, one with a caption long enough to wrap, and a gallery answered before.
 */
const GALLERY_ITEM: OverlayItem = {
  ...NO_PATH,
  criteria: '1.4.5 Images of Text (AA)',
  rule: 'at/image-of-text',
  message:
    'The scan found 3 images on this page that may show words as pictures instead of real text. People who enlarge text, change its colours, fonts or spacing, or use a reader mode can do none of that to a picture.',
  question:
    'Logos, brand names and text whose particular look is essential are allowed. Which of these images show words that could be real text styled with CSS?',
  verdict: { verdict: 'rejected' },
  gallery: {
    question:
      'Logos, brand names and text whose particular look is essential are allowed. Which of these images show words that could be real text styled with CSS?',
    images: [
      {
        findingId: 'g1',
        n: 1,
        selector: 'h1',
        caption: 'This image draws the words "Summer sale".',
        crop: CROP,
        marked: true,
      },
      {
        findingId: 'g2',
        n: 2,
        selector: 'p',
        caption:
          'This 120 × 32 px image is all there is of a link (alt text "Jackets-and-coats-for-every-season"), so it probably shows the link\'s words.',
        marked: false,
        answered:
          'Answered for the same image on /products/garden-fork. Change it here if it differs.',
      },
      {
        findingId: 'g3',
        n: 3,
        selector: '#not-on-this-page',
        caption: "This image's pixels look like a line of printed words.",
        marked: false,
      },
    ],
  },
};

/**
 * A page stop of a WCAG-EM sample walk (#183 item 4), with an earlier mark, a page that did not
 * load, and the sample list open, with more pages than shown.
 */
const PAGE_STOP: OverlayPageStop = {
  url: 'http://127.0.0.1:4173/products/garden-fork-with-a-long-name-that-has-to-wrap?colour=green',
  page: '/products/garden-fork-with-a-long-name-that-has-to-wrap?colour=green',
  position: 7,
  total: 12,
  pending: 5,
  n: 3,
  of: 8,
  why: 'In the sample as the example of its template and a random pick.',
  template: 'Template t2: 40 pages found with this layout.',
  found: 'You decided 3 of its 4 findings. You logged 1 issue here.',
  review: { status: 'skipped', note: 'Come back after the cart.' },
  stateNote: 'The page did not load (timeout).',
  notice: 'Agreed for 2 other instances of this problem.',
  sample: {
    rows: [
      { page: '/', template: 't1', status: 'Reviewed', current: false },
      { page: '/contact-us', template: 't3', status: 'Not reviewed (moved on)', current: false },
      {
        page: '/products/garden-fork-with-a-long-name-that-has-to-wrap?colour=green',
        template: 't2',
        status: 'Not reviewed yet',
        current: true,
      },
    ],
    more: 5,
  },
};

type View =
  | 'item'
  | 'manual'
  | 'group'
  | 'carried'
  | 'carried-group'
  | 'titles'
  | 'outline'
  | 'labels'
  | 'speech'
  | 'order'
  | 'read'
  | 'gallery'
  | 'page';

const ITEMS: Record<Exclude<View, 'page'>, OverlayItem> = {
  item: ITEM,
  manual: ITEM,
  group: GROUP_ITEM,
  carried: CARRIED_ITEM,
  'carried-group': CARRIED_GROUP_ITEM,
  titles: TITLES_ITEM,
  outline: OUTLINE_ITEM,
  labels: LABELS_ITEM,
  speech: SPEECH_ITEM,
  order: ORDER_ITEM,
  read: NO_PATH,
  gallery: GALLERY_ITEM,
};

async function showOverlay(page: Page, view: View) {
  await page.evaluate(reviewOverlay, overlayConfig('dogfood-token'));
  if (view === 'page') {
    await page.evaluate(
      ([g, stop]) =>
        (window as unknown as Record<string, { showPage(s: unknown): void }>)[
          g as string
        ]?.showPage(stop),
      [OVERLAY_GLOBAL, PAGE_STOP] as const,
    );
    // The sample list open, as a tester would open it.
    await page.locator(`${OVERLAY_TAG} .sample-sum`).click();
    await page.locator(`${OVERLAY_TAG} .sample-rows`).waitFor({ state: 'visible' });
  } else {
    await page.evaluate(
      ([g, item]) =>
        (window as unknown as Record<string, { show(i: unknown): void }>)[g as string]?.show(item),
      [OVERLAY_GLOBAL, ITEMS[view]] as const,
    );
  }
  if (view === 'manual') {
    // A real (trusted) click, like a tester's.
    await page.locator(OVERLAY_TAG).getByRole('button', { name: 'New issue' }).click();
    await page.locator(`${OVERLAY_TAG} #cr-manual-h`).waitFor({ state: 'visible' });
  }
  if (view === 'read') {
    // A live reading (#398): the tester opens the block and reads the finding's element (the
    // heading); the virtual screen reader really reads the page, as the review's Node side does.
    const block = page.locator(`${OVERLAY_TAG} details.read`);
    if (!(await block.evaluate((d) => (d as HTMLDetailsElement).open))) {
      await page.locator(OVERLAY_TAG).getByText('Virtual screen reader', { exact: true }).click();
    }
    await page.locator(OVERLAY_TAG).getByRole('button', { name: 'Read element' }).click();
    const reading = await readInOverlay(page);
    expect(reading.status).toBe('read');
    await page.locator(`${OVERLAY_TAG} .read-lines`).waitFor({ state: 'visible' });
  }
  // Leave focus on the page, as during a scan of the page itself.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
}

const describeAll = (list: readonly Finding[]) =>
  list.map((f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.state}]: ${f.message}`);

const isOverlay = (f: Finding) => f.target.selector.includes(OVERLAY_TAG);

/**
 * Practice what we test, in two parts.
 *
 * 1. The overlay itself passes Clear A11Y with zero findings of any tier: every engine scans
 *    `blank.html` (a page that has no findings of its own) with the overlay showing, in the item
 *    view with a focus path, in the new-issue form, and for a repeated problem (group count,
 *    the "apply your verdict to" radio group and the notice about the last group verdict), and
 *    with a verdict carried from an earlier review and an earlier verdict asked again, and with
 *    the context shown next to title and heading questions: the page-title table (#203), the
 *    heading outline and the form's labels (#202), and the screen reader block (#182).
 * 2. The overlay doesn't change the results being judged: on real fixture pages, the page's own
 *    findings with the overlay showing equal the findings without it.
 *
 * Part 1 uses a page with nothing under the panel on purpose. axe-core decides a text's background
 * from the stack of elements under each line of text. For text in a fixed layer, that stack also
 * holds whatever page content happens to sit underneath, so on a busy page axe can return
 * "partially overlaps other elements" (a needs-review contrast item) for overlay text depending on
 * fonts, window size and where the page's boxes fall. That is a property of the measurement, not of
 * the overlay's colours, which part 1 checks with nothing in the way.
 */
describe('review overlay dogfood (integration)', () => {
  let fixtures: StaticServer;
  let browser: BrowserSession;

  beforeAll(async () => {
    fixtures = await startFixtureServer();
    browser = await launchBrowser();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await fixtures?.close();
  });

  async function scanWith(url: string, view?: View): Promise<Finding[]> {
    let prepared = 0;
    const scanner = await createScanner({
      session: browser,
      ...(view
        ? {
            prepare: async (page: Page) => {
              await showOverlay(page, view);
              prepared++;
            },
          }
        : {}),
    });
    try {
      const out = await scanner.scanUrl(url);
      expect(out.errors).toEqual([]);
      if (view) expect(prepared).toBeGreaterThan(0);
      return out.findings;
    } finally {
      await scanner.close();
    }
  }

  it('the page used for the overlay check has no findings of its own', async () => {
    expect(describeAll(await scanWith(fixtures.url('blank.html')))).toEqual([]);
  }, 240_000);

  for (const view of [
    'item',
    'manual',
    'group',
    'carried',
    'carried-group',
    'titles',
    'outline',
    'labels',
    'speech',
    'order',
    'read',
    'gallery',
    'page',
  ] as const) {
    it(`the overlay passes every engine with zero findings (${view} view)`, async () => {
      const findings = await scanWith(fixtures.url('blank.html'), view);
      expect(describeAll(findings)).toEqual([]);
    }, 240_000);
  }

  it('draws the reading order over the page, follows scrolling, and hides it with the toggle', async () => {
    const opened = await browser.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      const page = opened.page;
      await page.goto(fixtures.url('blank.html'));
      await page.evaluate(() => {
        document.body.style.minHeight = '3000px';
      });
      await page.evaluate(reviewOverlay, overlayConfig('dogfood-token'));
      await page.evaluate(
        ([g, item]) =>
          (window as unknown as Record<string, { show(i: unknown): void }>)[g as string]?.show(
            item,
          ),
        [OVERLAY_GLOBAL, ORDER_ITEM] as const,
      );
      const badges = page.locator(`${OVERLAY_TAG} .order-layer .stop.order`);
      await expect.poll(() => badges.count()).toBe(2);
      expect(await page.locator(`${OVERLAY_TAG} .order-layer`).getAttribute('aria-hidden')).toBe(
        'true',
      );
      const topOf = async (n: string) =>
        page
          .locator(`${OVERLAY_TAG} .order-layer .stop.order[data-n="${n}"]`)
          .evaluate((el) => (el as HTMLElement).getBoundingClientRect().top);
      // Number 1 sits on the paragraph's box, at its top left corner.
      expect(await topOf('1')).toBeCloseTo(80, 0);
      await page.evaluate(() => window.scrollTo(0, 50));
      await expect.poll(() => topOf('1')).toBeCloseTo(30, 0);
      // The tester turns the numbers off, and on again.
      const toggle = page
        .locator(OVERLAY_TAG)
        .getByRole('checkbox', { name: 'Show the reading order numbers on the page' });
      expect(await toggle.isChecked()).toBe(true);
      await toggle.click();
      await expect.poll(() => badges.count()).toBe(0);
      await toggle.click();
      await expect.poll(() => badges.count()).toBe(2);
      // Another finding without the reading order draws none.
      await page.evaluate(
        ([g, item]) =>
          (window as unknown as Record<string, { show(i: unknown): void }>)[g as string]?.show(
            item,
          ),
        [OVERLAY_GLOBAL, NO_PATH] as const,
      );
      await expect.poll(() => badges.count()).toBe(0);
    } finally {
      await opened.close();
    }
  }, 60_000);

  it('reads the focused element on request, from the keyboard, and says when it is never reached (#398)', async () => {
    const opened = await browser.newPage({ name: 'desktop', width: 1280, height: 800 });
    const root = (sel: string) => opened.page.locator(`${OVERLAY_TAG} ${sel}`);
    try {
      const page = opened.page;
      await page.goto(fixtures.url('blank.html'));
      await page.evaluate(() => {
        const main = document.querySelector('main');
        const button = document.createElement('button');
        button.id = 'send';
        button.textContent = 'Send';
        const hidden = document.createElement('span');
        hidden.id = 'hidden';
        hidden.tabIndex = 0;
        hidden.setAttribute('aria-hidden', 'true');
        hidden.textContent = 'Not for screen readers';
        main?.append(button, hidden);
      });
      await page.evaluate(reviewOverlay, overlayConfig('dogfood-token'));
      const show = (item: OverlayItem) =>
        page.evaluate(
          ([g, i]) =>
            (window as unknown as Record<string, { show(i: unknown): void }>)[g as string]?.show(i),
          [OVERLAY_GLOBAL, item] as const,
        );
      // No focus on the page yet and the finding's element is gone: nothing to read.
      await show({ ...NO_PATH, selector: '#missing' });
      const readButton = page.locator(OVERLAY_TAG).getByRole('button', { name: 'Read element' });
      await page.locator(OVERLAY_TAG).getByText('Virtual screen reader', { exact: true }).click();
      await readButton.press('Enter');
      await expect.poll(() => root('.read-msg').textContent()).toContain('No element to read');

      // Tab to the button on the page, read it with Alt+Shift+R: focus stays on the page.
      await show(NO_PATH);
      await page.locator('#send').focus();
      await page.keyboard.press('Alt+Shift+KeyR');
      await expect.poll(() => root('.read-msg').textContent()).toContain('Reading <button>');
      expect(await readButton.getAttribute('aria-disabled')).toBe('true');
      const read = await readInOverlay(page);
      expect(read.status).toBe('read');
      expect(await root('.read-lines').textContent()).toMatch(/This element: [^\n]*Send/);
      expect(await root('.read-note').textContent()).toContain('not a real screen reader');
      expect(await root('#cr-read-for').textContent()).toBe('What it says around <button> "Send":');
      expect(await readButton.getAttribute('aria-disabled')).toBeNull();
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('send');
      // Page text goes in as text: the reading's lines are list items, never markup.
      expect(await root('.read-lines li').count()).toBe(read.speech?.items.length);
      expect(await root('.read-lines script, .read-lines img').count()).toBe(0);

      // An element hidden from screen readers is never reached.
      await page.locator('#hidden').focus();
      await page.keyboard.press('Alt+Shift+KeyR');
      expect((await readInOverlay(page)).status).toBe('not-reached');
      expect(await root('.read-msg').textContent()).toContain('never reached this element');
      expect(await root('.read-out').isHidden()).toBe(true);

      // From the panel with the keyboard, while an earlier walk still runs: it says so.
      await readButton.press('Enter');
      const busy = await readInOverlay(page, { walking: new Promise<void>(() => undefined) });
      expect(busy.status).toBe('busy');
      expect(await root('.read-msg').textContent()).toContain('still running');
      // A new item clears the reading.
      await show(ITEM);
      expect(await root('.read-msg').isHidden()).toBe(true);
    } finally {
      await opened.close();
    }
  }, 60_000);

  for (const path of ['keyboard/ok.html', 'keyboard/skip-link-missing.html']) {
    it(`leaves the page's own findings unchanged (${path})`, async () => {
      const url = fixtures.url(path);
      const without = await scanWith(url);
      const withOverlay = await scanWith(url, 'item');
      expect(without.some(isOverlay)).toBe(false);
      expect(describeAll(withOverlay.filter((f) => !isOverlay(f)))).toEqual(describeAll(without));
    }, 240_000);
  }

  it('writes an audit report that passes a full Clear A11Y scan', async () => {
    const pages = ['keyboard/skip-link-missing.html', 'keyboard/focus-order-backward.html'];
    const scanned = await scan({ targets: pages.map((p) => fixtures.url(p)), session: browser });
    // A virtual screen reader question with every part of the screen reader block (#182 item 3).
    const spoken = createFinding({
      ruleId: 'at/reading-order',
      wcag: ['1.3.2'],
      tier: 'needs-review',
      confidence: 0.6,
      engine: 'engine-at',
      page: { url: fixtures.url(pages[0] as string) },
      target: { selector: 'main' },
      message:
        'A screen reader reads these items as "Pay", "Ship", but the page shows them as "Ship", "Pay".',
      question: 'Does reading these items in the order "Pay", "Ship" change their meaning?',
      evidence: {
        announcement: 'Pay / Ship',
        axTree: '- main:\n  - listitem: Pay\n  - listitem: Ship',
        data: {
          source: 'virtual-screen-reader',
          spokenOrder: ['Pay', 'Ship'],
          visualOrder: ['Ship', 'Pay'],
          landmarks: ['banner', 'main'],
          confirmedBy: 'voiceover',
        },
      },
    });
    const result = {
      ...scanned,
      findings: [...scanned.findings, spoken],
      summary: summarize([...scanned.findings, spoken]),
    };
    // A WCAG-EM sample (#183 item 4): both scanned pages and one the scan didn't load, so the
    // report has the sample section with every status.
    const sampled = [...pages.map((p) => fixtures.url(p)), fixtures.url('keyboard/ok.html')];
    const sample = parseSampleFile({
      site: fixtures.url(''),
      seed: 'dogfood',
      perTemplate: 1,
      randomShare: 0.1,
      pages: 12,
      templates: [
        {
          id: 't1',
          patterns: ['/keyboard/:slug'],
          members: Array.from({ length: 11 }, (_, i) => ({
            url: sampled[i] ?? fixtures.url(`keyboard/page-${i}.html`),
          })),
        },
        { id: 't2', patterns: ['/'], members: [{ url: fixtures.url('') }] },
      ],
      sample: [
        { url: sampled[0], template: 't1', reasons: ['template'] },
        { url: sampled[1], template: 't1', reasons: ['essential'] },
        { url: sampled[2], template: 't1', reasons: ['random'] },
      ],
    });
    let session = createSession({
      result,
      reportPath: 'report.json',
      tester: 'Demo Tester',
      sample,
    });
    session = markSamplePage(session, {
      url: sampled[0] as string,
      status: 'reviewed',
      note: 'Checked with the keyboard.',
      timeSpentMs: 30_000,
    });
    session = markSamplePage(session, { url: sampled[1] as string, status: 'skipped' });
    const [first, second, third, fourth] = session.findings;
    if (fourth) {
      // A verdict carried from an earlier review of the same pages (#178).
      const earlier = applyVerdict(
        createSession({ result, reportPath: 'report.json', tester: 'Sam', id: 'earlier' }),
        { findingId: fourth.id, verdict: 'confirmed', timeSpentMs: 5000 },
      );
      session = carryVerdicts(session, [earlier]).session;
      expect(session.verdicts[fourth.id]?.carried).toBeDefined();
    }
    if (first)
      session = applyVerdict(session, {
        findingId: first.id,
        verdict: 'confirmed',
        note: 'Confirmed with a keyboard.',
        timeSpentMs: 9000,
      });
    if (second)
      session = applyVerdict(session, {
        findingId: second.id,
        verdict: 'rejected',
        timeSpentMs: 12000,
      });
    if (third)
      session = applyVerdict(session, {
        findingId: third.id,
        verdict: 'skipped',
        timeSpentMs: 3000,
      });
    // A logged issue with the evidence guided review captures (#182): screenshots and the
    // accessibility tree from the fixture page, and a keyboard path, so the report shows them all.
    const opened = await browser.newPage({ name: 'desktop', width: 1280, height: 800 });
    let evidence: LoggedEvidence | undefined;
    try {
      await opened.page.goto(fixtures.url(pages[0] as string));
      const link = await opened.page.$('#site-header a');
      if (!link) throw new Error('fixture link missing');
      evidence = await captureLoggedEvidence(opened.page, link, '#site-header a', {
        screenshots: true,
      });
    } finally {
      await opened.close();
    }
    expect(evidence?.screenshot).toBeDefined();
    expect(evidence?.announcement).toContain('This element: link');
    session = addManualFinding(
      session,
      createManualFinding({
        page: { url: fixtures.url(pages[0] as string), state: 'default', viewport: 'desktop' },
        selector: '#site-header a',
        sc: '2.4.4',
        note: 'The link text "More" does not say where it goes.',
        tester: 'Demo Tester',
        evidence: {
          ...evidence,
          focusPath: [
            { index: 0, selector: '#site-nav a', name: 'Shoes' },
            { index: 1, selector: '#site-header a', role: 'link', name: 'Trail Shop' },
          ],
        },
      }),
    );
    session = recordRun(session, new Date(Date.now() - 60_000), new Date());
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-audit-'));
    const out = await writeSessionOutputs(dir, session, { name: 'clear-a11y', version: '0.1.0' });
    const auditHtml = await readFile(out.auditHtml, 'utf-8');
    expect(auditHtml).toContain('Issues logged by the tester');
    expect(auditHtml).toContain('<img class="shot"');
    expect(auditHtml).toContain('<img class="thumb"');
    expect(auditHtml).toContain('<pre class="ax">');
    expect(auditHtml).toContain('<dt>Screen reader</dt>');
    expect(auditHtml).toContain('when the issue was logged');
    // The page-title table (#203): every scanned page's title next to its main heading.
    expect(auditHtml).toContain('<h2 id="titles-h">Page titles</h2>');
    // The sample and its coverage (#183 item 4).
    expect(auditHtml).toContain('<h2 id="sample-h">Page sample (WCAG-EM)</h2>');
    const server = await startStaticServer({ root: dir });
    try {
      const audit = await scan({ targets: [server.url('audit.html')], session: browser });
      expect(audit.errors).toEqual([]);
      expect(describeAll(audit.findings)).toEqual([]);
    } finally {
      await server.close();
    }
  }, 240_000);
});
