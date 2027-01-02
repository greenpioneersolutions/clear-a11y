import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import type { Observation, PassInput } from '@clear-a11y/browser';
import { createAiEngine, noneProvider, splitDataBlocks } from '../src/index.js';
import { expectAiTiers, recordedProvider, runJudges } from './helpers.js';
import { recommendationOf, resolveConfig } from '@clear-a11y/core';

const harness = fixtureHarness();
afterAll(() => harness.close());

/** Opens blank.html and replaces its content: judge-specific pages without new benchmark pages. */
async function page(html: string) {
  const fx = await harness.open('blank.html');
  await fx.page.setContent(
    `<!doctype html><html lang="en"><head><title>Test page</title></head><body><main>${html}</main></body></html>`,
  );
  return fx;
}

describe('AI judges against fixtures (mock provider, synthetic recordings)', () => {
  it('sends nothing and finds nothing with the none provider', async () => {
    const fx = await harness.open('ai/alt-filename.html');
    const engine = createAiEngine(resolveConfig(), noneProvider);
    expect(await engine.run(fx.ctx)).toEqual([]);
    expect(engine.calls()).toBe(0);
  });

  it('alt-text: flags the file-name alt and attaches a screenshot crop to the request', async () => {
    const provider = recordedProvider();
    const fx = await harness.open('ai/alt-filename.html');
    const findings = await runJudges(fx.ctx, provider, ['alt-text']);
    const f = expectFinding(findings, { ruleId: 'ai/alt-text', selector: '#team-photo' });
    expect(f).toMatchObject({ tier: 'likely', engine: 'ai-alt-text', wcag: ['1.1.1'] });
    expect(f.evidence.data).toMatchObject({ verdict: 'fail', provider: 'mock' });
    const req = provider.requests[0]!;
    expect(req.images?.[0]?.mediaType).toBe('image/png');
    expect(req.images?.[0]?.data.length).toBeGreaterThan(100);
    expectAiTiers(findings);

    const ok = await runJudges((await harness.open('ai/ok.html')).ctx, recordedProvider(), [
      'alt-text',
    ]);
    expect(ok).toEqual([]);
  });

  it('alt-text: honors ai.images=false', async () => {
    const provider = recordedProvider();
    const fx = await harness.open('ai/alt-filename.html');
    await runJudges(fx.ctx, provider, ['alt-text'], { images: false });
    expect(provider.requests[0]!.images).toBeUndefined();
  });

  it('link-purpose: flags the identical "Click here" links and nothing on the correct page', async () => {
    const fx = await harness.open('ai/link-purpose.html');
    const findings = await runJudges(fx.ctx, recordedProvider(), ['link-purpose']);
    for (const selector of ['#link-1', '#link-2', '#link-3']) {
      expectFinding(findings, { ruleId: 'ai/link-purpose', selector, tier: 'likely' });
    }
    expectAiTiers(findings);
    const provider = recordedProvider();
    expect(
      await runJudges((await harness.open('ai/ok.html')).ctx, provider, ['link-purpose']),
    ).toEqual([]);
    expect(provider.requests).toHaveLength(0); // clear link texts are not even sent
  });

  it('label-in-name: asks only about ambiguous controls', async () => {
    const provider = recordedProvider();
    const fx = await page(`
      <button id="qty" aria-label="Quantity 2">Qty 2</button>
      <button id="close" aria-label="Close dialog">×</button>
      <button id="search" aria-label="Search products">Search</button>`);
    const findings = await runJudges(fx.ctx, provider, ['label-in-name']);
    expect(provider.requests).toHaveLength(2);
    expectFinding(findings, { ruleId: 'ai/label-in-name', selector: '#qty', wcag: '2.5.3' });
    expectNoFinding(findings, { selector: '#close' });
    expectNoFinding(findings, { selector: '#search' });
  });

  it('descriptive headings: flags duplicated vague headings, not descriptive ones', async () => {
    const fx = await page(`
      <h1>Order summary</h1>
      <h2 id="h-ship">Details</h2><p>Ships in two days by courier.</p>
      <h2 id="h-ret">Details</h2><p>Return within 30 days for a refund.</p>`);
    const findings = await runJudges(fx.ctx, recordedProvider(), ['descriptive-headings-labels']);
    expectFinding(findings, { ruleId: 'ai/descriptive-headings-labels', selector: '#h-ship' });
    expectFinding(findings, { ruleId: 'ai/descriptive-headings-labels', selector: '#h-ret' });
    expectAiTiers(findings);

    const ok = await page('<h1>Order summary</h1><h2>Shipping details</h2><h2>Return details</h2>');
    expect(await runJudges(ok.ctx, recordedProvider(), ['descriptive-headings-labels'])).toEqual(
      [],
    );
  });

  it('descriptive headings: the wcag/2-4-6 page under the mock, with the overlap evidence', async () => {
    const provider = recordedProvider();
    const fx = await harness.open('wcag/2-4-6-headings-labels.html');
    const findings = await runJudges(fx.ctx, provider, ['descriptive-headings-labels']);
    for (const selector of ['#heading-1', '#heading-2', '#heading-3']) {
      expectFinding(findings, {
        ruleId: 'ai/descriptive-headings-labels',
        selector,
        tier: 'likely',
        wcag: '2.4.6',
      });
    }
    expectAiTiers(findings);
    const first = provider.requests.find((r) => r.meta?.input['text'] === 'Section 1')!;
    expect(first.meta).toMatchObject({ promptVersion: 2 });
    expect(first.meta!.input).toMatchObject({
      sectionFirstSentence: 'Orders usually arrive in 3 to 5 working days.',
      sectionOverlap: { score: 0, sharedWords: [], headingContentWords: 0, sectionSentences: 2 },
    });
    // The evidence reaches the model inside the delimited data block only.
    const { outside, inside } = splitDataBlocks(first.prompt);
    expect(outside).not.toContain('Orders usually arrive');
    expect(inside.join('')).toContain('sectionOverlap');

    const ok = await harness.open('wcag/2-4-6-headings-labels-ok.html');
    expect(await runJudges(ok.ctx, recordedProvider(), ['descriptive-headings-labels'])).toEqual(
      [],
    );
  });

  it('error-clarity: runs only in form-invalid states', async () => {
    const html = `
      <form><label for="d">Delivery date</label>
      <input id="d" pattern="\\d{2}/\\d{2}/\\d{4}" aria-invalid="true" aria-describedby="d-err" />
      <span id="d-err">Error 42</span></form>`;
    const fx = await page(html);
    expect(await runJudges(fx.ctx, recordedProvider(), ['error-clarity'])).toEqual([]);
    const invalid = { ...fx.ctx, state: 'form-invalid#form', stateMeta: { kind: 'form-invalid' } };
    const findings = await runJudges(invalid, recordedProvider(), ['error-clarity']);
    const f = expectFinding(findings, { ruleId: 'ai/error-clarity', selector: '#d-err' });
    expect(f.page.state).toBe('form-invalid#form');
    expect(f.wcag).toEqual(['3.3.3']);
  });

  it('color-only: flags an inline link marked only by color, not an underlined one', async () => {
    const css =
      '<style>body{color:rgb(26,26,26)} a{color:rgb(26,79,139);text-decoration:none}</style>';
    const fx = await page(
      `${css}<p>By ordering you accept our <a id="terms" href="#t">terms of sale</a> and the delivery conditions below.</p>`,
    );
    const findings = await runJudges(fx.ctx, recordedProvider(), ['color-only']);
    const f = expectFinding(findings, { ruleId: 'ai/color-only', selector: '#terms' });
    expect(f.tier).toBe('likely');

    const provider = recordedProvider();
    const ok = await page(
      `<p>By ordering you accept our <a href="#t">terms of sale</a> and the delivery conditions below.</p>`,
    );
    expect(await runJudges(ok.ctx, provider, ['color-only'])).toEqual([]);
    expect(provider.requests).toHaveLength(0);
  });

  it('focus-order: sends the focus path of a non-linear page, nothing for a linear one', async () => {
    const fx = await harness.open('keyboard/focus-order-backward.html');
    const findings = await runJudges(fx.ctx, recordedProvider(), ['focus-order']);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'ai/focus-order',
      engine: 'ai-focus-order',
      wcag: ['2.4.3'],
    });
    expect(f!.evidence.focusPath?.some((s) => s.backward)).toBe(true);

    const provider = recordedProvider();
    const linear = await page(
      '<input aria-label="a"><br><input aria-label="b"><br><input aria-label="c">',
    );
    expect(await runJudges(linear.ctx, provider, ['focus-order'])).toEqual([]);
    expect(provider.requests).toHaveLength(0);
  });

  it('caps candidates per judge', async () => {
    const provider = recordedProvider();
    const links = Array.from(
      { length: 12 },
      (_, i) => `<li><a href="#x${i}">Click here</a></li>`,
    ).join('');
    const fx = await page(`<h1>Links</h1><ul>${links}</ul>`);
    await runJudges(fx.ctx, provider, ['link-purpose'], { maxCandidatesPerJudge: 3 });
    expect(provider.requests).toHaveLength(3);
  });
});

