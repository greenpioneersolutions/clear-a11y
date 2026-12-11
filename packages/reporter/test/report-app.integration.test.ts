import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  launchBrowser,
  startStaticServer,
  type BrowserSession,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import { firefox, webkit, type BrowserType } from 'playwright';
import { toHtml } from '../src/index.js';
import { hostileFinding, sampleFindings, sampleResult, XSS } from './sample.js';

/** 25 rules x 2 pages + the 3 sample findings: 28 problems, so the list has 2 pages of 20. */
function manyFindings(): Finding[] {
  const tiers: Tier[] = ['violation', 'likely', 'needs-review'];
  const out: Finding[] = [];
  for (let i = 0; i < 25; i++) {
    const tier = tiers[i % 3] as Tier;
    for (const url of ['http://127.0.0.1:4173/a.html', 'http://127.0.0.1:4173/b.html'])
      out.push(
        createFinding({
          ruleId: `test/rule-${String(i).padStart(2, '0')}`,
          wcag: ['1.4.3'],
          tier,
          confidence: 0.9,
          engine: 'engine-static',
          page: { url },
          target: { selector: `#el-${i}` },
          message: `Problem number ${i} on ${url}`,
          ...(tier === 'needs-review' ? { question: `Is element ${i} fine?` } : {}),
        }),
      );
  }
  return [...out, ...sampleFindings()];
}

const TOTAL = 53;

async function expectText(page: Page, selector: string, text: string): Promise<void> {
  await page.waitForFunction(
    ([sel, t]) => document.querySelector(sel as string)?.textContent?.includes(t as string),
    [selector, text],
    { timeout: 5_000 },
  );
}

const activeId = (page: Page) => page.evaluate(() => document.activeElement?.id ?? '');

