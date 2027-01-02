import { expectFinding, expectNoFinding, type OpenFixtureOptions } from '@clear-a11y/test-utils';
import { createAtEngine } from '../src/index.js';
import { readWithVirtualScreenReader } from '../src/lib/virtual-reader.js';
import { atFixtures } from './at-fixtures.js';

// engine-at's checks, part 2 of 2 (part 1 is engine.integration.test.ts): the virtual screen
// reader, structure and sequence, content language, headings and labels, and toggles.
const { harness, scan } = atFixtures();

describe('engine-at (integration, reading)', () => {
  describe('virtual screen reader', () => {
    const VIRTUAL = new Set([
      'at/reading-order',
      'at/heading-outline',
      'at/landmark-navigation',
      'at/announcement-redundant',
      'at/announcement-order',
    ]);
    const virtual = async (page: string, options?: OpenFixtureOptions) =>
      (await scan(page, options))
        .filter((f) => VIRTUAL.has(f.ruleId))
        .map((f) => `${f.ruleId} ${f.target.selector} ${f.tier} [${f.wcag.join(',')}]`);

    it.each([
      // Numbered steps read out of sequence: the change of meaning is clear, so likely.
      ['at/reading-order.html', ['at/reading-order #return-steps likely [1.3.2]']],
      // Floats and absolute positioning, compared by where the boxes are on screen.
      [
        'at/reading-order-float.html',
        [
          'at/reading-order #care-steps needs-review [1.3.2]',
          'at/reading-order #offer needs-review [1.3.2]',
        ],
      ],
      ['at/reading-order-float-ok.html', []],
      // A sentence split by the reading order: still a question, about the two halves.
      ['at/reading-order-sentence.html', ['at/reading-order #delivery-note needs-review [1.3.2]']],
      ['at/reading-order-sentence-ok.html', []],
      // A lone order: -1 draws a warning ahead of the steps it refers to: compared with the
      // unmoved steps (#199). A lone move that keeps its place, or moves only decoration, is fine.
      ['at/reading-order-lone.html', ['at/reading-order #reset-steps needs-review [1.3.2]']],
      ['at/reading-order-lone-ok.html', []],
      [
        'at/heading-outline.html',
        [
          'at/heading-outline #specs-heading needs-review [1.3.1]',
          'at/heading-outline #reviews-heading likely [1.3.1,2.4.6]',
        ],
      ],
      ['at/landmark-navigation.html', ['at/landmark-navigation #footer-nav needs-review [1.3.1]']],
      [
        'at/announcement-redundant.html',
        [
          'at/announcement-redundant #basket-link needs-review [1.1.1]',
          'at/announcement-redundant #photo-jane needs-review [1.1.1]',
        ],
      ],
      ['at/announcement-order.html', ['at/announcement-order #deal-lamp likely [1.3.2]']],
    ])('finds the seeded barrier on %s', async (page, expected) => {
      expect((await virtual(page)).sort()).toEqual([...expected].sort());
    });

    // Buttons, links and labelled fields moved on their own say what they are wherever they are
    // read: their order is a Tab order question for engine-keyboard (2.4.3), not 1.3.2.
    it.each([
      'keyboard/focus-order-backward.html',
      'keyboard/focus-order-row-reverse.html',
      'keyboard/focus-order-rtl.html',
    ])('asks nothing about controls moved on their own on %s', async (page) => {
      expect((await scan(page)).filter((f) => f.ruleId === 'at/reading-order')).toEqual([]);
    });

    it('names the two halves of a sentence the reading order splits', async () => {
      const f = (await scan('at/reading-order-sentence.html')).find(
        (x) => x.ruleId === 'at/reading-order',
      );
      expect(f?.evidence.data).toMatchObject({
        meaning: 'continuation',
        from: 'If nobody is home to sign for it after three attempts,',
      });
      expect(f?.question).toMatch(/\?$/);
    });

    it('carries what the screen reader would say as evidence, and is never a violation', async () => {
      const findings = (await scan('at/reading-order.html')).filter((f) => VIRTUAL.has(f.ruleId));
      const [f] = findings;
      expect(f?.evidence.announcement).toBe(
        'Step 3: Drop the parcel at any post office. / Step 2: Print the label we email you. / Step 1: Choose the item and the reason for returning it.',
      );
      expect(f?.evidence.data).toMatchObject({
        source: 'virtual-screen-reader',
        reorderedBy: 'flex-direction: column-reverse',
      });
      expect(f?.question).toBeUndefined();
      const float = (await scan('at/reading-order-float.html')).find(
        (x) => x.ruleId === 'at/reading-order' && x.target.selector === '#care-steps',
      );
      expect(float?.evidence.data).toMatchObject({
        reorderedBy: 'float: right',
        spokenOrder: ['Moisturise', 'Exfoliate', 'Cleanse'],
        visualOrder: ['Cleanse', 'Exfoliate', 'Moisturise'],
      });
      expect(float?.question).toMatch(/\?$/);
      const order = (await scan('at/announcement-order.html')).find(
        (x) => x.ruleId === 'at/announcement-order',
      );
      expect(order?.evidence.announcement).toBe('link, Desk lamp Save 20%');
      expect(order?.evidence.data).toMatchObject({
        spokenParts: ['Desk lamp', 'Save 20%'],
        visualParts: ['Save 20%', 'Desk lamp'],
      });
    });

    it("records each item's box and takes a crop around them, for the report's numbers (#199)", async () => {
      const cases: Array<[string, string, string]> = [
        ['at/reading-order.html', 'at/reading-order', 'spokenOrder'],
        ['at/reading-order-float-columns.html', 'at/reading-order', 'spokenOrder'],
        ['at/announcement-order.html', 'at/announcement-order', 'spokenParts'],
        ['at/layout-table-reading-order.html', 'at/layout-table-reading-order', 'linearReading'],
      ];
      for (const [page, ruleId, order] of cases) {
        const f = (await scan(page)).find((x) => x.ruleId === ruleId);
        const data = f?.evidence.data ?? {};
        const boxes = data['itemBoxes'] as Array<{
          x: number;
          y: number;
          width: number;
          height: number;
        }>;
        const read = data[order] as string[];
        expect(boxes, page).toHaveLength(Math.min(read.length, 30));
        for (const b of boxes) {
          expect(b.width, page).toBeGreaterThan(0);
          expect(b.height, page).toBeGreaterThan(0);
        }
        expect(f?.evidence.screenshot, page).toMatch(/^memory:/);
        const clip = data['screenshotClip'] as {
          x: number;
          y: number;
          width: number;
          height: number;
        };
        // The crop holds every box.
        for (const b of boxes) {
          expect(b.x, page).toBeGreaterThanOrEqual(clip.x);
          expect(b.y, page).toBeGreaterThanOrEqual(clip.y);
          expect(b.x + b.width, page).toBeLessThanOrEqual(clip.x + clip.width);
          expect(b.y + b.height, page).toBeLessThanOrEqual(clip.y + clip.height);
        }
      }
      // Off with screenshots.
      const off = (
        await scan('at/reading-order.html', { config: { output: { screenshots: false } } })
      ).find((x) => x.ruleId === 'at/reading-order');
      expect(off?.evidence.screenshot).toBeUndefined();
      expect(off?.evidence.data?.['screenshotClip']).toBeUndefined();
      expect(off?.evidence.data?.['itemBoxes']).toBeDefined();
    });

    it('can be turned off', async () => {
      expect(
        await virtual('at/heading-outline.html', {
          config: { at: { virtualScreenReader: false } },
        }),
      ).toEqual([]);
    });

    it('reads a page whose Content-Security-Policy forbids inline scripts', async () => {
      const fx = await harness.open('blank.html');
      await fx.page.setContent(`<!doctype html><html lang="en"><head><title>CSP</title>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
        </head><body><nav></nav><nav></nav><main><h1>Shop</h1></main></body></html>`);
      const findings = await createAtEngine().run(fx.ctx);
      expect(findings.map((f) => f.ruleId)).toContain('at/landmark-navigation');
    });

    it("doesn't read a <button>'s value, as real screen readers don't", async () => {
      const fx = await harness.open('blank.html');
      await fx.page.setContent(`<!doctype html><html lang="en"><head><title>Store</title></head>
        <body><main><h1>Choose your store</h1><form method="dialog">
        <button type="submit" value="use">Use this store</button>
        <button type="submit" value="cancel">Cancel</button></form></main></body></html>`);
      const reading = await readWithVirtualScreenReader(fx.page, { maxStops: 200 });
      const cancel = reading.items.find((i) => i.phrase.startsWith('button, Cancel'));
      expect(cancel).toBeDefined();
      expect(cancel?.phrase).not.toMatch(/, cancel\b/);
      expect(reading.items.some((i) => 'buttonValue' in i)).toBe(false);
      const findings = await createAtEngine().run(fx.ctx);
      expect(findings.filter((f) => f.ruleId === 'at/announcement-redundant')).toEqual([]);
    });

    // #88: the reader's cursor stops moving on a page with nothing to read, and wraps inside
    // an open modal dialog; neither ever says "end of document", so both used to hit the cap.
    describe('ends the reading when the cursor stops moving or wraps (#88)', () => {
      const NOTHING_TO_READ = `<!doctype html><html lang="en"><head><title>Empty</title></head>
        <body><title></title></body></html>`;
      const OPEN_MODAL = `<!doctype html><html lang="en"><head><title>Modal</title></head><body>
        <div role="dialog" aria-modal="true" aria-label="Sign in">
          <label>Email <input></label><button>Close</button>
        </div>
        <p>Behind the dialog.</p></body></html>`;

      const read = async (html: string) => {
        const fx = await harness.open('blank.html');
        await fx.page.setContent(html);
        return { fx, reading: await readWithVirtualScreenReader(fx.page, { maxStops: 1_500 }) };
      };

      it('reads a page with nothing to read once and stops', async () => {
        const { reading } = await read(NOTHING_TO_READ);
        expect(reading.truncated).toBe(false);
        expect(reading.items.map((i) => i.phrase)).toEqual(['document']);
      });

      it('reads an open modal dialog once and stops at its end', async () => {
        const { reading } = await read(OPEN_MODAL);
        expect(reading.truncated).toBe(false);
        const phrases = reading.items.map((i) => i.phrase);
        expect(phrases.filter((p) => p.startsWith('dialog, Sign in'))).toHaveLength(1);
        expect(phrases.at(-1)).toMatch(/^end of dialog, Sign in/);
      });

      it.each([
        ['nothing to read', NOTHING_TO_READ],
        ['an open modal dialog', OPEN_MODAL],
      ])('reports no cap on a page with %s', async (_, html) => {
        const fx = await harness.open('blank.html');
        await fx.page.setContent(html);
        const seen: string[] = [];
        await createAtEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
        expect(seen).toEqual([]);
      });

      it('still reports cap when a page really is longer than the limit', async () => {
        const fx = await harness.open('blank.html', { config: { at: { virtualMaxStops: 5 } } });
        await fx.page.setContent(`<!doctype html><html lang="en"><head><title>Long</title></head>
          <body><main>${'<p>Line</p>'.repeat(20)}</main></body></html>`);
        const seen: string[] = [];
        await createAtEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
        expect(seen).toContain('cap');
      });
    });
  });

  describe('structure shown only by styling (1.3.1)', () => {
    it('finds text styled as headings, and leaves real headings and bold text alone', async () => {
      const findings = await scan('at/fake-heading.html');
      for (const selector of ['#plots-title', '#water-title']) {
        const f = expectFinding(findings, { ruleId: 'at/fake-heading', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.question).toBeTruthy();
      }
      expect(findings.filter((f) => f.ruleId === 'at/fake-heading')).toHaveLength(2);
      expect(await scan('at/fake-heading-ok.html')).toEqual([]);
    });

    it('finds bullet lines split by <br> and numbered paragraphs, and leaves real lists alone', async () => {
      const findings = await scan('at/fake-list.html');
      const bullets = expectFinding(findings, { ruleId: 'at/fake-list', selector: '#ingredients' });
      expect(bullets.tier).toBe('likely');
      expect(bullets.evidence.data?.['items']).toEqual([
        '• 100 g plain flour',
        '• 2 large eggs',
        '• 300 ml milk',
      ]);
      const steps = expectFinding(findings, { ruleId: 'at/fake-list', selector: '#method' });
      expect(steps.evidence.data?.['marker']).toBe('1.');
      expect(await scan('at/fake-list-ok.html')).toEqual([]);
    });

    it('finds header rows made of <td> cells, in <thead>, bold or shaded', async () => {
      const findings = await scan('at/table-header-not-marked.html');
      const thead = expectFinding(findings, {
        ruleId: 'at/table-header-not-marked',
        selector: '#sessions',
      });
      expect(thead.tier).toBe('likely');
      expect(thead.evidence.data?.['reason']).toBe('thead');
      const shaded = expectFinding(findings, {
        ruleId: 'at/table-header-not-marked',
        selector: '#prices',
      });
      expect(shaded.evidence.data?.['reason']).toBe('background');
      // The known seeded miss (PROGRESS.md): a bold first row of <td>.
      expectFinding(await scan('wcag/1-3-1-info-relationships.html'), {
        ruleId: 'at/table-header-not-marked',
        selector: '#delivery-table',
      });
      expect(await scan('at/table-header-not-marked-ok.html')).toEqual([]);
    });

    it('finds a first column of row names made of <td> cells, bold or shaded (F91)', async () => {
      const findings = await scan('at/row-header-not-marked.html');
      const bold = expectFinding(findings, {
        ruleId: 'at/row-header-not-marked',
        selector: '#fares',
      });
      expect(bold.tier).toBe('likely');
      expect(bold.evidence.data?.['reason']).toBe('bold');
      expect(bold.evidence.data?.['rowHeaders']).toEqual(['Adult', 'Child', 'Family']);
      const shaded = expectFinding(findings, {
        ruleId: 'at/row-header-not-marked',
        selector: '#timetable',
      });
      expect(shaded.evidence.data?.['reason']).toBe('background');
      expect(await scan('at/row-header-not-marked-ok.html')).toEqual([]);
    });

    it('finds header cells with no text over data cells', async () => {
      const findings = await scan('at/table-header-empty.html');
      const actions = expectFinding(findings, {
        ruleId: 'at/table-header-empty',
        selector: '#orders-actions',
      });
      expect(actions.tier).toBe('likely');
      expect(actions.evidence.data?.['cells']).toBe(2);
      expectFinding(findings, { ruleId: 'at/table-header-empty', selector: '#stock-head' });
      expect(findings.filter((f) => f.ruleId === 'at/table-header-empty')).toHaveLength(2);
      expect(await scan('at/table-header-empty-ok.html')).toEqual([]);
    });

    it('finds a table inside a header cell, and leaves one inside a data cell alone', async () => {
      const f = expectFinding(await scan('at/table-header-nested-table.html'), {
        ruleId: 'at/table-header-nested-table',
        selector: '#holiday-head',
      });
      expect(f.tier).toBe('likely');
      expect(await scan('at/table-header-nested-table-ok.html')).toEqual([]);
    });

    it('finds an ARIA column header with no cells under it (ACT d0f69e)', async () => {
      const findings = await scan('at/column-header-no-cells.html');
      const f = expectFinding(findings, {
        ruleId: 'at/column-header-no-cells',
        selector: '#checkout-head',
      });
      expect(f.tier).toBe('likely');
      expect(f.target.name).toBe('Check-out');
      expect(findings.filter((x) => x.ruleId === 'at/column-header-no-cells')).toHaveLength(1);
      expect(await scan('at/column-header-no-cells-ok.html')).toEqual([]);
    });

    it('asks about layout tables that carry <th>, <caption> or summary (F46)', async () => {
      const findings = await scan('at/layout-table-header-markup.html');
      const signup = expectFinding(findings, {
        ruleId: 'at/layout-table-header-markup',
        selector: '#signup-layout',
      });
      expect(signup.tier).toBe('needs-review');
      expect(signup.question).toBeTruthy();
      expect(signup.evidence.data?.['reason']).toBe('layout-signals');
      const banner = expectFinding(findings, {
        ruleId: 'at/layout-table-header-markup',
        selector: '#season-banner',
      });
      expect(banner.evidence.data?.['reason']).toBe('single-cell');
      const visit = expectFinding(findings, {
        ruleId: 'at/layout-table-header-markup',
        selector: '#visit-layout',
      });
      expect(visit.evidence.data).toMatchObject({ reason: 'presentation', markup: ['<caption>'] });
      expect(await scan('at/layout-table-header-markup-ok.html')).toEqual([]);
    });

    it('finds field hints the field does not reference, and accepts linked hints', async () => {
      const findings = await scan('at/hint-not-associated.html');
      const postcode = expectFinding(findings, {
        ruleId: 'at/hint-not-associated',
        selector: '#card-postcode',
      });
      expect(postcode.tier).toBe('needs-review');
      expect(postcode.evidence.data?.['hint']).toBe('For example, AB1 2CD');
      expectFinding(findings, { ruleId: 'at/hint-not-associated', selector: '#card-pin' });
      expect(await scan('at/hint-not-associated-ok.html')).toEqual([]);
    });

    it('finds words inserted with CSS, once per text, and leaves decoration alone', async () => {
      const findings = await scan('at/css-generated-content.html');
      const opening = expectFinding(findings, {
        ruleId: 'at/css-generated-content',
        selector: '#opening',
      });
      expect(opening.tier).toBe('needs-review');
      expect(opening.evidence.data?.['text']).toBe('8am, seven days a week');
      const vegan = expectFinding(findings, {
        ruleId: 'at/css-generated-content',
        selector: '#soup',
      });
      expect(vegan.evidence.data?.['elements']).toHaveLength(2);
      expect(findings.filter((f) => f.ruleId === 'at/css-generated-content')).toHaveLength(2);
      expect(await scan('at/css-generated-content-ok.html')).toEqual([]);
    });
  });

  describe('meaningful sequence in the text itself (1.3.2, #199)', () => {
    it('finds words spelled with spaces between their letters (F32)', async () => {
      const findings = await scan('at/spaced-letters.html');
      const sale = expectFinding(findings, {
        ruleId: 'at/spaced-letters',
        selector: '#sale-banner',
      });
      expect(sale.tier).toBe('likely');
      expect(sale.evidence.data).toMatchObject({ text: 'S A L E', word: 'SALE' });
      const menu = expectFinding(findings, {
        ruleId: 'at/spaced-letters',
        selector: '#menu-heading',
      });
      expect(menu.evidence.data?.['word']).toBe('MENU');
      expect(await scan('at/spaced-letters-ok.html')).toEqual([]);
    });

    it('asks about tables and columns made of spaces (F33, F34)', async () => {
      const findings = await scan('at/whitespace-layout.html');
      const times = expectFinding(findings, {
        ruleId: 'at/whitespace-layout',
        selector: '#opening-times',
      });
      expect(times.tier).toBe('needs-review');
      expect(times.question).toBeTruthy();
      expect(times.evidence.data).toMatchObject({ kind: 'table', columns: [12, 20] });
      const columns = expectFinding(findings, {
        ruleId: 'at/whitespace-layout',
        selector: '#library-columns',
      });
      expect(columns.evidence.data?.['kind']).toBe('columns');
      expect(await scan('at/whitespace-layout-ok.html')).toEqual([]);
    });

    it('asks about layout tables that break a sentence or numbered steps read row by row (F49)', async () => {
      const findings = await scan('at/layout-table-reading-order.html');
      const news = expectFinding(findings, {
        ruleId: 'at/layout-table-reading-order',
        selector: '#news-layout',
      });
      expect(news.tier).toBe('needs-review');
      expect(news.evidence.data).toMatchObject({
        kind: 'sentence',
        linearReading: [
          'The village fete returns on Saturday with a dog show, a cake stall and',
          'Parking',
          'a tug of war between the two pubs. Entry is free.',
          'Park in the school field from 9am.',
        ],
      });
      const tea = expectFinding(findings, {
        ruleId: 'at/layout-table-reading-order',
        selector: '#tea-steps',
      });
      expect(tea.evidence.data?.['kind']).toBe('steps');
      expect(await scan('at/layout-table-reading-order-ok.html')).toEqual([]);
    });

    it('asks about columns built from floats row by row, so a headline is read before its story (F1)', async () => {
      const findings = await scan('at/reading-order-float-columns.html');
      const news = expectFinding(findings, {
        ruleId: 'at/reading-order',
        selector: '#news-stories',
      });
      expect(news.tier).toBe('needs-review');
      expect(news.wcag).toEqual(['1.3.2']);
      expect(news.question).toMatch(/\?$/);
      expect(news.evidence.data).toMatchObject({
        reorderedBy: 'float (columns built row by row)',
        columns: 2,
        spokenOrder: [
          'Heat wave linked to hot weather',
          'Man gets nine months for stealing a violin',
          expect.stringMatching(/^After three years/),
          expect.stringMatching(/^The thief/),
        ],
        visualOrder: [
          'Heat wave linked to hot weather',
          expect.stringMatching(/^After three years/),
          'Man gets nine months for stealing a violin',
          expect.stringMatching(/^The thief/),
        ],
      });
      const ok = await scan('at/reading-order-float-columns-ok.html');
      expect(ok.filter((f) => f.ruleId === 'at/reading-order')).toEqual([]);
    });

    it('asks about text drawn inside a box it is read away from, and says likely for a field hint (#199)', async () => {
      const findings = await scan('at/content-out-of-container.html');
      expect(
        findings
          .filter((f) => f.ruleId === 'at/content-out-of-container')
          .map((f) => f.target.selector)
          .sort(),
      ).toEqual(['#badge-sold-out', '#postcode-hint']);
      const badge = expectFinding(findings, {
        ruleId: 'at/content-out-of-container',
        selector: '#badge-sold-out',
      });
      expect(badge.tier).toBe('needs-review');
      expect(badge.wcag).toEqual(['1.3.2']);
      expect(badge.question).toMatch(/\?$/);
      expect(badge.evidence.data).toMatchObject({
        text: 'Sold out',
        movedBy: 'position: absolute',
        shownIn: '#card-summit',
        readWhere: 'after',
      });
      const hint = expectFinding(findings, {
        ruleId: 'at/content-out-of-container',
        selector: '#postcode-hint',
      });
      expect(hint.tier).toBe('likely');
      expect(hint.evidence.data).toMatchObject({
        text: 'For example, SW1A 1AA',
        relation: 'description',
      });
      expect(await scan('at/content-out-of-container-ok.html')).toEqual([]);
    });

    it('asks about right-to-left text the page lays out in another order than it is written (H34, H56, #199)', async () => {
      const findings = await scan('at/mixed-direction-text.html');
      expect(
        findings
          .filter((f) => f.ruleId === 'at/mixed-direction-text')
          .map((f) => f.target.selector)
          .sort(),
      ).toEqual(['#title-ar', '#title-he']);
      const he = expectFinding(findings, {
        ruleId: 'at/mixed-direction-text',
        selector: '#title-he',
      });
      expect(he.tier).toBe('needs-review');
      expect(he.question).toMatch(/\?$/);
      expect(he.evidence.data).toMatchObject({
        read: 'פעילות הבינאום, W3C',
        shownRightToLeft: [', W3C', 'פעילות הבינאום'],
        writtenRightToLeft: ['פעילות הבינאום,', 'W3C'],
        moves: 'latin',
        lang: 'he',
      });
      const ar = expectFinding(findings, {
        ruleId: 'at/mixed-direction-text',
        selector: '#title-ar',
      });
      expect(ar.evidence.data).toMatchObject({
        shownRightToLeft: ['!', 'مفتاح معايير الويب'],
        moves: 'punctuation',
      });
      expect(await scan('at/mixed-direction-text-ok.html')).toEqual([]);
    });
  });

  describe('content language', () => {
    it('finds an English page whose <html lang> says German', async () => {
      const findings = await scan('at/page-language-mismatch.html');
      const f = expectFinding(findings, {
        ruleId: 'at/page-language-mismatch',
        selector: 'html',
      });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['3.1.1']);
      expect(f.evidence.data).toMatchObject({ declared: 'de', detected: 'en' });
      expect(findings.filter((x) => x.ruleId === 'at/part-language-mismatch')).toEqual([]);
      expect(await scan('at/page-language-mismatch-ok.html')).toEqual([]);
    });

    it('finds passages marked with the wrong lang or none, and leaves a mixed page alone', async () => {
      const findings = await scan('at/part-language-mismatch.html');
      const motto = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#motto',
      });
      expect(motto.evidence.data).toMatchObject({ declared: 'it', detected: 'de' });
      const notice = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#notice-es',
      });
      expect(notice.evidence.data).toMatchObject({ declared: 'en', detected: 'es' });
      const greeting = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#greeting',
      });
      expect(greeting.tier).toBe('needs-review');
      expect(greeting.evidence.data?.['detected']).toBe('fr');
      const image = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#map-img',
      });
      expect(image.evidence.data).toMatchObject({ declared: 'nl', detected: 'en' });
      const gallery = expectFinding(findings, {
        ruleId: 'at/part-language-mismatch',
        selector: '#gallery',
      });
      expect(gallery.evidence.data).toMatchObject({ declared: 'de', detected: 'en' });
      for (const f of findings.filter((x) => x.ruleId.endsWith('language-mismatch')))
        expect(f.tier).not.toBe('violation');
      expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
      expect(await scan('at/part-language-mismatch-ok.html')).toEqual([]);
    });

    it.each([
      ['cyrillic', 'Cyrl'],
      ['arabic', 'Arab'],
      ['han', 'Hani'],
      ['ethiopic', 'Ethi'],
    ])(
      'finds an English lang on a page in the %s script, and not on its correct pattern',
      async (name, script) => {
        const findings = await scan(`at/page-language-script-${name}.html`);
        const f = expectFinding(findings, {
          ruleId: 'at/page-language-mismatch',
          selector: 'html',
        });
        expect(f.tier).toBe('likely');
        expect(f.evidence.data).toMatchObject({
          basis: 'script',
          declared: 'en',
          foundScript: script,
        });
        expect(await scan(`at/page-language-script-${name}-ok.html`)).toEqual([]);
      },
    );

    it('asks about a short page in another script', async () => {
      const findings = await scan('at/page-language-script-short.html');
      const f = expectFinding(findings, { ruleId: 'at/page-language-mismatch', selector: 'html' });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({ basis: 'script', foundScript: 'Thai', letters: 8 });
      expect(await scan('at/page-language-script-short-ok.html')).toEqual([]);
    });

    it('finds a Spanish page built from an English template that kept lang="en"', async () => {
      const findings = await scan('at/page-language-template-copied.html');
      const f = expectFinding(findings, { ruleId: 'at/page-language-mismatch', selector: 'html' });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ basis: 'detector', declared: 'en', detected: 'es' });
      expect(findings.filter((x) => x.ruleId === 'at/part-language-mismatch')).toEqual([]);
      expect(await scan('at/page-language-template-copied-ok.html')).toEqual([]);
    });

    it('asks about same-origin frames whose document has no lang', async () => {
      const findings = await scan('at/frame-language-missing.html');
      for (const selector of ['#hours-frame', '#parking-frame']) {
        const f = expectFinding(findings, { ruleId: 'at/frame-language-missing', selector });
        expect(f.tier).toBe('needs-review');
        expect(f.wcag).toEqual(['3.1.1']);
        expect(f.question).toMatch(/\?$/);
        expect(f.evidence.data).toMatchObject({ frameUrl: 'about:srcdoc', pageLang: 'en' });
      }
      expect(findings.filter((x) => x.ruleId === 'at/frame-language-missing')).toHaveLength(2);
      expect(await scan('at/frame-language-missing-ok.html')).toEqual([]);
    });

    it.each([
      ['page-language-fallback', 'en', 'sw', 'unsure'],
      ['page-language-fallback-declared', 'id', 'en', 'unsupported-language'],
    ])(
      'asks on the fallback detector when eld cannot judge the page (%s)',
      async (page, declared, detected, primaryResult) => {
        const findings = await scan(`at/${page}.html`);
        const f = expectFinding(findings, {
          ruleId: 'at/page-language-mismatch',
          selector: 'html',
        });
        expect(f.tier).toBe('needs-review');
        expect(f.evidence.data).toMatchObject({
          basis: 'fallback',
          declared,
          detected,
          detector: 'franc-min',
          primaryResult,
        });
        expect(await scan(`at/${page}-ok.html`)).toEqual([]);
      },
    );

    it('asks when the page metadata names another language and the text is too short', async () => {
      const findings = await scan('at/page-language-claims.html');
      const f = expectFinding(findings, { ruleId: 'at/page-language-mismatch', selector: 'html' });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({ basis: 'claims', declared: 'en', claimed: 'fr' });
      const sources = (f.evidence.data?.['claims'] as Array<{ source: string }>).map(
        (c) => c.source,
      );
      expect(sources).toEqual(expect.arrayContaining(['content-language', 'og:locale']));
      expect(await scan('at/page-language-claims-ok.html')).toEqual([]);
    });

    it('asks when the Content-Language header names another language and the text is too short', async () => {
      const f = expectFinding(await scan('at/page-language-header.html'), {
        ruleId: 'at/page-language-mismatch',
        selector: 'html',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.evidence.data).toMatchObject({
        basis: 'claims',
        declared: 'en',
        claimed: 'fr',
        contentLanguageHeader: 'fr',
      });
      expect(f.evidence.data?.['claims']).toEqual([{ source: 'http-header', value: 'fr' }]);
      expect(await scan('at/page-language-header-ok.html')).toEqual([]);
    });

    it('presses a language switcher that rewrites the page and leaves lang alone', async () => {
      const findings = await scan('at/page-language-switcher.html');
      const f = expectFinding(findings, {
        ruleId: 'at/page-language-mismatch',
        selector: '#switch-fr',
      });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({
        basis: 'detector',
        trigger: 'language-switcher',
        target: 'fr',
        declared: 'en',
        detected: 'fr',
      });
      expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toHaveLength(1);
      expect(await scan('at/page-language-switcher-ok.html')).toEqual([]);
    });

    it('does not press a language switcher when button probes are off', async () => {
      const findings = await scan('at/page-language-switcher.html', {
        config: { at: { probeButtons: 0 } },
      });
      expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
    });

    describe('pages the language check could not judge (#209)', () => {
      const gaps = async (html: string) => {
        const fx = await harness.open('blank.html');
        await fx.page.setContent(html);
        const seen: string[] = [];
        const findings = await createAtEngine().run({
          ...fx.ctx,
          reportIncomplete: (reason, options) => seen.push(`${reason} ${options?.ruleId ?? ''}`),
        });
        return { findings, seen };
      };

      it('lists a page with too little text as not checked, with no finding', async () => {
        const { findings, seen } = await gaps(
          '<!doctype html><html lang="en"><head><title>Sign in</title></head><body><main><h1>Sign in</h1></main></body></html>',
        );
        expect(seen).toContain('too-little-text at/page-language-mismatch');
        expect(seen).not.toContain('incomplete at/page-language-mismatch');
        expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
      });

      it('lists a page in a language the detector does not know as not checked', async () => {
        const { findings, seen } = await gaps(
          '<!doctype html><html lang="cy"><head><title>Llyfrgell</title></head><body><main><h1>Llyfrgell y dref</h1><p>Mae’r llyfrgell ar agor bob dydd o’r wythnos o naw tan chwech gyda’r nos.</p></main></body></html>',
        );
        expect(seen).toContain('incomplete at/page-language-mismatch');
        expect(findings.filter((x) => x.ruleId === 'at/page-language-mismatch')).toEqual([]);
      });

      it('lists nothing for a page it could judge', async () => {
        const { seen } = await gaps(
          '<!doctype html><html lang="en"><head><title>Library</title></head><body><main><h1>Town library</h1><p>The library is open every weekday from nine until six in the evening.</p></main></body></html>',
        );
        expect(seen.filter((s) => s.endsWith('at/page-language-mismatch'))).toEqual([]);
      });
    });
  });

  it('honors probe limits from config', async () => {
    const findings = await scan('at/status-message.html', {
      config: { at: { probeButtons: 0, probeForms: 0 } },
    });
    expect(findings).toEqual([]);
  });

  describe('headings and labels (2.4.6, #202)', () => {
    const labels = async (page: string) =>
      (await scan(page))
        .filter((f) => f.ruleId.startsWith('at/label-'))
        .map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`)
        .sort();

    it('asks about fields that share a label with nothing to tell them apart', async () => {
      expect(await labels('at/label-duplicate.html')).toEqual([
        'at/label-duplicate #password needs-review',
        'at/label-duplicate #ship-name needs-review',
        'at/label-duplicate #ship-street needs-review',
      ]);
      const name = expectFinding(await scan('at/label-duplicate.html'), {
        ruleId: 'at/label-duplicate',
        selector: '#ship-name',
      });
      expect(name.evidence.data).toMatchObject({ fields: ['#ship-name', '#bill-name'] });
      // The headings moved off screen already say which is which: the fix quotes them.
      expect(name.fix).toContain('"Shipping address", "Billing address"');
      expect(await labels('at/label-duplicate-ok.html')).toEqual([]);
    });

    it('finds labels that are only a symbol or a number', async () => {
      expect(await labels('at/label-no-text.html')).toEqual([
        'at/label-no-text #answer-1 likely',
        'at/label-no-text #answer-2 likely',
        'at/label-no-text #email-field likely',
      ]);
      expect(await labels('at/label-no-text-ok.html')).toEqual([]);
    });

    it("asks about short labels that say nothing of what the field's code says", async () => {
      expect(await labels('at/label-purpose-mismatch.html')).toEqual([
        'at/label-purpose-mismatch #dob needs-review',
        'at/label-purpose-mismatch #fname needs-review',
        'at/label-purpose-mismatch #phone needs-review',
      ]);
      expect(await labels('at/label-purpose-mismatch-ok.html')).toEqual([]);
      // "Digit 1" with autocomplete="one-time-code" under the legend "Code from your text message".
      expect(await labels('states/context-change-on-input-otp.html')).toEqual([]);
    });

    // Part of #208: Arabic, Hebrew and Dutch labels that name the purpose in their own language.
    it.each(['at/label-purpose-languages-ok.html', 'keyboard/focus-order-rtl-ok.html'])(
      'reads labels in the language of their form on %s',
      async (page) => {
        expect(await labels(page)).toEqual([]);
      },
    );

    it('asks one outline question for repeated and numbered headings', async () => {
      const outline = async (page: string) =>
        (await scan(page))
          .filter((f) => f.ruleId === 'at/heading-outline')
          .map((f) => `${f.target.selector} ${f.tier} [${f.wcag.join(',')}]`);
      expect(await outline('at/heading-outline-duplicate.html')).toEqual([
        '#details-2 needs-review [2.4.6]',
      ]);
      expect(await outline('at/heading-outline-duplicate-ok.html')).toEqual([]);
      const [numbered] = (await scan('wcag/2-4-6-headings-labels.html')).filter(
        (f) => f.ruleId === 'at/heading-outline',
      );
      expect(numbered?.target.selector).toBe('#heading-1');
      expect(numbered?.fix).toContain('Orders usually arrive in 3 to 5 working days.');
    });
  });

  describe('toggle states and names that follow the control (4.1.2, #189)', () => {
    it('finds a switch, a mixed checkbox and a toggle button whose state never changes', async () => {
      const findings = await scan('at/toggle-state-not-updated.html');
      for (const selector of ['#orders-switch', '#topics-box', '#digest-button']) {
        const f = expectFinding(findings, { ruleId: 'at/toggle-state-not-updated', selector });
        expect(f.tier).toBe('violation');
        expect(f.wcag).toEqual(['4.1.2']);
      }
      expect(await scan('at/toggle-state-not-updated-ok.html')).toEqual([]);
    });

    it('finds a button whose look toggles with no pressed state', async () => {
      const f = expectFinding(await scan('at/toggle-state-missing.html'), {
        ruleId: 'at/toggle-state-missing',
        selector: '#favourite',
      });
      expect(f.tier).toBe('likely');
      expect(await scan('at/toggle-state-missing-ok.html')).toEqual([]);
    });

    it('finds a play button whose name stays "Play" while it shows pause (F20)', async () => {
      const findings = await scan('at/name-not-updated.html');
      const f = expectFinding(findings, {
        ruleId: 'at/name-not-updated',
        selector: '#play-button',
      });
      expect(f.evidence.data?.['kind']).toBe('icon');
      // One finding for the button: the stale name, not also a missing pressed state.
      expectNoFinding(findings, { ruleId: 'at/toggle-state-missing' });
      expect(await scan('at/name-not-updated-ok.html')).toEqual([]);
    });
  });
});