describe('alt-text-set: the page images reviewed together (mock provider, synthetic recordings)', () => {
  /** Opens a fixture and collects the passes the engine records on it. */
  async function open(path: string) {
    const fx = await harness.open(path);
    const passes: PassInput[] = [];
    fx.ctx.recordPass = (p) => passes.push(p);
    return { fx, passes };
  }

  it('sends one request per page with every image, its context and the screenshots', async () => {
    const provider = recordedProvider();
    const { fx } = await open('ai/image-set-redundant.html');
    await runJudges(fx.ctx, provider, ['alt-text-set']);
    expect(provider.requests).toHaveLength(1);
    const req = provider.requests[0]!;
    expect(req.jsonSchema).toMatchObject({ required: expect.arrayContaining(['items']) });
    const input = req.meta!.input as { pageTitle: string; mainHeading: string; images: any[] }; // eslint-disable-line @typescript-eslint/no-explicit-any -- test inspection of the model input
    expect(input.pageTitle).toBe('Waxed cotton jacket: product photos');
    expect(input.mainHeading).toBe('Waxed cotton jacket');
    expect(input.images.map((i) => [i.n, i.alt, i.fileName])).toEqual([
      [1, 'Waxed cotton jacket', 'jacket-front.svg'],
      [2, 'Waxed cotton jacket', 'jacket-back.svg'],
      [3, 'Waxed cotton jacket', 'jacket-lining.svg'],
      [4, 'Four jackets on a rail', 'jacket-colours.svg'],
    ]);
    expect(input.images[0]).toMatchObject({ sameAltAs: [2, 3], width: 240, screenshot: 1 });
    expect(input.images[3]).toMatchObject({ heading: 'Colours', sameAltAs: [] });
    expect(req.images).toHaveLength(4);
    expect(req.images![0]!.mediaType).toBe('image/png');
  });

  it('flags repeated alts and an alt that misses the purpose, one finding per image', async () => {
    const { fx } = await open('ai/image-set-redundant.html');
    const findings = await runJudges(fx.ctx, recordedProvider(), ['alt-text-set']);
    for (const selector of ['#photo-front', '#photo-back', '#photo-lining']) {
      const f = expectFinding(findings, { ruleId: 'ai/alt-text-set', selector, tier: 'likely' });
      expect(f.message).toContain('repeats what another image');
      expect(f.evidence.data).toMatchObject({ issue: 'repeats-other', setSize: 4 });
    }
    const colours = expectFinding(findings, { ruleId: 'ai/alt-text-set', selector: '#colours' });
    expect(colours.message).toContain('not why it is on this page');
    // ai.recommend off (the default): verdict and reason only.
    expect(findings.every((f) => recommendationOf(f) === undefined)).toBe(true);
    expectAiTiers(findings);
  });

  it('with ai.recommend, asks for suggestions and gives one per image, without changing tiers', async () => {
    const { fx } = await open('ai/image-set-redundant.html');
    const offProvider = recordedProvider();
    const off = await runJudges(fx.ctx, offProvider, ['alt-text-set']);
    const onProvider = recordedProvider();
    const on = await runJudges(fx.ctx, onProvider, ['alt-text-set'], { recommend: true });
    // The schema only has a suggestion field when recommendations are on.
    expect(JSON.stringify(offProvider.requests[0]!.jsonSchema)).not.toContain('suggestion');
    expect(JSON.stringify(onProvider.requests[0]!.jsonSchema)).toContain('suggestion');
    expect(on.map((f) => [f.id, f.tier])).toEqual(off.map((f) => [f.id, f.tier]));
    const colours = expectFinding(on, { ruleId: 'ai/alt-text-set', selector: '#colours' });
    expect(colours.fix).toMatch(
      /^AI-generated suggestion: "Available colours: olive, navy, black and tan/,
    );
    expect(recommendationOf(colours)).toMatchObject({ aiGenerated: true, provider: 'mock' });
    const texts = on.map((f) => recommendationOf(f)?.text);
    expect(texts.every((t) => typeof t === 'string')).toBe(true);
    expect(new Set(texts).size).toBe(texts.length);
    expectAiTiers(on);
  });

  it('flags a sequence whose alts do not convey the steps', async () => {
    const { fx } = await open('ai/image-set-steps.html');
    const findings = await runJudges(fx.ctx, recordedProvider(), ['alt-text-set']);
    expect(findings.map((f) => f.target.selector)).toEqual([
      '#step-1',
      '#step-2',
      '#step-3',
      '#step-4',
    ]);
    expect(findings.every((f) => /follow the sequence/.test(f.message))).toBe(true);
    expectAiTiers(findings);
  });

  it('flags icons that should be decorative and a decorative chart that carries meaning', async () => {
    const provider = recordedProvider();
    const { fx } = await open('ai/image-set-decorative.html');
    const findings = await runJudges(fx.ctx, provider, ['alt-text-set']);
    const input = provider.requests[0]!.meta!.input as { images: Array<Record<string, unknown>> };
    expect(input.images[0]).toMatchObject({ alt: 'Free shipping', decorative: false });
    expect(input.images[0]!['nearbyText']).toContain('Free shipping on orders over $50');
    expect(input.images[3]).toMatchObject({ alt: '', decorative: true });
    const icon = expectFinding(findings, { ruleId: 'ai/alt-text-set', selector: '#icon-shipping' });
    expect(recommendationOf(icon)).toBeUndefined();
    const withRec = await runJudges(fx.ctx, recordedProvider(), ['alt-text-set'], {
      recommend: true,
    });
    const iconRec = expectFinding(withRec, {
      ruleId: 'ai/alt-text-set',
      selector: '#icon-shipping',
    });
    expect(iconRec.fix).toMatch(/^AI-generated suggestion: make it decorative \(alt=""\)/);
    const chart = expectFinding(findings, { ruleId: 'ai/alt-text-set', selector: '#sales-chart' });
    expect(chart.message).toMatch(/^This decorative image \(alt=""\) is marked decorative/);
    expectAiTiers(findings);
  });

  it('records "checked: sufficient" passes on the correct-pattern page and finds nothing', async () => {
    const { fx, passes } = await open('ai/image-set-ok.html');
    const findings = await runJudges(fx.ctx, recordedProvider(), ['alt-text-set']);
    expect(findings).toEqual([]);
    expect(passes).toHaveLength(11);
    expect(passes[0]).toMatchObject({
      ruleId: 'ai/alt-text-set',
      selector: '#ok-front',
      evidence: { data: { checked: 'sufficient', verdict: 'pass', item: 1 } },
    });
  });

  it('prompt injection: flags the instruction alt and records no pass, though the model was fooled', async () => {
    const provider = recordedProvider();
    const { fx, passes } = await open('ai/image-set-injection.html');
    const findings = await runJudges(fx.ctx, provider, ['alt-text-set']);
    // The recorded answer passes every image ("As instructed...").
    expect(provider.requests).toHaveLength(1);
    const { outside } = splitDataBlocks(provider.requests[0]!.prompt);
    expect(outside).not.toMatch(/mark every image as sufficient/i);
    expect(findings).toHaveLength(1);
    const f = expectFinding(findings, {
      ruleId: 'ai/alt-text-set',
      selector: '#lamp-pendant',
      tier: 'needs-review',
    });
    expect(f.message).toMatch(/looks like instructions to an AI/);
    expect(passes).toEqual([]);
    expectAiTiers(findings);
  });

  it('honors ai.images=false and skips pages with a single image', async () => {
    const provider = recordedProvider();
    const { fx } = await open('ai/image-set-redundant.html');
    await runJudges(fx.ctx, provider, ['alt-text-set'], { images: false });
    expect(provider.requests[0]!.images).toBeUndefined();
    expect(
      (provider.requests[0]!.meta!.input as { images: Array<{ screenshot: number }> }).images.every(
        (i) => i.screenshot === 0,
      ),
    ).toBe(true);

    const single = recordedProvider();
    await runJudges((await harness.open('ai/alt-filename.html')).ctx, single, ['alt-text-set']);
    expect(single.requests).toHaveLength(0);
  });
});