describe('report app (integration)', () => {
  let server: StaticServer;
  let session: BrowserSession;
  let url: string;
  let hostileUrl: string;

  beforeAll(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-report-app-'));
    await writeFile(join(dir, 'report.html'), toHtml(sampleResult(manyFindings())));
    await writeFile(join(dir, 'hostile.html'), toHtml(sampleResult([hostileFinding()])));
    server = await startStaticServer({ root: dir });
    url = server.url('report.html');
    hostileUrl = server.url('hostile.html');
    session = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await session?.close();
    await server?.close();
  });

  async function open(hash = '', width = 1280, target = url) {
    const opened = await session.newPage({
      name: width < 600 ? 'reflow' : 'desktop',
      width,
      height: 800,
    });
    const errors: string[] = [];
    opened.page.on('pageerror', (e) => errors.push(e.message));
    opened.page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await opened.page.goto(target + hash);
    await opened.page.waitForSelector('html.ca-js');
    return { page: opened.page, close: () => opened.close(), errors };
  }

  it('turns the report into a sidebar app that opens on the summary', async () => {
    const { page, close, errors } = await open();
    try {
      expect(await page.locator('nav.toc').isVisible()).toBe(false);
      expect(await page.locator('.ca-store').isVisible()).toBe(false);
      expect(await page.getByRole('navigation', { name: 'Report sections' }).count()).toBe(1);
      expect(await page.locator('nav.ca-side [aria-current="page"]').textContent()).toBe('Summary');
      expect(await page.locator('#summary').isVisible()).toBe(true);
      expect(await page.locator('article.finding:visible').count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('pages through problems, keeps focus on the pager, and opens a problem', async () => {
    const { page, close, errors } = await open();
    try {
      await page.getByRole('link', { name: /^Findings \(/ }).click();
      await page.waitForFunction(() => document.activeElement?.id === 'ca-findings-h');
      expect(await page.locator('.ca-list .ca-row').count()).toBe(20);
      await expectText(page, '.ca-list [role="status"]', 'Showing 1–20 of 28 problems');
      await page.getByRole('button', { name: 'Next page' }).click();
      await expectText(page, '.ca-list [role="status"]', 'Showing 21–28 of 28 problems');
      expect(await page.locator('.ca-list .ca-row').count()).toBe(8);
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Next page');
      expect(
        await page.getByRole('button', { name: 'Next page' }).getAttribute('aria-disabled'),
      ).toBe('true');
      await page.locator('.ca-list .ca-row a').first().click();
      await page.waitForFunction(() => document.activeElement?.id === 'ca-detail-h');
      expect(await page.locator('.ca-detail article.finding').count()).toBe(1);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('steps through instances without moving focus', async () => {
    const { page, close } = await open(`#findings/problem/${encodeURIComponent('test/rule-00')}`);
    try {
      expect(await activeId(page)).toBe('ca-detail-h');
      await expectText(page, '.ca-stepper [role="status"]', 'Instance 1 of 2');
      const first = await page.locator('.ca-detail article.finding').getAttribute('id');
      await page.getByRole('button', { name: 'Next instance' }).click();
      await expectText(page, '.ca-stepper [role="status"]', 'Instance 2 of 2');
      expect(await page.locator('.ca-detail article.finding').getAttribute('id')).not.toBe(first);
      expect(new URL(page.url()).hash).toMatch(/^#findings\/problem\/test%2Frule-00\/\d+$/);
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Next instance');
    } finally {
      await close();
    }
  });

  it('opens old #finding-N and #question-N links in the right view', async () => {
    const { page, close } = await open('#finding-1');
    try {
      expect(await page.locator('.ca-detail #finding-1').isVisible()).toBe(true);
      expect(await activeId(page)).toBe('ca-detail-h');
      const question = await page.evaluate(
        () => document.querySelector('fieldset.question')?.id ?? '',
      );
      await page.evaluate((id) => {
        location.hash = id;
      }, `#${question}`);
      await page.waitForFunction((id) => document.activeElement?.id === id, question);
      expect(await page.locator(`.ca-view #${question}`).isVisible()).toBe(true);
    } finally {
      await close();
    }
  });

  it('focuses the question on first load of a #question-N link', async () => {
    const first = await open();
    const question = await first.page.evaluate(
      () => document.querySelector('fieldset.question')?.id ?? '',
    );
    await first.close();
    expect(question).toMatch(/^question-\d+$/);
    const { page, close } = await open(`#${question}`);
    try {
      await page.waitForFunction((id) => document.activeElement?.id === id, question);
      expect(await page.locator(`.ca-view #${question}`).isVisible()).toBe(true);
    } finally {
      await close();
    }
  });

  it('skips to the report without replacing the route in the URL', async () => {
    const route = '#findings/problem/test%2Frule-07';
    const { page, close, errors } = await open(route);
    try {
      await page.focus('a.skip-link');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.activeElement?.id === 'main');
      expect(new URL(page.url()).hash).toBe(route);
      await page.reload();
      await page.waitForSelector('html.ca-js');
      expect(new URL(page.url()).hash).toBe(route);
      expect(await page.locator('#ca-detail-h').textContent()).toBe('Rule 07');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('opens #tier-violation with the tier filter set to Violation', async () => {
    const { page, close } = await open('#tier-violation');
    try {
      expect(await page.locator('#ca-tier').inputValue()).toBe('violation');
      await expectText(page, '#ca-list-h', 'Problems (10)');
    } finally {
      await close();
    }
  });

  it('opens a search result for a group outside the tier filter', async () => {
    const { page, close, errors } = await open('#findings');
    try {
      await page.selectOption('#ca-tier', 'violation');
      await expectText(page, '#ca-list-h', 'Problems (10)');
      await page.keyboard.press('ControlOrMeta+k');
      await page.waitForSelector('dialog.ca-palette[open]');
      // form.html has one finding, and it is likely, so its page group is outside Violation.
      await page.keyboard.type('form.html');
      await expectText(page, '.ca-palette [role="status"]', 'result');
      expect(await page.locator('#ca-opt-0 .ca-kind').textContent()).toBe('Page');
      await page.keyboard.press('Enter');
      await page.waitForSelector('dialog.ca-palette:not([open])', { state: 'attached' });
      await page.waitForFunction(() => document.activeElement?.id === 'ca-detail-h');
      expect(await page.locator('.ca-detail article.finding').count()).toBe(1);
      expect(await page.locator('#ca-tier').inputValue()).toBe('all');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('saves review answers after the app moves the review form', async () => {
    const { page, close } = await open('#review-queue');
    try {
      const first = page.locator('.ca-view fieldset.question').first();
      const findingId = await first.getAttribute('data-finding-id');
      await first.getByLabel('No').check();
      await expectText(page, '#review-status', 'Saved in this browser.');
      expect(await page.getByRole('button', { name: 'Download answers (JSON)' }).isVisible()).toBe(
        true,
      );
      await page.reload();
      await page.waitForSelector('html.ca-js');
      const again = page.locator(`fieldset[data-finding-id="${findingId}"]`);
      expect(await again.getByLabel('No').isChecked()).toBe(true);
    } finally {
      await close();
    }
  });

  it('prints the whole plain report, then restores the app and focus', async () => {
    const { page, close } = await open(`#findings/problem/${encodeURIComponent('test/rule-00')}`);
    try {
      // Focus a link inside the borrowed article, which printing moves out of the app and back.
      await page.locator('.ca-detail article.finding a[href]').first().focus();
      await page.evaluate(() => document.activeElement?.setAttribute('data-was-focused', ''));
      await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
      await page.emulateMedia({ media: 'print' });
      expect(await page.locator('article.finding:visible').count()).toBe(TOTAL);
      expect(await page.locator('.ca-host').isVisible()).toBe(false);
      await page.emulateMedia({ media: 'screen' });
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      expect(await page.locator('.ca-detail article.finding').count()).toBe(1);
      expect(
        await page.evaluate(() => document.activeElement?.hasAttribute('data-was-focused')),
      ).toBe(true);
    } finally {
      await close();
    }
  });

  it('shows the list or the detail at 320 px, with a way back', async () => {
    const { page, close } = await open(
      `#findings/problem/${encodeURIComponent('test/rule-00')}`,
      320,
    );
    try {
      expect(await page.locator('.ca-list').isVisible()).toBe(false);
      expect(await page.locator('.ca-detail').isVisible()).toBe(true);
      await page.getByRole('button', { name: 'Back to the list' }).click();
      // Focus goes back to the row of the problem that was open, not to the top of the list.
      await page.waitForFunction(
        (href) => document.activeElement?.getAttribute('href') === href,
        `#findings/problem/${encodeURIComponent('test/rule-00')}`,
      );
      expect(await page.locator('.ca-list').isVisible()).toBe(true);
      expect(await page.locator('.ca-detail').isVisible()).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    } finally {
      await close();
    }
  });

  it('goes back to the page and row of the problem that was open, at 320 px', async () => {
    // A problem on the second page of the list.
    const wide = await open('#findings');
    await wide.page.getByRole('button', { name: 'Next page' }).click();
    await expectText(wide.page, '.ca-list [role="status"]', 'Showing 21–28 of 28 problems');
    const href = (await wide.page.locator('.ca-list .ca-row a').nth(2).getAttribute('href')) ?? '';
    await wide.close();
    expect(href).toMatch(/^#findings\/problem\//);

    const { page, close, errors } = await open(href, 320);
    // Record every status the list shows, to catch page 1 flashing before page 2.
    await page.evaluate(() => {
      const w = window as unknown as { seen: string[] };
      w.seen = [];
      new MutationObserver(() => {
        const t = document.querySelector('.ca-list [role="status"]')?.textContent;
        if (t && w.seen[w.seen.length - 1] !== t) w.seen.push(t);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    try {
      await page.getByRole('button', { name: 'Back to the list' }).click();
      await page.waitForFunction((h) => document.activeElement?.getAttribute('href') === h, href);
      expect(await page.locator('.ca-list').isVisible()).toBe(true);
      await expectText(page, '.ca-list [role="status"]', 'Showing 21–28 of 28 problems');
      const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
      expect(seen.filter((t) => t.includes('Showing 1–20'))).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('remembers the Group choice in this browser', async () => {
    const { page, close } = await open('#findings');
    try {
      await page.getByLabel('Page', { exact: true }).check();
      await expectText(page, '#ca-list-h', 'Pages (3)');
      expect(await page.evaluate(() => document.activeElement?.getAttribute('value'))).toBe('page');
      await page.goto(url + '#summary');
      await page.reload();
      await page.waitForSelector('html.ca-js');
      await page.getByRole('link', { name: /^Findings \(/ }).click();
      expect(await page.getByLabel('Page', { exact: true }).isChecked()).toBe(true);
      await page.getByLabel('Problem', { exact: true }).check(); // leave the default for other tests
    } finally {
      await close();
    }
  });

  it('marks the sidebar entry that was activated as current', async () => {
    const { page, close } = await open('#findings');
    const current = page.locator('nav.ca-side [aria-current="page"]');
    try {
      await page.getByLabel('WCAG', { exact: true }).check();
      await expectText(page, 'nav.ca-side [aria-current="page"]', 'WCAG');
      // The saved grouping is now WCAG, but "Findings" was the entry activated.
      await page.getByRole('link', { name: /^Findings \(/ }).click();
      await expectText(page, 'nav.ca-side [aria-current="page"]', 'Findings (');
      expect(await current.count()).toBe(1);
      await page.getByLabel('Problem', { exact: true }).check(); // leave the default for other tests
    } finally {
      await close();
    }
  });

  it('keeps hostile page text as text', async () => {
    const { page, close, errors } = await open('#findings', 1280, hostileUrl);
    let dialogs = 0;
    page.on('dialog', async (d) => {
      dialogs++;
      await d.dismiss();
    });
    try {
      await page.locator('.ca-list .ca-row a').first().click();
      await page.waitForSelector('.ca-detail article.finding');
      expect(await page.locator('.ca-host img').count()).toBe(0);
      expect(await page.locator('.ca-host script').count()).toBe(0);
      expect(dialogs).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('opens search with ControlOrMeta+K, moves with arrows and opens with Enter', async () => {
    const { page, close, errors } = await open();
    try {
      await page.keyboard.press('ControlOrMeta+k');
      await page.waitForSelector('dialog.ca-palette[open]');
      expect(await activeId(page)).toBe('ca-q');
      expect(await page.getAttribute('#ca-q', 'aria-expanded')).toBe('false');
      await page.keyboard.type('rule-07');
      await expectText(page, '.ca-palette [role="status"]', 'result');
      expect(await page.getAttribute('#ca-q', 'aria-expanded')).toBe('true');
      expect(await page.getAttribute('#ca-q', 'aria-activedescendant')).toBe('ca-opt-0');
      await page.keyboard.press('ArrowDown');
      expect(await page.getAttribute('#ca-q', 'aria-activedescendant')).toBe('ca-opt-1');
      expect(await page.getAttribute('#ca-opt-1', 'aria-selected')).toBe('true');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      await page.waitForSelector('dialog.ca-palette:not([open])', { state: 'attached' });
      expect(decodeURIComponent(new URL(page.url()).hash)).toBe('#findings/problem/test/rule-07');
      await page.waitForFunction(() => document.activeElement?.id === 'ca-detail-h');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  it('closes search with Escape and returns focus to the button', async () => {
    const { page, close } = await open();
    try {
      await page.getByRole('button', { name: /^Search the report/ }).click();
      await page.waitForSelector('dialog.ca-palette[open]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog.ca-palette:not([open])', { state: 'attached' });
      expect(
        await page.evaluate(() => document.activeElement?.classList.contains('ca-search-btn')),
      ).toBe(true);
    } finally {
      await close();
    }
  });

  it('opens search from the physical K key on a non-Latin layout, not on Dvorak', async () => {
    const { page, close } = await open();
    // What the browser sends on these layouts; Playwright's keyboard always sends a Latin key.
    const press = (key: string, code: string) =>
      page.evaluate(
        ([k, c]) => {
          const e = new KeyboardEvent('keydown', {
            key: k,
            code: c,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          });
          document.body.dispatchEvent(e);
          return e.defaultPrevented;
        },
        [key, code],
      );
    try {
      // Dvorak: the physical K key types "t", and Ctrl+T must stay the browser's.
      expect(await press('t', 'KeyK')).toBe(false);
      expect(await page.locator('dialog.ca-palette[open]').count()).toBe(0);
      // Russian: the physical K key types "л".
      expect(await press('л', 'KeyK')).toBe(true);
      await page.waitForSelector('dialog.ca-palette[open]');
    } finally {
      await close();
    }
  });

  it('returns focus to the sidebar link that was focused when ⌘K opened search', async () => {
    const { page, close } = await open();
    try {
      const link = page.locator('nav.ca-side a', { hasText: /^Findings/ });
      await link.focus();
      await page.keyboard.press('ControlOrMeta+k');
      await page.waitForSelector('dialog.ca-palette[open]');
      expect(await activeId(page)).toBe('ca-q');
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog.ca-palette:not([open])', { state: 'attached' });
      expect(
        await page.evaluate(() => {
          const a = document.activeElement;
          return a?.closest('nav.ca-side') !== null && a?.textContent?.startsWith('Findings');
        }),
      ).toBe(true);
    } finally {
      await close();
    }
  });

  it('wraps the arrow keys from the last result to the first and back', async () => {
    const { page, close } = await open();
    try {
      await page.keyboard.press('ControlOrMeta+k');
      await page.waitForSelector('dialog.ca-palette[open]');
      await page.keyboard.type('rule-07');
      await expectText(page, '.ca-palette [role="status"]', 'result');
      const count = await page.locator('#ca-options [role="option"]').count();
      expect(count).toBeGreaterThan(1);
      const last = `ca-opt-${count - 1}`;
      expect(await page.getAttribute('#ca-q', 'aria-activedescendant')).toBe('ca-opt-0');
      await page.keyboard.press('ArrowUp');
      expect(await page.getAttribute('#ca-q', 'aria-activedescendant')).toBe(last);
      expect(await page.getAttribute(`#${last}`, 'aria-selected')).toBe('true');
      expect(await page.getAttribute('#ca-opt-0', 'aria-selected')).toBe('false');
      await page.keyboard.press('ArrowDown');
      expect(await page.getAttribute('#ca-q', 'aria-activedescendant')).toBe('ca-opt-0');
      expect(await page.getAttribute('#ca-opt-0', 'aria-selected')).toBe('true');
    } finally {
      await close();
    }
  });

  it('opens a result with the pointer and shows "No matches." for nothing', async () => {
    const { page, close } = await open();
    try {
      await page.keyboard.press('ControlOrMeta+k');
      await page.keyboard.type('zzzz');
      await expectText(page, '.ca-palette [role="status"]', 'No matches.');
      expect(await page.locator('#ca-options').isVisible()).toBe(false);
      await page.fill('#ca-q', 'image');
      await page.locator('#ca-opt-0').click();
      await page.waitForSelector('dialog.ca-palette:not([open])', { state: 'attached' });
      expect(decodeURIComponent(new URL(page.url()).hash)).toBe(
        '#findings/problem/static/image-alt',
      );
    } finally {
      await close();
    }
  });

  it('keeps the search field in view while typing at 320 by 256 px; arrows reveal results', async () => {
    const opened = await session.newPage({ name: 'reflow', width: 320, height: 256 });
    const page = opened.page;
    // Fully inside the dialog's visible box, so neither clipped nor scrolled out.
    const inDialog = (selector: string) =>
      page.evaluate((sel) => {
        const d = document.querySelector('dialog.ca-palette')!.getBoundingClientRect();
        const r = document.querySelector(sel)!.getBoundingClientRect();
        return r.top >= d.top && r.bottom <= d.bottom;
      }, selector);
    try {
      await page.goto(url);
      await page.waitForSelector('html.ca-js');
      await page.keyboard.press('ControlOrMeta+k');
      await page.waitForSelector('dialog.ca-palette[open]');
      await page.keyboard.type('rule');
      await expectText(page, '.ca-palette [role="status"]', 'result');
      expect(await inDialog('#ca-palette-h')).toBe(true);
      expect(await inDialog('#ca-q')).toBe(true);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      expect(await page.getAttribute('#ca-q', 'aria-activedescendant')).toBe('ca-opt-2');
      expect(await inDialog('#ca-opt-2')).toBe(true);
    } finally {
      await opened.close();
    }
  });

  it('shows hostile page text in search results as text', async () => {
    const { page, close, errors } = await open('', 1280, hostileUrl);
    let dialogs = 0;
    page.on('dialog', async (d) => {
      dialogs++;
      await d.dismiss();
    });
    try {
      await page.keyboard.press('ControlOrMeta+k');
      await page.keyboard.type('alert');
      await expectText(page, '.ca-palette [role="status"]', 'result');
      expect(await page.locator('#ca-options img, #ca-options script').count()).toBe(0);
      // The markup shows literally, as text, in the options: the page's URL as a title, and the
      // finding's selector in its subtitle.
      const titles = await page.locator('#ca-options .ca-opt-title').allTextContents();
      expect(titles).toContain(XSS.js);
      const subtitles = await page.locator('#ca-options .ca-meta').allTextContents();
      expect(subtitles.some((t) => t.includes(XSS.attr))).toBe(true);
      expect(dialogs).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });
});

// The app puts focus back on a fragment's target after the browser handles the fragment on load
// (Chromium drops it to <body>). Engines differ there, so check Firefox and WebKit too. CI installs
// both in the main job; without them these skip, like the PDF tests without veraPDF.
const OTHER_ENGINES: ReadonlyArray<[string, BrowserType]> = [
  ['Firefox', firefox],
  ['WebKit', webkit],
];

for (const [label, engine] of OTHER_ENGINES) {
  describe.skipIf(!existsSync(engine.executablePath()))(
    `report app fragment focus on first load (integration, ${label})`,
    () => {
      let server: StaticServer;
      let browser: Awaited<ReturnType<BrowserType['launch']>>;
      let url: string;
      let question: string;

      beforeAll(async () => {
        const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-report-app-engines-'));
        await writeFile(join(dir, 'report.html'), toHtml(sampleResult(manyFindings())));
        server = await startStaticServer({ root: dir });
        url = server.url('report.html');
        browser = await engine.launch();
        const page = await browser.newPage();
        await page.goto(url);
        question = await page.evaluate(() => document.querySelector('fieldset.question')?.id ?? '');
        await page.close();
      }, 120_000);

      afterAll(async () => {
        await browser?.close();
        await server?.close();
      });

      async function focusAfterLoad(hash: string, expected: string): Promise<void> {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        try {
          await page.goto(url + hash);
          await page.waitForSelector('html.ca-js');
          await page.waitForFunction((id) => document.activeElement?.id === id, expected, {
            timeout: 5_000,
          });
        } finally {
          await page.close();
        }
      }

      it('focuses the detail heading for #finding-N', async () => {
        await focusAfterLoad('#finding-1', 'ca-detail-h');
      });

      it('focuses the question for #question-N', async () => {
        expect(question).toMatch(/^question-\d+$/);
        await focusAfterLoad(`#${question}`, question);
      });
    },
  );
}
