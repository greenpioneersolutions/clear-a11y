import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import type { PassInput } from '@clear-a11y/browser';
import { createAiEngine, noneProvider, splitDataBlocks } from '../src/index.js';
import { expectAiTiers, recordedProvider, runJudges } from './helpers.js';
import { resolveConfig } from '@clear-a11y/core';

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
    expect(colours.fix).toMatch(/^Available colours: olive, navy, black and tan/);
    expectAiTiers(findings);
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
    expect(icon.fix).toMatch(/^Make it decorative: alt=""/);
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