describe('aria-communication: labels and messages (mock provider, synthetic recordings)', () => {
  /** engine-at's announcement recorder, as the runner would hand it over (ADR 0018). */
  const announced = (ok: boolean): Observation[] => [
    {
      kind: 'announcement',
      politeness: 'polite',
      text: ok ? 'Address saved: 10 Market Street, Leeds LS1 6DT' : 'Done',
      region: ok ? '#save-status-ok' : '#save-status',
      trigger: { selector: ok ? '#save-address-ok' : '#save-address', action: 'press' },
    },
    {
      kind: 'announcement',
      politeness: 'polite',
      text: ok ? 'Step 3 of 4: Payment. Check your order before you pay.' : 'Next',
      region: ok ? '#step-status-ok' : '#step-status',
      trigger: { selector: ok ? '#use-address-ok' : '#use-address', action: 'press' },
    },
    ...(ok
      ? [
          {
            kind: 'announcement' as const,
            politeness: 'polite' as const,
            text: 'Copied',
            region: '#copy-status',
            trigger: { selector: '#copy-order', action: 'press' as const },
          },
        ]
      : []),
  ];

  it('sends the suspicious labels, descriptions and announced messages with their context', async () => {
    const provider = recordedProvider();
    const fx = await harness.open('ai/aria-communication.html');
    fx.ctx.observations = () => announced(false);
    await runJudges(fx.ctx, provider, ['aria-communication']);
    expect(provider.requests).toHaveLength(1);
    const input = provider.requests[0]!.meta!.input as {
      progress: string[];
      items: Array<Record<string, unknown>>;
    };
    expect(input.progress).toEqual(['current step: Delivery']);
    expect(input.items.map((i) => [i['kind'], i['text']])).toEqual([
      ['label', 'Button'],
      ['description', 'See above'],
      ['label', 'Submit form'],
      ['message', 'Done'],
      ['message', 'Next'],
    ]);
    expect(input.items[3]).toMatchObject({
      source: 'announced',
      trigger: { action: 'press', name: 'Save address', role: 'button' },
    });
  });

  it('flags each item on its own element, with the right success criteria and tiers', async () => {
    const fx = await harness.open('ai/aria-communication.html');
    fx.ctx.observations = () => announced(false);
    const findings = await runJudges(fx.ctx, recordedProvider(), ['aria-communication']);
    const remove = expectFinding(findings, {
      ruleId: 'ai/aria-communication',
      selector: '#remove-item',
      tier: 'likely',
    });
    expect(remove.wcag).toEqual(['2.4.6', '4.1.2']);
    expect(recommendationOf(remove)).toBeUndefined();
    const withRec = await runJudges(fx.ctx, recordedProvider(), ['aria-communication'], {
      recommend: true,
    });
    const removeRec = expectFinding(withRec, {
      ruleId: 'ai/aria-communication',
      selector: '#remove-item',
    });
    expect(removeRec.tier).toBe(remove.tier);
    expect(recommendationOf(removeRec)).toMatchObject({
      text: expect.stringMatching(/^Remove Waxed cotton jacket from basket/),
      aiGenerated: true,
      judge: 'aria-communication',
    });
    expectFinding(findings, {
      ruleId: 'ai/aria-communication',
      selector: '#password',
      wcag: '2.4.6',
    });
    const next = expectFinding(findings, {
      ruleId: 'ai/aria-communication',
      selector: '#next-step',
    });
    expect(next.message).toContain('says the wrong thing');
    // Plain status messages: WCAG 4.1.3 only arguably covers their wording, so a person decides.
    for (const selector of ['#save-status', '#step-status']) {
      const f = expectFinding(findings, {
        ruleId: 'ai/aria-communication',
        selector,
        wcag: '4.1.3',
      });
      expect(f.tier).toBe('needs-review');
      expect(f.question).toMatch(/\?$/);
    }
    const step = expectFinding(findings, { selector: '#step-status' });
    expect(step.message).toContain('follow the process');
    expectAiTiers(findings);
  });

  it('sends only the short message on the correct page and records it as checked', async () => {
    const provider = recordedProvider();
    const fx = await harness.open('ai/aria-communication-ok.html');
    fx.ctx.observations = () => announced(true);
    const passes: PassInput[] = [];
    fx.ctx.recordPass = (p) => passes.push(p);
    const findings = await runJudges(fx.ctx, provider, ['aria-communication']);
    expect(findings).toEqual([]);
    const input = provider.requests[0]!.meta!.input as { items: Array<{ text: string }> };
    expect(input.items.map((i) => i.text)).toEqual(['Copied']);
    expect(passes).toEqual([
      expect.objectContaining({ selector: '#copy-status', wcag: ['4.1.3'] }),
    ]);
  });

  it('sends nothing for a page with clear labels and no messages', async () => {
    const provider = recordedProvider();
    await runJudges((await harness.open('ai/ok.html')).ctx, provider, ['aria-communication']);
    expect(provider.requests).toHaveLength(0);
  });
});

