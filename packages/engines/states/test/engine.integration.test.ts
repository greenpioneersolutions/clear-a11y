import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import {
  expectFinding,
  expectNoFinding,
  fixtureHarness,
  fixturesExpectedDir,
  seededExpectedFiles,
} from '@clear-a11y/test-utils';
import { ensureHelpers } from '@clear-a11y/browser';
import { createStatesEngine } from '../src/index.js';
import { imageSwapControls } from '../src/lib/image-swap-in-page.js';
import { decodePng } from '../src/lib/png.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const run = async (path: string) => createStatesEngine().run((await harness.open(path)).ctx);

const correctPatternPages = seededExpectedFiles()
  .filter(
    (f) => (JSON.parse(readFileSync(f, 'utf-8')) as { correctPattern: boolean }).correctPattern,
  )
  .map((f) => relative(fixturesExpectedDir(), f).replace(/\.json$/, '.html'));

describe('engine-states (integration)', () => {
  it('reports nothing on the blank fixture page', async () => {
    expect(await run('blank.html')).toEqual([]);
  });

  describe('time budget (ADR 0026)', () => {
    const reports = async (config?: { budgetMs: number }): Promise<string[]> => {
      const fx = await harness.open(
        'states/form-errors.html',
        config ? { config: { states: config } } : {},
      );
      const seen: string[] = [];
      await createStatesEngine().run({ ...fx.ctx, reportIncomplete: (r) => seen.push(r) });
      return seen;
    };

    it('reports the page once when the budget stops the form checks', async () => {
      expect(await reports({ budgetMs: 1 })).toEqual(['time-budget']);
    });

    it('reports nothing when every check ran', async () => {
      expect(await reports()).toEqual([]);
    });
  });

  it('does nothing in replayed states', async () => {
    const fx = await harness.open('states/form-errors.html', { state: 'form-empty#signup' });
    expect(await createStatesEngine().run(fx.ctx)).toEqual([]);
  });

  it('finds error text that is not associated with its fields (states/form-errors)', async () => {
    const findings = await run('states/form-errors.html');
    for (const selector of ['#email', '#password']) {
      const f = expectFinding(findings, { ruleId: 'states/error-not-associated', selector });
      expect(f.tier).toBe('violation');
      expect(f.wcag).toContain('3.3.1');
      expect(f.page.state).toBe('form-empty#signup');
      expect(f.evidence.data?.['errorText']).toEqual(['Required']);
    }
  });

  it('finds unassociated errors reached by empty and by invalid submissions', async () => {
    const findings = await run('states/error-not-associated.html');
    expectFinding(findings, { ruleId: 'states/error-not-associated', selector: '#news-email' });
    const phone = expectFinding(findings, {
      ruleId: 'states/error-not-associated',
      selector: '#news-phone',
    });
    expect(phone.page.state).toBe('form-invalid#newsletter');
    expect(phone.evidence.data?.['filled']).toBe('!');
  });

  it('finds errors shown only by a red border', async () => {
    const findings = await run('states/error-not-in-text.html');
    for (const selector of ['#street', '#postcode']) {
      const f = expectFinding(findings, { ruleId: 'states/error-not-in-text', selector });
      expect(f.tier).toBe('likely');
    }
    expectNoFinding(findings, { ruleId: 'states/error-not-associated' });
  });

  it('does not report a saved field that only takes a pale green tint as an error (#200)', async () => {
    const findings = await run('states/error-not-in-text-green-ok.html');
    expectNoFinding(findings, { ruleId: 'states/error-not-in-text' });
    expectNoFinding(findings, { ruleId: 'states/error-color-only' });
  });

  it('finds errors marked only in red when the message at the top names no field', async () => {
    const findings = await run('states/error-color-only.html');
    for (const selector of ['#card-name', '#card-street']) {
      const f = expectFinding(findings, { ruleId: 'states/error-color-only', selector });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['1.4.1', '3.3.1']);
      expect(f.page.state).toBe('form-empty#card');
      expect(f.evidence.data?.['channels']).toEqual(['border']);
      expect(f.evidence.data?.['mode']).toBe('submitted');
    }
    expectNoFinding(findings, { ruleId: 'states/error-not-in-text' });
    expectNoFinding(findings, { ruleId: 'states/error-not-associated' });
  });

  it('finds errors a page loads with, marked only in red', async () => {
    const findings = await run('states/error-color-only-rendered.html');
    for (const selector of ['#permit-reg', '#permit-postcode']) {
      const f = expectFinding(findings, { ruleId: 'states/error-color-only', selector });
      expect(f.page.state).toBe('default');
      expect(f.evidence.data?.['channels']).toEqual(['border', 'background']);
      expect(f.evidence.data?.['reference']).toBe('#permit-email');
    }
    expectNoFinding(findings, { ruleId: 'states/error-color-only', selector: '#permit-email' });
  });

  it('asks about an error message that names no field after a submit (3.3.1)', async () => {
    const findings = await run('states/error-names-no-field.html');
    const f = expectFinding(findings, {
      ruleId: 'states/error-names-no-field',
      selector: '#ask-problem',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.wcag).toEqual(['3.3.1']);
    expect(f.page.state).toBe('form-empty#ask');
    expect(f.evidence.data?.['mode']).toBe('submitted');
    expect(f.question?.endsWith('?')).toBe(true);
    // Nothing marks a field, so the field rules stay quiet.
    expectNoFinding(findings, { ruleId: 'states/error-color-only' });
    expectNoFinding(findings, { ruleId: 'states/error-not-in-text' });
    expectNoFinding(findings, { ruleId: 'states/error-not-associated' });
  });

  it('asks about an error message a page loads with that names no field (3.3.1)', async () => {
    const findings = await run('states/error-names-no-field-rendered.html');
    const f = expectFinding(findings, {
      ruleId: 'states/error-names-no-field',
      selector: '#renew-errors',
    });
    expect(f.page.state).toBe('default');
    expect(f.evidence.data?.['mode']).toBe('rendered');
    expect(f.evidence.data?.['errorText']).toContain('Please fix the errors');
  });

  it('leaves forms whose errors name or mark the field to the other rules (3.3.1)', async () => {
    const ruleId = 'states/error-names-no-field';
    for (const page of [
      'states/error-names-no-field-ok.html',
      'states/error-color-only.html',
      'states/error-color-only-rendered.html',
      'states/error-color-only-inline-ok.html',
      'states/form-errors.html',
    ]) {
      expectNoFinding(await run(page), { ruleId });
    }
  });

  it('asks about a message with no cause and a name two fields share, and finds a hidden message (ACT 36b590)', async () => {
    const findings = await run('states/error-message-unclear.html');
    const noCause = expectFinding(findings, {
      ruleId: 'states/error-names-no-field',
      selector: '#join-error',
    });
    expect(noCause.tier).toBe('needs-review');
    expect(noCause.evidence.data?.['kind']).toBe('no-cause');
    expect(noCause.question?.endsWith('?')).toBe(true);
    const shared = expectFinding(findings, {
      ruleId: 'states/error-names-no-field',
      selector: '#delivery-errors',
    });
    expect(shared.evidence.data?.['kind']).toBe('ambiguous');
    expect(shared.evidence.data?.['about']).toEqual(['#ship-name', '#bill-name']);
    const hidden = expectFinding(findings, {
      ruleId: 'states/error-message-hidden',
      selector: '#member-error',
    });
    expect(hidden.tier).toBe('likely');
    expect(hidden.page.state).toBe('default');
    expect(hidden.evidence.data?.['errorText']).toContain('Membership number is invalid');
  });

  it('leaves specific messages, named fieldsets and messages in the tree alone (ACT 36b590)', async () => {
    const findings = await run('states/error-message-unclear-ok.html');
    expectNoFinding(findings, { ruleId: 'states/error-names-no-field' });
    expectNoFinding(findings, { ruleId: 'states/error-message-hidden' });
  });

  it('finds errors marked only in orange (#200)', async () => {
    const findings = await run('states/error-color-only-amber.html');
    for (const selector of ['#swim-name', '#swim-phone']) {
      const f = expectFinding(findings, { ruleId: 'states/error-color-only', selector });
      expect(f.tier).toBe('likely');
      expect(f.page.state).toBe('form-empty#swim');
      expect(f.evidence.data?.['channels']).toEqual(['border', 'background']);
      expect(f.evidence.data?.['color']).toBe('amber');
      expect(f.message).toContain('turns orange');
    }
  });

  it('asks about an accepted answer marked only in green (#200)', async () => {
    const findings = await run('states/valid-color-only.html');
    const f = expectFinding(findings, {
      ruleId: 'states/valid-color-only',
      selector: '#details-name',
    });
    expect(f.tier).toBe('needs-review');
    expect(f.wcag).toEqual(['1.4.1']);
    expect(f.page.state).toBe('form-invalid#details');
    expect(f.evidence.data?.['channels']).toEqual(['border']);
    expect(f.question).toBeTruthy();
    expectNoFinding(findings, { ruleId: 'states/valid-color-only', selector: '#details-email' });
    expectNoFinding(findings, { ruleId: 'states/error-color-only' });
  });

  it('finds selected and current items shown only by colour (#200)', async () => {
    const findings = await run('states/selected-color-only.html');
    const tiers: Record<string, string> = {
      '#nav-orders': 'needs-review',
      '#tab-open': 'needs-review',
      '#view-list': 'needs-review',
      '#page-2': 'likely',
    };
    for (const [selector, tier] of Object.entries(tiers)) {
      const f = expectFinding(findings, { ruleId: 'states/selected-color-only', selector });
      expect(f.tier).toBe(tier);
      expect(f.wcag).toEqual(['1.4.1']);
      expect(f.page.state).toBe('default');
      expect(Number(f.evidence.data?.['ratio'])).toBeLessThan(3);
    }
    expect(
      expectFinding(findings, { ruleId: 'states/selected-color-only', selector: '#view-list' })
        .evidence.data?.['channels'],
    ).toEqual(['background']);
    expect(
      expectFinding(findings, { ruleId: 'states/selected-color-only', selector: '#page-2' })
        .evidence.data?.['mark'],
    ).toBe('class');
    expect(findings.filter((f) => f.ruleId === 'states/selected-color-only')).toHaveLength(4);
  });

  it('finds chart series told apart only by colour, with grayscale evidence (#200, G111)', async () => {
    const fx = await harness.open('states/chart-color-only.html');
    const findings = await createStatesEngine().run(fx.ctx);
    const visits = expectFinding(findings, {
      ruleId: 'states/chart-color-only',
      selector: '#visits-chart',
    });
    expect(visits.tier).toBe('likely');
    expect(visits.wcag).toEqual(['1.4.1']);
    expect(visits.evidence.data).toMatchObject({
      kind: 'line',
      legend: 'swatch-only',
      keys: ['Search', 'Social', 'Email'],
      labelled: 0,
      table: false,
      grayscale: { survives: false },
    });
    const orders = expectFinding(findings, {
      ruleId: 'states/chart-color-only',
      selector: '#orders-chart',
    });
    expect(orders.tier).toBe('needs-review');
    expect(orders.question).toMatch(/\?$/);
    expect(orders.evidence.data).toMatchObject({ kind: 'bar', legend: 'swatch-only', table: true });
    expect(findings.filter((f) => f.ruleId === 'states/chart-color-only')).toHaveLength(2);
    // The crop shows the chart in colour with a grayscale copy to its right.
    expect(visits.evidence.data?.['screenshotGrayscale']).toBe(true);
    const crop = fx.artifacts.files.get(visits.evidence.screenshot ?? '');
    expect(crop).toBeDefined();
    const img = decodePng(crop!);
    const half = (img.width - 8) / 2;
    expect(Number.isInteger(half)).toBe(true);
    let colored = 0;
    let coloredOnRight = 0;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const o = (y * img.width + x) * 4;
        const grey = img.data[o] === img.data[o + 1] && img.data[o + 1] === img.data[o + 2];
        if (x >= half + 8 && !grey) coloredOnRight++;
        else if (x < half && !grey) colored++;
      }
    }
    expect(colored).toBeGreaterThan(0);
    expect(coloredOnRight).toBe(0);
  });

  it('asks about canvas charts whose colours look alike in grayscale (#200)', async () => {
    const findings = await run('states/chart-color-only-canvas.html');
    const visits = expectFinding(findings, {
      ruleId: 'states/chart-color-only',
      selector: '#visits-canvas',
    });
    expect(visits.tier).toBe('needs-review');
    expect(visits.question).toMatch(/\?$/);
    expect(visits.evidence.data).toMatchObject({
      drawing: 'canvas',
      legend: 'swatch-only',
      table: false,
      grayscale: { survives: false },
    });
    expect([...(visits.evidence.data?.['keys'] as string[])].sort()).toEqual([
      'Email',
      'Search',
      'Social',
    ]);
    const orders = expectFinding(findings, {
      ruleId: 'states/chart-color-only',
      selector: '#orders-canvas',
    });
    expect(orders.tier).toBe('needs-review');
    expect(orders.evidence.data).toMatchObject({ drawing: 'canvas', legend: 'none', keys: [] });
    expect(findings.filter((f) => f.ruleId === 'states/chart-color-only')).toHaveLength(2);
    // The page drew every line solid and 3 px wide: the recorded line styles don't clear them.
    expect(visits.evidence.data?.['lineStyles']).toBe('same');
    expect(orders.evidence.data?.['lineStyles']).toBe('same');
  });

  it('leaves a canvas chart alone when its second series is drawn dashed (#200, G111)', async () => {
    expectNoFinding(await run('states/chart-color-only-canvas-dashed-ok.html'), {
      ruleId: 'states/chart-color-only',
    });
  });

  it('finds an HTML bar chart told apart only by colour (#200)', async () => {
    const findings = await run('states/chart-color-only-html.html');
    const f = expectFinding(findings, {
      ruleId: 'states/chart-color-only',
      selector: '#signups-chart',
    });
    expect(f.tier).toBe('likely');
    expect(f.evidence.data).toMatchObject({
      drawing: 'html',
      kind: 'bar',
      legend: 'swatch-only',
      keys: ['New customers', 'Returning customers'],
      labelled: 0,
      table: false,
    });
    expect(findings.filter((x) => x.ruleId === 'states/chart-color-only')).toHaveLength(1);
  });

  it('adds a grayscale crop to colour-only findings (#200)', async () => {
    const findings = await run('states/selected-color-only.html');
    const f = expectFinding(findings, {
      ruleId: 'states/selected-color-only',
      selector: '#page-2',
    });
    expect(f.evidence.screenshot).toBeTruthy();
    expect(f.evidence.data).toMatchObject({
      screenshotGrayscale: true,
      grayscale: { survives: false },
    });
  });

  it('finds required fields marked only by a red label (#200, F81)', async () => {
    const findings = await run('states/required-color-only.html');
    for (const selector of ['#register-name-label', '#register-email-label']) {
      const f = expectFinding(findings, { ruleId: 'states/required-color-only', selector });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data?.['channels']).toEqual(['text']);
    }
    expectNoFinding(findings, {
      ruleId: 'states/required-color-only',
      selector: '#register-phone-label',
    });
  });

  it('finds required fields marked only in red on a German page, and reads "Pflichtfeld" (#200)', async () => {
    const findings = await run('states/required-color-only-de.html');
    for (const selector of ['#konto-name-label', '#konto-email-label']) {
      expectFinding(findings, { ruleId: 'states/required-color-only', selector });
    }
    expectNoFinding(await run('states/required-color-only-de-ok.html'), {
      ruleId: 'states/required-color-only',
    });
  });

  it('asks about a colour-coded list and an instruction that names a button by colour (#200)', async () => {
    const findings = await run('states/color-coded-content.html');
    const list = expectFinding(findings, {
      ruleId: 'states/color-coded-content',
      selector: '#mushrooms',
    });
    expect(list.tier).toBe('needs-review');
    expect(list.question).toBeTruthy();
    expect([...(list.evidence.data?.['named'] as string[])].sort()).toEqual(['green', 'red']);
    const hint = expectFinding(findings, {
      ruleId: 'states/color-coded-content',
      selector: '#pay-hint',
    });
    expect(hint.evidence.data).toMatchObject({
      kind: 'instruction',
      phrase: 'press the green button',
    });
    expect(hint.message).toContain('Pay now');
    expect(hint.wcag).toEqual(['1.4.1', '1.3.3']);
  });

  it.each([
    ['fr', '#champignons', '#aide-paiement', 'appuyez sur le bouton vert', 'Payer'],
    ['de', '#pilze', '#bezahl-hinweis', 'klicken sie auf die grüne schaltfläche', 'Jetzt bezahlen'],
  ])(
    'reads colour words in the page language (%s) for lists and instructions (#200)',
    async (lang, listSelector, hintSelector, phrase, button) => {
      const findings = await run(`states/color-coded-content-${lang}.html`);
      const list = expectFinding(findings, {
        ruleId: 'states/color-coded-content',
        selector: listSelector,
      });
      expect(list.tier).toBe('needs-review');
      expect([...(list.evidence.data?.['named'] as string[])].sort()).toEqual(['green', 'red']);
      expect(list.evidence.data?.['lang']).toBe(lang);
      const hint = expectFinding(findings, {
        ruleId: 'states/color-coded-content',
        selector: hintSelector,
      });
      expect(hint.evidence.data).toMatchObject({ kind: 'instruction', phrase, hues: ['green'] });
      expect(hint.message).toContain(button);
      expect(findings.filter((f) => f.ruleId === 'states/color-coded-content')).toHaveLength(2);
    },
  );

  it('asks about the colour in an instruction that also relies on shape and position (1.3.3)', async () => {
    const findings = await run('wcag/1-3-3-sensory-characteristics.html');
    const f = expectFinding(findings, {
      ruleId: 'states/color-coded-content',
      selector: '#trial-instructions',
    });
    expect(f.evidence.data).toMatchObject({ kind: 'instruction', hues: ['green'] });
  });

  it('asks about images that change picture but keep their alt text (F20, #191)', async () => {
    const findings = await run('states/alt-not-updated.html');
    for (const selector of ['#gallery-photo', '#lamp-photo']) {
      const f = expectFinding(findings, { ruleId: 'states/alt-not-updated', selector });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/\?$/);
    }
    expectNoFinding(await run('states/alt-not-updated-ok.html'), {
      ruleId: 'states/alt-not-updated',
    });
    // Pausing an animation shows a still frame of the same picture: its alt rightly stays.
    expectNoFinding(await run('visual/animated-image-without-pause-ok.html'), {
      ruleId: 'states/alt-not-updated',
    });
  });

  it('finds focus lost after an in-page change, and asks about a route change (2.4.3)', async () => {
    const ruleId = 'states/focus-lost-after-change';
    const findings = await run('states/focus-lost-after-change.html');
    for (const selector of ['#dismiss-notice', '#filter-open', '#load-more']) {
      const f = expectFinding(findings, { ruleId, selector });
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['2.4.3']);
      expect(f.evidence.data?.['lost']).toBe('body');
      expect(f.evidence.data?.['controlRemoved']).toBe(true);
    }
    const route = expectFinding(findings, { ruleId, selector: '#show-archive' });
    expect(route.tier).toBe('needs-review');
    expect(route.question).toMatch(/\?$/);
    expect(String(route.evidence.data?.['urlAfter'])).toMatch(/#archive$/);
    expectNoFinding(await run('states/focus-lost-after-change-ok.html'), { ruleId });
  });

  it('presses gallery controls only, not app-shell buttons that open a dialog (F20)', async () => {
    // The HTML report's "Search the report" button sits a level above the whole app, which holds
    // a screenshot crop. Pressing it opened a modal that stayed open for the later checks.
    const fx = await harness.open('blank.html');
    await fx.page.setContent(`<!doctype html><html lang="en"><head><title>Shell</title></head>
      <body><div class="app">
        <div class="bar"><button type="button" id="search">Search</button></div>
        <div class="cols"><nav aria-label="Sections"><a href="#a">A</a></nav>
          <div class="view"><figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40" alt="Crop"></figure></div>
        </div>
      </div>
      <div class="gallery"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40" alt="Front">
        <button type="button" id="next">Next</button>
        <button type="button" id="share" aria-haspopup="dialog">Share</button>
      </div></body></html>`);
    await ensureHelpers(fx.page);
    const controls = await fx.page.evaluate(imageSwapControls, {
      selectors: ['#search', '#next', '#share'],
      max: 6,
    });
    expect(controls).toEqual(['#next']);
  });

  it('finds aria-expanded that never updates', async () => {
    const findings = await run('states/expanded-state-mismatch.html');
    for (const selector of ['#acc-returns', '#acc-delivery']) {
      const f = expectFinding(findings, { ruleId: 'states/expanded-state-mismatch', selector });
      expect(f.tier).toBe('violation');
    }
  });

  it('leaves the missing-aria-expanded disclosure to the at layer', async () => {
    expect(await run('at/disclosure-no-state.html')).toEqual([]);
  });

  it('finds a select that loads another page when an option is chosen (3.2.2)', async () => {
    const findings = await run('states/context-change-on-input.html');
    const f = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#country',
    });
    expect(f.tier).toBe('likely');
    expect(f.wcag).toEqual(['3.2.2']);
    expect(f.evidence.data).toMatchObject({ change: 'navigation', control: 'select', value: 'nl' });
    expect(String(f.evidence.data?.['detail'])).toMatch(/\?country=nl$/);
    // One Down Arrow on the closed list is enough: that press is the evidence (#231).
    expect(f.evidence.data).toMatchObject({
      keys: ['ArrowDown'],
      arrowDown: true,
      warningText: 'none found',
    });
    expect(f.message).toMatch(/Down Arrow/);
    // The crop shows the control with its label.
    expect(f.evidence.screenshot).toBeTruthy();
    expect(findings.map((x) => `${x.ruleId} ${x.target.selector}`)).toEqual([
      'states/context-change-on-input #country',
    ]);
  });

  it('finds custom ARIA controls that change the context when their value changes (3.2.2)', async () => {
    const findings = await run('states/context-change-on-input-custom.html');
    const expected = {
      '#language': { change: 'navigation', control: 'combobox' },
      '#store-list': { change: 'navigation', control: 'listbox' },
      '#prices-vat': { change: 'form-submit', control: 'switch' },
      '#currency-usd': { change: 'navigation', control: 'radio' },
    };
    for (const [selector, data] of Object.entries(expected)) {
      const f = expectFinding(findings, { ruleId: 'states/context-change-on-input', selector });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ ...data, aria: true });
    }
    const language = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#language',
    });
    expect(language.evidence.data).toMatchObject({
      value: 'Nederlands',
      keys: ['ArrowDown', 'ArrowDown', 'Enter'],
    });
    expect(String(language.evidence.data?.['detail'])).toMatch(/\?lang=nl$/);
    expect(
      expectFinding(findings, { ruleId: 'states/context-change-on-input', selector: '#store-list' })
        .evidence.data,
    ).toMatchObject({ keys: ['ArrowDown'] });
    expect(findings.map((x) => `${x.ruleId} ${x.target.selector}`).sort()).toEqual(
      Object.keys(expected)
        .map((s) => `states/context-change-on-input ${s}`)
        .sort(),
    );
  });

  it('changes controls inside the dialogs and panels it opens (3.2.2, #231)', async () => {
    const findings = await run('states/context-change-on-input-dialog.html');
    const store = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#dialog-store',
    });
    expect(store.tier).toBe('likely');
    expect(store.page.state).toBe('dialog:open#store-dialog');
    expect(store.evidence.data).toMatchObject({
      change: 'navigation',
      control: 'select',
      value: 'ghent',
      keys: ['ArrowDown'],
    });
    expect(store.evidence.screenshot).toBeTruthy();
    const gift = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#gift-wrap',
    });
    expect(gift.tier).toBe('likely');
    expect(gift.page.state).toMatch(/^disclosure:open#/);
    expect(gift.evidence.data).toMatchObject({ change: 'form-submit', control: 'checkbox' });
    expect(
      findings
        .filter((f) => f.ruleId === 'states/context-change-on-input')
        .map((f) => f.target.selector)
        .sort(),
    ).toEqual(['#dialog-store', '#gift-wrap']);
  });

  it('does not count a warning that comes after the control as advance notice (3.2.2, G13)', async () => {
    const findings = await run('states/context-change-on-input-warned-after.html');
    const f = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#sort',
    });
    expect(f.tier).toBe('likely');
    expect(f.evidence.data).toMatchObject({ warned: false, warningText: 'none found' });
    expect(String(f.evidence.data?.['warningAfter'])).toMatch(/reloads when you choose/);
    expect(f.message).toMatch(/comes after the control/);
  });

  it('does not take wording that only sounds like a warning as advance notice (3.2.2, #458)', async () => {
    const findings = await run('states/context-change-on-input-coincidental.html');
    const expected = { '#currency': 'navigation', '#gift': 'form-submit' };
    for (const [selector, change] of Object.entries(expected)) {
      const f = expectFinding(findings, { ruleId: 'states/context-change-on-input', selector });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ change, warned: false, warningText: 'none found' });
    }
    expect(
      findings
        .filter((f) => f.ruleId === 'states/context-change-on-input')
        .map((f) => f.target.selector)
        .sort(),
    ).toEqual(['#currency', '#gift']);
  });

  it('asks about a real warning right before the control or in its label icon (3.2.2, #458)', async () => {
    const findings = await run('states/context-change-on-input-warned-before.html');
    const country = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#country',
    });
    expect(country.tier).toBe('needs-review');
    expect(country.evidence.data).toMatchObject({
      change: 'navigation',
      warned: true,
      warningSource: 'before',
      warningText: 'Choosing a country reloads the page.',
    });
    expect(country.question).toMatch(/Choosing a country reloads the page.*\?$/);
    const map = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#map',
    });
    expect(map.tier).toBe('needs-review');
    expect(map.evidence.data).toMatchObject({
      change: 'new-window',
      warned: true,
      warningSource: 'label',
    });
    expect(String(map.evidence.data?.['warningText'])).toMatch(/opens in a new window/);
  });

  const inputFindings = (findings: Awaited<ReturnType<typeof run>>) =>
    findings.filter((f) => f.ruleId === 'states/context-change-on-input');

  it('finds controls wired the way app frameworks wire them (3.2.2, #231)', async () => {
    const findings = await run('states/context-change-on-input-frameworks.html');
    // A router's navigate(): a new URL through the history API, after one Down Arrow.
    const sort = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#sort',
    });
    expect(sort.tier).toBe('likely');
    expect(sort.evidence.data).toMatchObject({ change: 'navigation', arrowDown: true });
    expect(String(sort.evidence.data?.['detail'])).toMatch(/\?sort=price$/);
    expect(
      expectFinding(findings, { ruleId: 'states/context-change-on-input', selector: '#in-stock' })
        .evidence.data,
    ).toMatchObject({ change: 'form-submit', control: 'checkbox' });
    const perPage = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#per-page',
    });
    expect(String(perPage.evidence.data?.['detail'])).toMatch(/\?per-page=24$/);
    expect(
      inputFindings(findings)
        .map((f) => f.target.selector)
        .sort(),
    ).toEqual(['#in-stock', '#per-page', '#sort']);
  });

  it('finds code boxes that move focus on and submit the form by themselves (3.2.2, F36)', async () => {
    const findings = await run('states/context-change-on-input-otp.html');
    for (const [selector, next] of [
      ['#otp-1', '#otp-2'],
      ['#otp-2', '#otp-3'],
      ['#otp-3', '#otp-4'],
    ] as const) {
      const f = expectFinding(findings, { ruleId: 'states/context-change-on-input', selector });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ change: 'focus-moved', detail: next, value: '1' });
    }
    expect(
      expectFinding(findings, { ruleId: 'states/context-change-on-input', selector: '#otp-4' })
        .evidence.data,
    ).toMatchObject({ change: 'form-submit', control: 'text' });
    expect(inputFindings(findings)).toHaveLength(4);
  });

  it('changes date fields with the arrow keys, empty or not (3.2.2, #231)', async () => {
    const findings = await run('states/context-change-on-input-date.html');
    const day = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#day',
    });
    expect(day.tier).toBe('likely');
    expect(day.evidence.data).toMatchObject({
      change: 'navigation',
      control: 'date',
      keys: ['ArrowUp'],
    });
    // The value the key left in the field is the evidence, and it is a date.
    expect(String(day.evidence.data?.['value'])).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(day.message).toMatch(/^Changing the date or time in "Show bookings for" to /);
    const arrival = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#arrival',
    });
    expect(arrival.evidence.data).toMatchObject({ change: 'form-submit', control: 'date' });
    expect(arrival.evidence.data?.['keys']).toEqual([
      'ArrowUp',
      'ArrowRight',
      'ArrowUp',
      'ArrowRight',
      'ArrowUp',
    ]);
    expect(
      inputFindings(findings)
        .map((f) => f.target.selector)
        .sort(),
    ).toEqual(['#arrival', '#day']);
  });

  it('adds one option in multi-select lists, native and ARIA (3.2.2, #231)', async () => {
    const findings = await run('states/context-change-on-input-multiselect.html');
    const brands = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#brands',
    });
    expect(brands.evidence.data).toMatchObject({
      change: 'form-submit',
      control: 'select',
      multiple: true,
      value: 'gazelle',
    });
    expect(brands.message).toMatch(/^Also choosing the option "Gazelle" in "Brands"/);
    const topics = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#topics',
    });
    expect(topics.evidence.data).toMatchObject({
      change: 'navigation',
      control: 'listbox',
      aria: true,
      multiple: true,
      keys: ['ArrowDown', 'Space'],
      value: 'Gears',
    });
    expect(String(topics.evidence.data?.['detail'])).toMatch(/\?topics=gears$/);
    expect(
      inputFindings(findings)
        .map((f) => f.target.selector)
        .sort(),
    ).toEqual(['#brands', '#topics']);
  });

  it('finds a checkbox and radio buttons that open a window, and asks about a warned list (3.2.2, F37)', async () => {
    const findings = await run('states/context-change-on-input-windows.html');
    for (const selector of ['#size-chart', '#frame-aluminium']) {
      const f = expectFinding(findings, { ruleId: 'states/context-change-on-input', selector });
      expect(f.tier).toBe('likely');
      expect(f.evidence.data).toMatchObject({ change: 'new-window' });
    }
    const store = expectFinding(findings, {
      ruleId: 'states/context-change-on-input',
      selector: '#store',
    });
    expect(store.tier).toBe('needs-review');
    expect(store.evidence.data).toMatchObject({
      change: 'navigation',
      warned: true,
      warningSource: 'description',
    });
    expect(store.question).toMatch(/reloads with the stock.*\?$/);
    expect(inputFindings(findings)).toHaveLength(3);
  });

  it('does not blame a jump made on focus on the input, and still finds the real one (3.2.2, #231)', async () => {
    const findings = await run('states/context-change-on-input-focus-jump.html');
    // The Size list hands focus on to Quantity as soon as it gets it (3.2.1, engine-keyboard).
    expect(
      findings.some(
        (f) => f.ruleId === 'states/context-change-on-input' && f.target.selector === '#size',
      ),
    ).toBe(false);
    expect(
      expectFinding(findings, { ruleId: 'states/context-change-on-input', selector: '#sort' })
        .evidence.data,
    ).toMatchObject({ change: 'navigation' });
    expect(inputFindings(findings)).toHaveLength(1);
  });

  it('does not blame a jump a focus timer makes later on the input, and keeps a real one (3.2.2, #397)', async () => {
    const findings = await run('states/context-change-on-input-delayed-focus.html');
    // The Size list moves focus on to Quantity 150 ms after it gets focus (3.2.1): later than the
    // probe's first look, so only the focus-only pass tells it from the change.
    expect(
      findings.some(
        (f) => f.ruleId === 'states/context-change-on-input' && f.target.selector === '#size',
      ),
    ).toBe(false);
    // Choosing another country moves focus to Postcode; focusing the list alone does not.
    expect(
      expectFinding(findings, { ruleId: 'states/context-change-on-input', selector: '#country' })
        .evidence.data,
    ).toMatchObject({ change: 'focus-moved', detail: '#postcode' });
    expect(inputFindings(findings)).toHaveLength(1);
  });

  it('skips a field whose focus handler moves focus away (3.2.1, not 3.2.2)', async () => {
    const findings = await run('keyboard/context-change-on-focus-moved.html');
    expect(inputFindings(findings)).toEqual([]);
  });

  it.each([
    'states/context-change-on-input-focus-jump-ok.html',
    'states/context-change-on-input-delayed-focus-ok.html',
    'states/context-change-on-input-frameworks-ok.html',
    'states/context-change-on-input-otp-ok.html',
    'states/context-change-on-input-date-ok.html',
    'states/context-change-on-input-multiselect-ok.html',
    'states/context-change-on-input-windows-ok.html',
  ])('reports no change of context on %s (3.2.2)', async (page) => {
    expect(inputFindings(await run(page))).toEqual([]);
  });

  describe('input probe budget (3.2.2, ADR 0026)', () => {
    const reports = async (states: Record<string, number>) => {
      const fx = await harness.open('states/context-change-on-input-ok.html', {
        config: { states },
      });
      const seen: { reason: string; ruleId?: string }[] = [];
      await createStatesEngine().run({
        ...fx.ctx,
        reportIncomplete: (reason, options) =>
          seen.push({ reason, ...(options?.ruleId ? { ruleId: options.ruleId } : {}) }),
      });
      return seen;
    };

    it('reports the controls the cap left unchanged for this rule', async () => {
      expect(await reports({ maxInputs: 1 })).toEqual([
        { reason: 'cap', ruleId: 'states/context-change-on-input' },
      ]);
    });

    it('reports the controls the input budget left unchanged for this rule', async () => {
      expect(await reports({ inputBudgetMs: 1 })).toEqual([
        { reason: 'time-budget', ruleId: 'states/context-change-on-input' },
      ]);
    });

    it('reports nothing when every control was changed', async () => {
      expect(await reports({})).toEqual([]);
    });
  });

  it('finds labels that disappear once the field has a value (3.3.2, #201)', async () => {
    const findings = await run('states/vanishing-label.html');
    const city = expectFinding(findings, { ruleId: 'states/vanishing-label', selector: '#city' });
    expect(city.tier).toBe('likely');
    expect(city.wcag).toEqual(['3.3.2']);
    expect(city.evidence.data?.['kind']).toBe('label');
    expect(city.evidence.data?.['lost']).toEqual(['Town or city']);
    const postcode = expectFinding(findings, {
      ruleId: 'states/vanishing-label',
      selector: '#postcode',
    });
    expect(postcode.evidence.data?.['kind']).toBe('placeholder');
    expect(postcode.evidence.data?.['lost']).toEqual(['Postcode']);
  });

  it('keeps floating labels that move above the field, and G167 search buttons (3.3.2)', async () => {
    expectNoFinding(await run('states/vanishing-label-ok.html'), {
      ruleId: 'states/vanishing-label',
    });
  });

  it('finds formats stated only in errors, and patterns no text explains (3.3.2, #201)', async () => {
    const findings = await run('states/format-cue-missing.html');
    for (const selector of ['#dob', '#password']) {
      const f = expectFinding(findings, { ruleId: 'states/format-cue-missing', selector });
      expect(f.tier).toBe('likely');
      expect(f.page.state).toBe('form-empty#account');
      expect(f.evidence.data?.['phase']).toBe('after-submit');
    }
    const password = expectFinding(findings, {
      ruleId: 'states/format-cue-missing',
      selector: '#password',
    });
    expect((password.evidence.data?.['rules'] as { kind: string }[]).map((r) => r.kind)).toEqual([
      'length',
      'charset',
    ]);
    const ni = expectFinding(findings, { ruleId: 'states/format-cue-missing', selector: '#ni' });
    expect(ni.tier).toBe('needs-review');
    expect(ni.page.state).toBe('default');
    expect(ni.question).toMatch(/\?$/);
  });

  it('asks about errors that say only that a value is wrong, after a submit and on load (3.3.3, #459)', async () => {
    const ruleId = 'states/error-suggestion-missing';
    const findings = await run('states/error-suggestion-missing.html');
    const date = expectFinding(findings, { ruleId, selector: '#appt-date' });
    expect(date.tier).toBe('needs-review');
    expect(date.wcag).toEqual(['3.3.3']);
    expect(date.page.state).toBe('form-invalid#appointment');
    expect(date.evidence.data?.['mode']).toBe('submitted');
    expect(date.evidence.data?.['constraint']).toBe('pattern');
    expect(date.evidence.data?.['errorText']).toBe('Invalid date');
    expect(date.evidence.data?.['filled']).toBe('!');
    expect(date.question).toMatch(
      /^The form rejected "!" for "Appointment date" with "Invalid date".*\?$/,
    );
    const phone = expectFinding(findings, { ruleId, selector: '#renew-phone' });
    expect(phone.page.state).toBe('default');
    expect(phone.evidence.data?.['mode']).toBe('rendered');
    expect(phone.evidence.data?.['errorText']).toBe('Phone number is not valid');
    expect(phone.question).toMatch(/\?$/);
    const age = expectFinding(await run('states/error-message-unclear.html'), {
      ruleId,
      selector: '#join-age',
    });
    expect(age.evidence.data?.['constraint']).toBe('type');
  });

  it('asks about an empty submit answered only "Invalid date of birth" (3.3.3, #459)', async () => {
    const ruleId = 'states/error-suggestion-missing';
    const dob = expectFinding(await run('wcag/3-3-3-error-suggestion.html'), {
      ruleId,
      selector: '#dob',
    });
    expect(dob.tier).toBe('needs-review');
    expect(dob.page.state).toBe('form-empty#signup');
    expect(dob.evidence.data?.['mode']).toBe('submitted');
    expect(dob.evidence.data?.['constraint']).toBe('date');
    expect(dob.evidence.data?.['errorText']).toBe('Invalid date of birth.');
    expect(dob.evidence.data?.['filled']).toBe('');
    expect(dob.question).toMatch(
      /^The form was submitted with "Date of birth" empty and showed "Invalid date of birth\.".*\?$/,
    );
    // The seeded states page answers an empty date field with "Enter the appointment date": the
    // finding there still comes from the invalid submit.
    const date = expectFinding(await run('states/error-suggestion-missing.html'), {
      ruleId,
      selector: '#appt-date',
    });
    expect(date.page.state).toBe('form-invalid#appointment');
  });

  it('leaves errors that say what to enter, and hints that give the format, alone (3.3.3, #459)', async () => {
    const ruleId = 'states/error-suggestion-missing';
    for (const page of [
      'states/error-suggestion-missing-ok.html',
      'states/error-not-associated-ok.html',
      'states/format-cue-missing-ok.html',
      'states/error-message-unclear-ok.html',
      'wcag/3-3-3-error-suggestion-ok.html',
    ]) {
      expectNoFinding(await run(page), { ruleId });
    }
  });

  it.each(correctPatternPages)('reports nothing on the correct-pattern page %s', async (page) => {
    expectNoFinding(await run(page));
  });
});
