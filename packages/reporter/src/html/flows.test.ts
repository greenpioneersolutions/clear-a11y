import { createFinding } from '@clear-a11y/core';
import { reportData } from '../../test/report-data.js';
import { sampleFlowsResult, sampleResult, XSS } from '../../test/sample.js';
import { toHtml } from './to-html.js';

/** The flows section of a report. */
const flowsSection = (html: string) => {
  const start = html.indexOf('<section id="flows"');
  const end = html.indexOf('<section id="pages"');
  return start < 0 ? '' : html.slice(start, end);
};

describe('toHtml with recorded flows', () => {
  const result = sampleFlowsResult();
  const html = toHtml(result);
  const section = flowsSection(html);

  it('has no flows section or link when no flow ran', () => {
    const plain = toHtml(sampleResult());
    expect(plain).not.toContain('id="flows"');
    expect(plain).not.toContain('href="#flows"');
    expect(reportData(plain).flows).toBeUndefined();
  });

  it('adds a headed section, linked from the table of contents', () => {
    expect(section).toContain('<h2 id="flows-h">Recorded flows (3)</h2>');
    expect(html).toContain('<li><a href="#flows">Recorded flows (3)</a></li>');
    expect(section).toContain('<p>3 flow runs: 1 finished, 1 stopped, 1 did not start.</p>');
  });

  it('keeps a logical heading outline: h3 per flow, h4 for its lists, h5 per scan step', () => {
    const levels = [...html.matchAll(/<h([1-6])[ >]/g)].map((m) => Number(m[1]));
    for (let i = 1; i < levels.length; i++)
      expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
    expect(section.match(/<h3 /g)).toHaveLength(3);
    expect(section.match(/<h5 /g)).toHaveLength(4);
  });

  it('says in words how each flow ended, and why', () => {
    expect(section).toContain(
      '<dt>Result</dt><dd><strong>Stopped at step 4</strong>: click button &quot;Continue&quot; failed: no element matched.</dd>',
    );
    expect(section).toContain('<dt>Result</dt><dd><strong>Finished</strong>: every step ran.</dd>');
    expect(section).toContain(
      '<dt>Result</dt><dd><strong>Did not start</strong>: the environment variable ADMIN_PASSWORD is not set.</dd>',
    );
    expect(section).toContain('<dt>File</dt><dd><code>flows/checkout.json</code></dd>');
  });

  it('lists the steps that ran in plain words, with their numbers', () => {
    expect(section).toContain('<h4 id="flow-1-steps-h">Steps that ran (3)</h4>');
    expect(section).toContain(
      '<li value="2">type into label &quot;Password&quot;: ${secret:pw}</li>',
    );
    expect(section).toContain('<h4 id="flow-3-steps-h">Steps that ran (0)</h4><p>No step ran.</p>');
  });

  it('labels a scan step with engines not run "Partly checked" in text, not colour alone', () => {
    expect(section).toContain(
      '<li class="flow-scan" data-coverage="partly-checked"><h5 id="flow-1-step-3-h">Step 3: <code>checkout/cart</code> <span class="flow-status">Partly checked</span></h5>',
    );
    expect(section).toContain('Partly checked: 3 engines did not run, 1 engine did not finish');
    expect(section).toContain('<span class="flow-status">Scanned by every engine</span>');
    expect(section).toContain('<span class="flow-status">Not scanned</span>');
  });

  it("links the step's findings, and only those", () => {
    const n = (id: string) => reportData(html).findings.findIndex((f) => f.selector === id) + 1;
    expect(section).toContain(
      `<dt>Findings</dt><dd>1 from the engines that ran:<ul class="flow-list"><li><a href="#finding-${n('#cart-thumb')}">Finding ${n('#cart-thumb')}: `,
    );
    expect(section).toContain(`<a href="#finding-${n('#site-header')}">`);
    // The mobile copy of the cart finding belongs to no desktop flow run.
    expect(section.match(/href="#finding-/g)).toHaveLength(2);
  });

  it('says which engines did not run or finish, and why', () => {
    expect(section).toContain('<dt>Engines that did not run</dt>');
    expect(section).toContain(
      '<li><code>ai-alt-text</code>: it sends page content to a model, and flow pages are never sent to one.</li>',
    );
    expect(section).toContain(
      '<dt>Engines that did not finish</dt><dd><ul class="flow-list"><li><code>engine-at</code>: it ran out of its time budget.</li></ul></dd>',
    );
    expect(section).toContain('<dt>Errors</dt>');
  });

  it('says why replays were skipped and which controls were left alone', () => {
    expect(section).toContain(
      '<dt>Replays skipped</dt><dd>step 2 (click button &quot;Place order&quot;)',
    );
    expect(section).toContain('<dt>Controls not pressed</dt>');
    expect(section).toContain('<li>“Pay now” <code>#pay</code></li>');
  });

  it('says how many replays of a step were used, of its limit (ADR 0035, Amendment 2)', () => {
    expect(section).toContain('<dt>Replays</dt><dd>3 of 3 replays used, 1 of them failed.</dd>');
    expect(section).toContain('<dt>Replays</dt><dd>No replays at this step.</dd>');
  });

  it('gives a not-scanned step no findings count', () => {
    const step6 = section.slice(section.indexOf('flow-1-step-6-h'));
    expect(step6.slice(0, step6.indexOf('</li>'))).not.toContain('<dt>Findings</dt>');
  });

  it('tells the report app how many flows there are and indexes the view for search', () => {
    const data = reportData(html);
    expect(data.flows).toBe(3);
    expect(JSON.stringify(data.search)).toContain('#flows');
  });

  it('caps the finding links under a step', () => {
    const many = sampleFlowsResult();
    const base = many.findings[0]!;
    many.findings = Array.from({ length: 12 }, (_, i) =>
      createFinding({ ...base, id: undefined, target: { selector: `#thumb-${i}` } }),
    );
    const capped = flowsSection(toHtml(many));
    expect(
      capped.slice(0, capped.indexOf('flow-1-step-6-h')).match(/href="#finding-/g),
    ).toHaveLength(10);
    expect(capped).toContain('And 2 more. Search the report for <code>checkout/cart</code>');
  });

  it('escapes hostile flow names, states, reasons and control names', () => {
    const hostile = sampleFlowsResult();
    const run = hostile.flows![0]!;
    hostile.flows![0] = {
      ...run,
      name: XSS.script,
      viewport: XSS.attr,
      file: XSS.style,
      stopped: { step: 4, reason: XSS.attr },
      steps: [{ step: 1, description: XSS.script }],
      scans: [
        {
          ...run.scans[0]!,
          state: XSS.attr,
          url: XSS.js,
          replaysSkipped: XSS.script,
          skippedControls: [{ selector: XSS.attr, name: XSS.script }],
        },
      ],
    };
    const out = flowsSection(toHtml(hostile));
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('</style>');
    expect(out).not.toContain('href="javascript:');
    expect(out).toContain('&lt;script&gt;');
  });
});