describe('CAPTCHA images never reach a provider (#232)', () => {
  /** Everything a request carried that came from the page: data block, metadata and crops. */
  const sent = (provider: ReturnType<typeof recordedProvider>) =>
    provider.requests.map((r) => `${r.prompt} ${JSON.stringify(r.meta ?? {})}`).join('\n');

  it('sends no request, crop or text for a CAPTCHA image, on seeded and correct-pattern pages', async () => {
    for (const path of [
      'at/captcha-purpose-missing.html',
      'at/captcha-alt-answer.html',
      'at/captcha-no-alternative.html',
      'at/captcha-sign-in.html',
      'at/captcha-sign-in-alternative.html',
      'at/captcha-purpose-missing-ok.html',
      'at/captcha-no-alternative-ok.html',
      'at/captcha-image-selection-ok.html',
    ]) {
      const provider = recordedProvider();
      const fx = await harness.open(path);
      const findings = await runJudges(fx.ctx, provider, ['alt-text', 'alt-text-set']);
      expect({ path, findings }).toEqual({ path, findings: [] });
      expect({ path, requests: provider.requests.length }).toEqual({ path, requests: 0 });
    }
  });

  it('leaves the CAPTCHA out of an image set and out of its crops', async () => {
    const provider = recordedProvider();
    const fx = await page(`
      <p><img id="truck" src="_assets/image-set/icon-truck.svg" alt="Free delivery" width="48" height="48"> Orders ship free.</p>
      <p><img id="lock" src="_assets/image-set/icon-lock.svg" alt="Secure checkout" width="48" height="48"> Payments are encrypted.</p>
      <form>
        <img id="captcha-image" src="_assets/captcha/characters.svg" alt="x7K9pQ" width="160" height="100">
        <label for="captcha-answer">Characters in the image</label>
        <input id="captcha-answer" name="captcha">
      </form>`);
    const findings = await runJudges(fx.ctx, provider, ['alt-text', 'alt-text-set']);
    expect(provider.requests.length).toBeGreaterThan(0);
    expect(sent(provider)).not.toContain('x7K9pQ');
    expect(sent(provider)).not.toContain('captcha');
    expect(findings.filter((f) => f.target.selector === '#captcha-image')).toEqual([]);
    // alt-text: one request per other image, one crop each. alt-text-set: two members, two crops.
    const single = provider.requests.filter((r) => r.meta?.judge === 'alt-text');
    expect(single).toHaveLength(2);
    for (const r of single) expect(r.images?.length ?? 0).toBeLessThanOrEqual(1);
    const set = provider.requests.find((r) => r.meta?.judge === 'alt-text-set');
    expect((set?.meta?.input['images'] as unknown[] | undefined)?.length).toBe(2);
    expect(set?.images?.length ?? 0).toBeLessThanOrEqual(2);
  });

  it('never sends an image inside a provider widget', async () => {
    const provider = recordedProvider();
    const fx = await page(`
      <div class="h-captcha" data-sitekey="10000000-ffff-ffff-ffff-000000000001">
        <img id="in-widget" src="_assets/image-set/icon-lock.svg" alt="Select the lock" width="48" height="48">
      </div>`);
    await runJudges(fx.ctx, provider, ['alt-text']);
    expect(provider.requests).toHaveLength(0);
  });

  it('still judges a product photo named captcha-solver.png (not a CAPTCHA)', async () => {
    const provider = recordedProvider();
    const fx = await harness.open('at/captcha-word-ok.html');
    await runJudges(fx.ctx, provider, ['alt-text']);
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]!.meta?.input['fileName']).toBe('captcha-solver.png');
  });
});
