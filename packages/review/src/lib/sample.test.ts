import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import { decideItem } from './groups.js';
import { buildQueue } from './queue.js';
import {
  alignSample,
  auditSample,
  buildSteps,
  describeReasons,
  displayPage,
  markSamplePage,
  nextStep,
  OVERLAY_SAMPLE_ROWS,
  pageCursor,
  parseSampleFile,
  sampleCoverage,
  samePageKey,
  startStep,
  toOverlayPage,
  type ReviewStep,
} from './sample.js';
import { ReviewSessionSchema } from './schema.js';
import { addManualFinding, applyVerdict, createSession, setCursor } from './session.js';
import { createManualFinding } from './manual.js';
import { finding, scanResult } from '../../test/data.js';

const SITE = 'https://shop.test/';
const url = (path: string) => `https://shop.test${path}`;
const NOW = new Date('2026-12-21T10:00:00.000Z');
const TOOL = { name: 'clear-a11y', version: '0.1.0' };

/** A sample.json as `clear-a11y sample` writes it (with the fields a review doesn't read). */
const sampleFile = (over: Record<string, unknown> = {}) => ({
  v: 1,
  generatedAt: '2026-12-20T09:00:00.000Z',
  site: SITE,
  seed: 'a1b2c3d4',
  perTemplate: 1,
  randomShare: 0.1,
  pages: 7,
  templates: [
    { id: 't1', patterns: ['/'], members: [{ url: url('/'), similarity: 1 }] },
    {
      id: 't2',
      patterns: ['/products/:n'],
      members: [1, 2, 3, 4].map((n) => ({ url: url(`/products/${n}`), similarity: 0.9 })),
    },
    {
      id: 't3',
      patterns: ['/contact-us', '/help'],
      members: [
        { url: url('/contact-us'), similarity: 1 },
        { url: url('/help'), similarity: 0.8 },
      ],
    },
  ],
  sample: [
    { url: url('/'), template: 't1', reasons: ['common'], kind: 'home' },
    { url: url('/contact-us'), template: 't3', reasons: ['common'], kind: 'contact' },
    { url: url('/products/1/'), template: 't2', reasons: ['template'] },
    { url: url('/products/3'), template: 't2', reasons: ['random'] },
  ],
  coveredBy: {
    [url('/products/2')]: url('/products/1/'),
    [url('/products/4')]: url('/products/1/'),
    [url('/help')]: url('/contact-us'),
  },
  discovery: { method: 'crawl', capped: false },
  unreadable: [],
  ...over,
});

/** Findings on the home page (violation only) and product 1 (needs-review), none elsewhere. */
const findings = () => [
  finding({ url: url('/'), selector: '#logo' }),
  finding({ url: url('/products/1'), selector: '#buy', tier: 'needs-review' }),
  finding({ url: url('/products/1'), selector: '#size', ruleId: 'at/label-missing' }),
];

const sessionWithSample = (list = findings(), result = scanResult(list)) =>
  createSession({
    result,
    reportPath: 'report.json',
    tester: 'Sam Tester',
    now: NOW,
    id: 'sample-session',
    sample: parseSampleFile(sampleFile(), '.clear-a11y/sample/sample.json'),
  });

const ids = (steps: readonly ReviewStep[]) => steps.map((s) => s.id);

describe('parseSampleFile', () => {
  it('reads a sample.json into the sample a review walks', () => {
    const s = parseSampleFile(sampleFile(), 'sample.json');
    expect(s).toMatchObject({
      file: 'sample.json',
      site: SITE,
      seed: 'a1b2c3d4',
      perTemplate: 1,
      randomShare: 0.1,
      pagesFound: 7,
    });
    expect(s.templates).toEqual([
      { id: 't1', patterns: ['/'], pages: 1 },
      { id: 't2', patterns: ['/products/:n'], pages: 4 },
      { id: 't3', patterns: ['/contact-us', '/help'], pages: 2 },
    ]);
    expect(s.pages.map((p) => [p.url, p.template, p.reasons, p.kind])).toEqual([
      [url('/'), 't1', ['common'], 'home'],
      [url('/contact-us'), 't3', ['common'], 'contact'],
      [url('/products/1/'), 't2', ['template'], undefined],
      [url('/products/3'), 't2', ['random'], undefined],
    ]);
    expect(s.pages.every((p) => !p.review)).toBe(true);
  });

  it('keeps a page listed twice once, and drops fragments', () => {
    const file = sampleFile();
    file.sample = [...file.sample, { url: `${url('/')}#top`, template: 't1', reasons: ['random'] }];
    expect(parseSampleFile(file).pages).toHaveLength(4);
  });

  it('rejects files that are not a sample, pages that are not http(s), and unknown templates', () => {
    expect(() => parseSampleFile({ format: 'clear-a11y-review-session' }, 'x.json')).toThrow(
      /x\.json is not a sample\.json from clear-a11y sample \(site: /,
    );
    expect(() => parseSampleFile(sampleFile({ sample: [] }))).toThrow(/not a sample\.json/);
    expect(() =>
      parseSampleFile(
        sampleFile({
          sample: [{ url: 'javascript:alert(1)', template: 't1', reasons: ['common'] }],
        }),
      ),
    ).toThrow(/is not an http\(s\) URL/);
    expect(() =>
      parseSampleFile(
        sampleFile({ sample: [{ url: url('/x'), template: 't9', reasons: ['random'] }] }),
      ),
    ).toThrow(/names template t9/);
  });

  it('handles a very long URL without slowing down', () => {
    const long = url(`/${'a/'.repeat(20_000)}`);
    const started = Date.now();
    const s = parseSampleFile(
      sampleFile({ sample: [{ url: long, template: 't1', reasons: ['random'] }] }),
    );
    expect(s.pages[0]?.url).toBe(long);
    expect(samePageKey(long)).toBe(long.slice(0, -1));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('alignSample', () => {
  it('spells each page as the scan does and records whether the scan loaded it', () => {
    const list = findings();
    const result = {
      ...scanResult(list),
      pages: [
        { url: url('/'), viewport: 'desktop', states: ['default'] },
        { url: url('/products/1'), viewport: 'desktop', states: ['default'] },
        { url: url('/contact-us'), viewport: 'desktop', states: [], error: 'timeout' },
      ],
    };
    const aligned = alignSample(parseSampleFile(sampleFile()), result);
    expect(aligned.pages.map((p) => [p.url, p.scanned])).toEqual([
      [url('/'), true],
      [url('/contact-us'), false],
      // The sample's trailing slash, as the report spells it.
      [url('/products/1'), true],
      [url('/products/3'), false],
    ]);
  });

  it('matches pages with and without a trailing slash, never across sites', () => {
    expect(samePageKey(url('/products/1/'))).toBe(samePageKey(url('/products/1')));
    expect(samePageKey(url('/'))).toBe(url('/'));
    expect(samePageKey('https://other.test/products/1')).not.toBe(samePageKey(url('/products/1')));
    expect(samePageKey('mailto:a@b.test')).toBeUndefined();
  });
});

describe('createSession with a sample', () => {
  it('scopes the session to the sampled pages in their order, pages without findings too', () => {
    const s = sessionWithSample();
    expect(s.scope.pages).toEqual([
      url('/'),
      url('/contact-us'),
      url('/products/1'),
      url('/products/3'),
    ]);
    expect(s.sample?.file).toBe('.clear-a11y/sample/sample.json');
    // It survives a save and load.
    expect(ReviewSessionSchema.parse(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('starts even when no sampled page has findings', () => {
    const s = sessionWithSample([finding({ url: url('/elsewhere') })]);
    expect(s.scope.pages).toHaveLength(4);
    expect(buildQueue(s)).toEqual([]);
    expect(buildSteps(s, buildQueue(s)).map((x) => x.kind)).toEqual([
      'page',
      'page',
      'page',
      'page',
    ]);
  });

  it('refuses a sample and a page list together', () => {
    expect(() =>
      createSession({
        result: scanResult(findings()),
        reportPath: 'report.json',
        tester: 'Sam',
        pages: [url('/')],
        sample: parseSampleFile(sampleFile()),
      }),
    ).toThrow(/either a sample or a list of pages/);
  });

  it('queues pages in the sample order instead of needs-review pages first', () => {
    const list = findings();
    const plain = createSession({ result: scanResult(list), reportPath: 'r', tester: 'Sam' });
    expect(buildQueue(plain)[0]?.finding.page.url).toBe(url('/products/1'));
    expect(buildQueue(sessionWithSample(list)).map((q) => q.finding.target.selector)).toEqual([
      '#logo',
      '#buy',
      '#size',
    ]);
  });
});

describe('the review walk', () => {
  it('is the queue when there is no sample', () => {
    const plain = createSession({ result: scanResult(findings()), reportPath: 'r', tester: 'Sam' });
    const queue = buildQueue(plain);
    expect(ids(buildSteps(plain, queue))).toEqual(queue.map((q) => q.finding.id));
  });

  it("puts each sampled page's stop after its findings", () => {
    const s = sessionWithSample();
    const [logo, buy, size] = s.findings.map((f) => f.id);
    const steps = buildSteps(s, buildQueue(s));
    expect(ids(steps)).toEqual([
      logo,
      pageCursor(url('/')),
      pageCursor(url('/contact-us')),
      buy,
      size,
      pageCursor(url('/products/1')),
      pageCursor(url('/products/3')),
    ]);
    const stop = steps[1];
    expect(stop).toMatchObject({ kind: 'page', n: 1, of: 4 });
  });

  it('goes from the last finding of a page to its stop, then to the next page', () => {
    let s = sessionWithSample();
    const [logo, buy] = s.findings.map((f) => f.id) as [string, string];
    s = applyVerdict(s, { findingId: logo, verdict: 'confirmed', now: NOW });
    let steps = buildSteps(s, buildQueue(s));
    expect(steps[nextStep(steps, logo)]?.id).toBe(pageCursor(url('/')));
    s = markSamplePage(s, { url: url('/'), status: 'reviewed', timeSpentMs: 1000, now: NOW });
    steps = buildSteps(s, buildQueue(s));
    expect(steps[nextStep(steps, pageCursor(url('/')))]?.id).toBe(pageCursor(url('/contact-us')));
    // Resuming at a page stop starts there; a marked stop moves on to the next open step.
    expect(steps[startStep(setCursor(s, pageCursor(url('/contact-us'))), steps)]?.id).toBe(
      pageCursor(url('/contact-us')),
    );
    expect(steps[startStep(setCursor(s, pageCursor(url('/'))), steps)]?.id).toBe(
      pageCursor(url('/contact-us')),
    );
    s = markSamplePage(s, { url: url('/contact-us'), status: 'skipped', now: NOW });
    steps = buildSteps(s, buildQueue(s));
    expect(steps[nextStep(steps, pageCursor(url('/contact-us')))]?.id).toBe(buy);
  });

  it('opens the spot-checks of a group decision first, then goes on after the representative', () => {
    const repeated = [url('/'), url('/products/1'), url('/products/3'), url('/contact-us')].map(
      (u) =>
        finding({
          url: u,
          ruleId: 'at/heading-widget',
          wcag: ['1.3.1'],
          selector: 'h1',
          evidence: { html: '<h1 class="title"></h1>' },
        }),
    );
    let s = sessionWithSample(repeated);
    const [home, contact, p1, p3] = ['/', '/contact-us', '/products/1', '/products/3'].map(
      (path) => s.findings.find((f) => f.page.url === url(path))?.id as string,
    );
    s = decideItem(s, {
      findingId: home as string,
      verdict: 'confirmed',
      mode: 'spot-check',
      random: () => 0.999,
      now: NOW,
    }).session;
    const steps = buildSteps(s, buildQueue(s));
    const checks = s.groups ? Object.values(s.groups)[0]?.spotChecks : [];
    expect(checks).toHaveLength(2);
    expect([contact, p1, p3]).toEqual(expect.arrayContaining(checks ?? []));
    const after = steps[nextStep(steps, home as string)];
    expect(checks).toContain(after?.id);
  });
});

describe('markSamplePage', () => {
  it('records the mark, adds the time and never touches findings', () => {
    let s = sessionWithSample();
    s = markSamplePage(s, {
      url: url('/contact-us'),
      status: 'skipped',
      timeSpentMs: 1200,
      now: NOW,
    });
    s = markSamplePage(s, {
      url: url('/contact-us'),
      status: 'reviewed',
      note: '  Checked the form by keyboard.  ',
      timeSpentMs: 800,
      now: new Date('2026-12-21T10:05:00.000Z'),
    });
    expect(s.sample?.pages[1]?.review).toEqual({
      status: 'reviewed',
      at: '2026-12-21T10:05:00.000Z',
      note: 'Checked the form by keyboard.',
      timeSpentMs: 2000,
    });
    expect(s.updatedAt).toBe('2026-12-21T10:05:00.000Z');
    expect(s.findings).toEqual(sessionWithSample().findings);
    expect(s.verdicts).toEqual({});
  });

  it('refuses a page that is not in the sample, or a session without one', () => {
    expect(() =>
      markSamplePage(sessionWithSample(), { url: url('/products/2'), status: 'reviewed' }),
    ).toThrow(/not a page of this review's sample/);
    const plain = createSession({ result: scanResult(findings()), reportPath: 'r', tester: 'Sam' });
    expect(() => markSamplePage(plain, { url: url('/'), status: 'reviewed' })).toThrow();
  });
});

describe('sampleCoverage', () => {
  it('counts reviewed pages, templates with a reviewed page and the pages those templates hold', () => {
    let s = sessionWithSample();
    expect(sampleCoverage(s)).toEqual({
      sampled: 4,
      reviewed: 0,
      skipped: 0,
      open: 4,
      templates: 3,
      templatesReviewed: 0,
      pagesFound: 7,
      pagesRepresented: 0,
    });
    s = markSamplePage(s, { url: url('/products/3'), status: 'reviewed', now: NOW });
    s = markSamplePage(s, { url: url('/'), status: 'reviewed', now: NOW });
    s = markSamplePage(s, { url: url('/contact-us'), status: 'skipped', now: NOW });
    expect(sampleCoverage(s)).toEqual({
      sampled: 4,
      reviewed: 2,
      skipped: 1,
      open: 1,
      templates: 3,
      templatesReviewed: 2,
      pagesFound: 7,
      pagesRepresented: 5,
    });
    const plain = createSession({ result: scanResult(findings()), reportPath: 'r', tester: 'Sam' });
    expect(sampleCoverage(plain)).toBeUndefined();
  });
});

describe('page stop text', () => {
  it('says why a page is in the sample', () => {
    expect(describeReasons({ reasons: ['common'], kind: 'home' })).toBe(
      'a common page (the home page)',
    );
    expect(describeReasons({ reasons: ['common', 'essential', 'random'], kind: 'legal' })).toBe(
      'a common page (a legal page), a page of an essential flow and a random pick',
    );
    expect(describeReasons({ reasons: ['template'] })).toBe('the example of its template');
    expect(displayPage(url('/products/1?colour=red'), SITE)).toBe('/products/1?colour=red');
    expect(displayPage('https://other.test/a', SITE)).toBe('https://other.test/a');
  });

  it('shows the page, its template, what was decided on it, and the sample around it', () => {
    let s = sessionWithSample();
    const buy = s.findings[1]?.id as string;
    s = applyVerdict(s, { findingId: buy, verdict: 'confirmed', now: NOW });
    s = addManualFinding(
      s,
      createManualFinding({
        page: { url: url('/products/1'), state: 'default', viewport: 'desktop' },
        selector: '#gallery',
        sc: '1.1.1',
        note: 'The gallery images have no text alternative.',
        tester: 'Sam Tester',
      }),
      NOW,
    );
    const steps = buildSteps(s, buildQueue(s));
    const at = steps.findIndex((x) => x.id === pageCursor(url('/products/1')));
    const step = steps[at] as Extract<ReviewStep, { kind: 'page' }>;
    const view = toOverlayPage(s, step, at + 1, steps.length, 4, { notice: 'Saved.' });
    expect(view).toMatchObject({
      url: url('/products/1'),
      page: '/products/1',
      position: 6,
      total: 7,
      pending: 4,
      n: 3,
      of: 4,
      why: 'In the sample as the example of its template.',
      template: 'Template t2: 4 pages found with this layout.',
      found: 'You decided 1 of its 2 findings. You logged 1 issue here.',
      notice: 'Saved.',
    });
    expect(view.review).toBeUndefined();
    expect(view.sample.rows.map((r) => [r.page, r.template, r.status, r.current])).toEqual([
      ['/', 't1', 'Not reviewed yet', false],
      ['/contact-us', 't3', 'Not reviewed yet', false],
      ['/products/1', 't2', 'Not reviewed yet', true],
      ['/products/3', 't2', 'Not reviewed yet', false],
    ]);
    expect(view.sample.more).toBe(0);
  });

  it('says when the scan did not load a sampled page', () => {
    const list = findings();
    const s = sessionWithSample(list, {
      ...scanResult(list),
      pages: [{ url: url('/products/1'), viewport: 'desktop', states: ['default'] }],
    });
    const steps = buildSteps(s, buildQueue(s));
    const at = steps.findIndex((x) => x.id === pageCursor(url('/contact-us')));
    const view = toOverlayPage(
      s,
      steps[at] as Extract<ReviewStep, { kind: 'page' }>,
      at + 1,
      steps.length,
      7,
    );
    expect(view.found).toBe(
      'The scan being reviewed did not load this page, so it has no findings here.',
    );
  });

  it('lists at most 30 rows of a long sample, always with the current page', () => {
    const many = Array.from({ length: 80 }, (_, i) => url(`/p/${i}`));
    const file = sampleFile({
      pages: 80,
      templates: [{ id: 't1', patterns: ['/p/:n'], members: many.map((u) => ({ url: u })) }],
      sample: many.map((u) => ({ url: u, template: 't1', reasons: ['random'] })),
    });
    const s = createSession({
      result: scanResult([]),
      reportPath: 'r',
      tester: 'Sam',
      sample: parseSampleFile(file),
    });
    const steps = buildSteps(s, buildQueue(s));
    for (const n of [0, 50, 79]) {
      const view = toOverlayPage(
        s,
        steps[n] as Extract<ReviewStep, { kind: 'page' }>,
        n + 1,
        80,
        80,
      );
      expect(view.sample.rows).toHaveLength(OVERLAY_SAMPLE_ROWS);
      expect(view.sample.more).toBe(50);
      expect(view.sample.rows.filter((r) => r.current).map((r) => r.page)).toEqual([`/p/${n}`]);
    }
  });
});

describe('the audit report states the sample and its coverage', () => {
  it('adds the sample to audit.json and audit.html', () => {
    let s = sessionWithSample();
    const [logo] = s.findings.map((f) => f.id) as [string];
    s = applyVerdict(s, { findingId: logo, verdict: 'confirmed', now: NOW });
    s = markSamplePage(s, {
      url: url('/'),
      status: 'reviewed',
      note: 'Checked <nav> by keyboard.',
      now: NOW,
    });
    s = markSamplePage(s, { url: url('/contact-us'), status: 'skipped', now: NOW });
    const report = buildAuditReport(s, TOOL, NOW);
    expect(report.sample).toEqual(auditSample(s));
    expect(report.sample?.coverage).toMatchObject({
      sampled: 4,
      reviewed: 1,
      skipped: 1,
      open: 2,
      templatesReviewed: 1,
      pagesRepresented: 1,
    });
    expect(report.sample?.pages.map((p) => [p.url, p.findings, p.decided])).toEqual([
      [url('/'), 1, 1],
      [url('/contact-us'), 0, 0],
      [url('/products/1'), 2, 0],
      [url('/products/3'), 0, 0],
    ]);
    expect(report.sample?.templates.map((t) => [t.id, t.pages, t.sampled, t.reviewed])).toEqual([
      ['t1', 1, 1, 1],
      ['t2', 4, 2, 0],
      ['t3', 2, 1, 0],
    ]);
    // Findings come in the sample's order in the report too.
    expect(report.notReviewed.map((i) => i.finding.page.url)).toEqual([
      url('/products/1'),
      url('/products/1'),
    ]);

    const html = renderAuditHtml(report);
    expect(html).toContain('<li><a href="#sample">Page sample</a></li>');
    expect(html).toContain('<h2 id="sample-h">Page sample (WCAG-EM)</h2>');
    expect(html).toContain('<li><strong>1 of 4</strong> sampled pages reviewed</li>');
    expect(html).toContain('<li><strong>1 of 3</strong> templates with a reviewed page</li>');
    expect(html).toContain('<li><strong>1 of 7</strong> pages found are in those templates</li>');
    expect(html).toContain('Seed <code>a1b2c3d4</code>');
    expect(html).toContain('<code>.clear-a11y/sample/sample.json</code>');
    expect(html).toContain('Note: Checked &lt;nav&gt; by keyboard.');
    expect(html).toContain('1 sampled page was passed over, and 2 were not reached yet.');
    expect(html).toContain('<td>a common page (the home page)</td>');
    expect(html).toContain('<td>1 of 1 decided</td>');
    expect(html).toContain('<td>Not in the scan</td>');
    expect(html).not.toMatch(/\b(passes|conforms to|compliant with|meets) (wcag|\d\.\d)/i);
  });

  it('has no sample section without a sample', () => {
    const plain = createSession({ result: scanResult(findings()), reportPath: 'r', tester: 'Sam' });
    const report = buildAuditReport(plain, TOOL, NOW);
    expect(report.sample).toBeUndefined();
    expect(renderAuditHtml(report)).not.toContain('id="sample"');
  });
});
