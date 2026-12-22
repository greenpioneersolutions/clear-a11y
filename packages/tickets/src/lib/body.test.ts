import { instanceKey } from '@clear-a11y/core';
import { parseTicketInput } from './input.js';
import { codeSpan, escapeMarkdown, toAdf, toHtml, toMarkdown, toPlainText } from './render.js';
import {
  buildTickets,
  keyMarker,
  MAX_INSTANCES_PER_TICKET,
  parseKeyMarker,
  routeFor,
  ticketKey,
} from './ticket.js';
import { code, codeSpansOnly, link, markdownToBlocks, parseInline, strong, text } from './doc.js';
import { trimTrailingSlashes } from './http.js';
import { config, finding, PAGE, report, repoFinding } from '../test/samples.js';

const inputOf = (findings = [finding()]) => parseTicketInput(JSON.stringify(report(findings)));

describe('ticket body', () => {
  it('carries message, WCAG, tier, place, evidence, fix guidance and the retest command', () => {
    const [ticket] = buildTickets(inputOf(), {
      config: config(),
      reportPath: 'audit-1/report.json',
      attachScreenshots: false,
    });
    const md = toMarkdown(ticket!.doc, keyMarker(ticket!.key));
    expect(ticket!.title).toBe('Focus indicator not visible: "Pay now" on /checkout');
    for (const part of [
      'The focus indicator of "Pay now" is not visible',
      '[2.4.7 Focus Visible (Level AA)](<https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html>)',
      'violation (confidence 98%)',
      '**Element:** `#pay`',
      '**State:** default',
      '**Viewport:** desktop',
      '**Screenshot:** `artifacts/pay.png` in the report folder',
      '1. `#email` textbox "Email"',
      '2. `#pay` button "Pay now" ← moves backward against the visual order',
      '```html\n<button id="pay" style="outline:none">Pay now</button>\n```',
      'Add a visible :focus-visible style.',
      '```css', // the rule doc's code example
      'Correct pattern: fixtures/site/keyboard/focus-not-visible-ok.html',
      '```sh\nclear-a11y retest audit-1/report.json\n```',
      'clear-a11y scan https://shop.example.com/checkout --engines keyboard',
      keyMarker(ticket!.key),
    ])
      expect(md).toContain(part);
    expect(parseKeyMarker(md)).toBe(ticket!.key);
  });

  it('includes the source file and line for repo findings and a repo retest', () => {
    const input = parseTicketInput(
      JSON.stringify(report([repoFinding()], { targets: ['repo:/work/app'] })),
    );
    expect(input.scanKind).toBe('repo');
    const [ticket] = buildTickets(input, {
      config: config(),
      reportPath: 'r.json',
      attachScreenshots: false,
    });
    const text = toPlainText(ticket!.doc);
    expect(ticket!.title).toContain('on src/Hero.tsx');
    expect(text).toContain('Source: src/Hero.tsx:12:7 (component Hero)');
    expect(text).toContain('clear-a11y retest r.json --repo .');
    expect(text).toContain('clear-a11y scan .');
    expect(text).not.toContain('/work/app'); // never this machine's path
    expect(text).not.toContain('Viewport:');
  });

  it('says a screenshot is attached when the tracker uploads it', () => {
    const [ticket] = buildTickets(inputOf(), { config: config(), attachScreenshots: true });
    expect(toPlainText(ticket!.doc)).toContain('Screenshot: attached to this ticket.');
    expect(ticket!.attachments).toEqual([
      { source: 'artifacts/pay.png', findingId: ticket!.findings[0]!.id },
    ]);
  });

  it("shows a logged issue's captured evidence, without dumping embedded images as measurements", () => {
    // A tester's issue from guided review (#182): crop and page screenshot as data URIs.
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const f = finding({
      ruleId: 'human/manual',
      engine: 'human',
      wcag: ['2.4.4'],
      confidence: 1,
      target: { selector: '#site-header a', name: 'Trail Shop' },
      message: 'The site name link does not say it goes to the home page.',
      evidence: {
        screenshot: png,
        focusPath: [
          { index: 0, selector: '#site-nav a', name: 'Shoes' },
          { index: 1, selector: '#site-header a', name: 'Trail Shop' },
        ],
        axTree: '- link "Trail Shop":\n  - /url: "#home"',
        data: { tester: 'Sam', loggedAt: '2026-12-05T10:00:00.000Z', viewportScreenshot: png },
      },
    });
    const [ticket] = buildTickets(inputOf([f]), {
      config: config(),
      reportPath: 'report.json',
      attachScreenshots: false,
    });
    const md = toMarkdown(ticket!.doc, keyMarker(ticket!.key));
    for (const part of [
      '**Screenshot:** embedded in the report',
      '1. `#site-nav a` "Shoes"',
      '2. `#site-header a` "Trail Shop"',
      '**Accessibility tree:**',
      '- link "Trail Shop":',
      '"loggedAt": "2026-12-05T10:00:00.000Z"',
    ])
      expect(md).toContain(part);
    expect(md).not.toContain('viewportScreenshot');
    expect(md).not.toContain('iVBORw0KGgo');
    // Tickets name the review session, not the tester.
    expect(md).not.toContain('"tester"');
    expect(md).not.toContain('Sam');
  });

  it("says a logged issue's announcement is the virtual screen reader's reading around the element", () => {
    // What guided review stores when a tester logs an issue (#182): one stop per line.
    const reading =
      'Before: navigation, Main\nThis element: link, Trail Shop\nAfter: heading, Shoes, level 1';
    const logged = finding({
      ruleId: 'human/manual',
      engine: 'human',
      wcag: ['2.4.4'],
      confidence: 1,
      target: { selector: '#site-header a', name: 'Trail Shop' },
      message: 'The site name link does not say it goes to the home page.',
      evidence: { announcement: reading, data: { loggedAt: '2026-12-05T10:00:00.000Z' } },
    });
    const [ticket] = buildTickets(inputOf([logged]), {
      config: config(),
      reportPath: 'report.json',
      attachScreenshots: false,
    });
    const plain = toPlainText(ticket!.doc);
    expect(plain).toContain('Virtual screen reader:');
    expect(plain).toContain('Not a specific screen reader.');
    expect(plain).not.toContain('Announcement:');
    expect(toMarkdown(ticket!.doc, keyMarker(ticket!.key))).toContain(`\`\`\`\n${reading}\n\`\`\``);
    for (const body of [toAdf(ticket!.doc), toHtml(ticket!.doc)])
      expect(JSON.stringify(body)).toContain('This element: link, Trail Shop');

    // A scan finding's announcement keeps its own label.
    const scanned = finding({ evidence: { announcement: 'polite: "Saved"' } });
    const [other] = buildTickets(inputOf([scanned]), {
      config: config(),
      reportPath: 'report.json',
      attachScreenshots: false,
    });
    expect(toPlainText(other!.doc)).toContain('Announcement:');
    expect(toPlainText(other!.doc)).not.toContain('Virtual screen reader:');
  });

  it('shows what a real screen reader said when it confirmed a finding, apart from the virtual reading', () => {
    // A virtual screen reader finding confirmed by NVDA (engine-at confirmFindings, ADR 0015, #398).
    const confirmed = finding({
      ruleId: 'at/reading-order',
      engine: 'engine-at',
      evidence: {
        announcement: 'Step 3: Post it / Step 1: Pack it',
        data: {
          source: 'virtual-screen-reader',
          confirmedBy: 'nvda',
          confirmedSpeech: 'Step 3: Post it\nStep 1: Pack it',
        },
      },
    });
    const [ticket] = buildTickets(inputOf([confirmed]), {
      config: config(),
      reportPath: 'report.json',
      attachScreenshots: false,
    });
    const md = toMarkdown(ticket!.doc, keyMarker(ticket!.key));
    expect(md).toContain('**What NVDA said:**');
    expect(md).toContain('```\nStep 3: Post it\nStep 1: Pack it\n```');
    expect(md).toContain('**Announcement:**');
    // Shown once, as its own block, not again in the measurements.
    expect(md).not.toContain('"confirmedSpeech"');
    expect(md).toContain('"confirmedBy": "nvda"');

    // An unknown reader's words are not presented as a real screen reader's.
    const unknown = finding({
      evidence: { data: { confirmedBy: 'jaws', confirmedSpeech: 'Pay' } },
    });
    const [other] = buildTickets(inputOf([unknown]), {
      config: config(),
      reportPath: 'report.json',
      attachScreenshots: false,
    });
    expect(toPlainText(other!.doc)).not.toContain('What JAWS said');
  });

  it("never names the tester in any tracker's body: GitHub, Jira, Azure DevOps or CSV", () => {
    // A logged issue as guided review stores it (`createManualFinding`, #182), alone and grouped.
    const tester = 'Robin Quist-Tester';
    const logged = (selector: string) =>
      finding({
        ruleId: 'human/manual',
        engine: 'human',
        wcag: ['2.4.4'],
        confidence: 1,
        target: { selector },
        message: 'The link text "More" does not say where it goes.',
        evidence: {
          axTree: '- link "More":\n  - /url: "/more"',
          data: { tester, loggedAt: '2026-12-05T10:00:00.000Z', measuredWidth: 317 },
        },
      });
    for (const group of ['finding', 'rule-page', 'instance'] as const) {
      const tickets = buildTickets(inputOf([logged('#more'), logged('#also-more')]), {
        config: config({ group }),
        reportPath: 'report.json',
        attachScreenshots: false,
      });
      expect(tickets.length).toBeGreaterThan(0);
      for (const t of tickets) {
        const bodies = [
          toMarkdown(t.doc, keyMarker(t.key)), // GitHub Issues
          JSON.stringify(toAdf(t.doc)), // Jira Cloud
          toHtml(t.doc), // Azure DevOps
          toPlainText(t.doc), // CSV
        ];
        for (const body of bodies) {
          expect(body).toContain('measuredWidth'); // other measurements are still shown
          expect(body).not.toContain(tester);
          expect(body).not.toMatch(/tester(?:"|&quot;|\\")/); // nor the key
        }
        expect(t.title).not.toContain(tester);
      }
    }
  });

  it('filters by tier: violation and likely by default', () => {
    const findings = [
      finding(),
      finding({ tier: 'likely', target: { selector: '#a' } }),
      finding({ tier: 'needs-review', target: { selector: '#b' }, question: 'Is it visible?' }),
    ];
    expect(
      buildTickets(inputOf(findings), { config: config(), attachScreenshots: false }),
    ).toHaveLength(2);
    expect(
      buildTickets(inputOf(findings), {
        config: config(),
        tiers: ['violation'],
        attachScreenshots: false,
      }),
    ).toHaveLength(1);
  });

  it('groups one ticket per rule per page', () => {
    const findings = [
      finding(),
      finding({ target: { selector: '#back' } }),
      finding({ target: { selector: '#x' }, page: { url: `${PAGE}?step=2` } }),
    ];
    const tickets = buildTickets(inputOf(findings), {
      config: config({ group: 'rule-page' }),
      attachScreenshots: false,
    });
    expect(tickets).toHaveLength(2);
    const grouped = tickets.find((t) => t.findings.length === 2)!;
    expect(grouped.key).toBe(ticketKey(findings[0]!, 'rule-page'));
    expect(grouped.key).toMatch(/^g[0-9a-f]{14}$/);
    expect(grouped.title).toBe('Focus indicator not visible: 2 elements on /checkout');
    const text = toPlainText(grouped.doc);
    expect(text).toContain('ELEMENT 1 OF 2');
    expect(text).toContain('ELEMENT 2 OF 2');
  });

  it('groups one ticket per instance key: the same problem on every page it appears on', () => {
    const findings = [
      finding(),
      finding({ page: { url: `${PAGE}?step=2` } }),
      finding({ page: { url: 'https://shop.example.com/cart', state: 'menu-open' } }),
      // Same rule, different element: its own ticket.
      finding({
        target: { selector: '#back', role: 'button', name: 'Back' },
        evidence: { html: '<button id="back" class="link">Back</button>' },
      }),
    ];
    const tickets = buildTickets(inputOf(findings), {
      config: config({ group: 'instance' }),
      reportPath: 'audit-1/report.json',
      attachScreenshots: true,
    });
    expect(tickets).toHaveLength(2);
    const grouped = tickets.find((t) => t.findings.length === 3)!;
    expect(grouped.key).toBe(`i${instanceKey(findings[0]!)}`);
    expect(grouped.key).toMatch(/^i[0-9a-f]{14}$/);
    for (const f of findings.slice(0, 3)) expect(ticketKey(f, 'instance')).toBe(grouped.key);
    expect(parseKeyMarker(toMarkdown(grouped.doc, keyMarker(grouped.key)))).toBe(grouped.key);
    expect(grouped.title).toBe('Focus indicator not visible: "Pay now" in 3 places on 3 pages');
    const body = toPlainText(grouped.doc);
    for (const part of [
      'This problem appears 3 times on 3 pages: Focus indicator not visible.',
      'Instances: 3 instances on 3 pages, grouped by same rule and same selector',
      'FIRST INSTANCE',
      'EVERY INSTANCE (3)',
      `1. https://shop.example.com/cart, state menu-open, viewport desktop: #pay (violation, finding ${findings[2]!.id})`,
      `2. ${PAGE}, state default, viewport desktop: #pay (violation, finding ${findings[0]!.id})`,
      `3. ${PAGE}?step=2, state default, viewport desktop: #pay`,
      'clear-a11y retest audit-1/report.json',
      '(3 findings)',
    ])
      expect(body).toContain(part);
    // One screenshot: the other instances show the same problem.
    expect(grouped.attachments).toEqual([
      { source: 'artifacts/pay.png', findingId: findings[2]!.id },
    ]);

    const single = tickets.find((t) => t.findings.length === 1)!;
    expect(single.key).toBe(ticketKey(findings[3]!, 'instance'));
    expect(single.key).not.toBe(grouped.key);
    expect(single.title).toBe('Focus indicator not visible: "Back" on /checkout');
    expect(toPlainText(single.doc)).not.toContain('EVERY INSTANCE');
  });

  it('keeps an instance ticket key when the problem shows up on more pages', () => {
    const one = buildTickets(inputOf([finding()]), {
      config: config({ group: 'instance' }),
      attachScreenshots: false,
    });
    const more = buildTickets(
      inputOf([
        finding({ page: { url: 'https://shop.example.com/a' } }),
        finding(),
        finding({ tier: 'likely', page: { url: 'https://shop.example.com/b' } }),
      ]),
      { config: config({ group: 'instance' }), attachScreenshots: false },
    );
    expect(more).toHaveLength(1);
    expect(more[0]!.key).toBe(one[0]!.key);
    expect(more[0]!.tier).toBe('violation');
  });

  it('lists at most MAX_INSTANCES_PER_TICKET instances and counts the rest', () => {
    const findings = Array.from({ length: MAX_INSTANCES_PER_TICKET + 3 }, (_, i) =>
      finding({ page: { url: `${PAGE}?p=${i}` } }),
    );
    const [ticket] = buildTickets(inputOf(findings), {
      config: config({ group: 'instance' }),
      attachScreenshots: false,
    });
    expect(ticket!.findings).toHaveLength(findings.length);
    const body = toPlainText(ticket!.doc);
    expect(body).toContain(`${MAX_INSTANCES_PER_TICKET}. ${PAGE}?p=`);
    expect(body).not.toContain(`${MAX_INSTANCES_PER_TICKET + 1}. ${PAGE}?p=`);
    expect(body).toContain('…and 3 more instance(s); see the report.');
  });

  it('routes labels, assignee and project by rule, page and file', () => {
    const cfg = config({
      labels: ['a11y'],
      assignee: 'default-person',
      routes: [
        { rules: ['keyboard/'], labels: ['keyboard'], assignee: 'kb-team' },
        { urls: ['https://shop.example.com/'], labels: ['shop'], project: 'acme/shop' },
        { files: ['src/'], labels: ['frontend'] },
      ],
    });
    expect(routeFor(finding(), cfg)).toEqual({
      labels: ['clear-a11y', 'a11y', 'keyboard', 'shop'],
      assignee: 'kb-team',
      project: 'acme/shop',
    });
    expect(routeFor(repoFinding(), cfg)).toEqual({
      labels: ['clear-a11y', 'a11y', 'frontend'],
      assignee: 'default-person',
    });
  });
});

describe('escaping untrusted page text', () => {
  const hostile = finding({
    message: 'Ping @octocat and close #1 <img src=x onerror=alert(1)> [click](javascript:alert(1))',
    target: { selector: 'a[href="`x`"]', name: '@admin' },
  });
  const [ticket] = buildTickets(inputOf([hostile]), { config: config(), attachScreenshots: false });

  it('Markdown: no mentions, issue links, raw HTML or links from page text', () => {
    const md = toMarkdown(ticket!.doc);
    expect(md).not.toMatch(/(^|[^\u200b])@octocat/);
    expect(md).toContain('@\u200boctocat');
    expect(md).toContain('#\u200b1');
    expect(md).not.toContain('<img');
    expect(md).toContain('\\[click\\](javascript:'); // escaped: never a link
    expect(md).toContain('``a[href="`x`"]``');
  });

  it('HTML: every character of page text is escaped', () => {
    const html = toHtml(ticket!.doc);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
  });

  it('ADF: page text stays in text nodes', () => {
    const adf = toAdf(ticket!.doc);
    expect(adf.type).toBe('doc');
    expect(adf.version).toBe(1);
    const json = JSON.stringify(adf);
    expect(json).toContain('"type":"heading"');
    expect(json).toContain('"type":"codeBlock"');
    expect(json).not.toContain('"href":"javascript:');
  });

  it('escapes Markdown punctuation and makes safe code spans', () => {
    expect(escapeMarkdown('*a* _b_ [c](d) @e #1')).toBe(
      '\\*a\\* \\_b\\_ \\[c\\](d) @\u200be #\u200b1',
    );
    expect(escapeMarkdown('- not a list')).toBe('\\- not a list');
    expect(codeSpan('a`b')).toBe('``a`b``');
  });
});

describe('codeSpansOnly', () => {
  it('turns backtick spans into code and leaves links as text', () => {
    expect(codeSpansOnly('Use `:focus-visible`, see [x](https://evil.example)')).toEqual([
      { kind: 'text', text: 'Use ' },
      { kind: 'code', text: ':focus-visible' },
      { kind: 'text', text: ', see [x](https://evil.example)' },
    ]);
  });
});

describe('markdownToBlocks', () => {
  it('reads paragraphs, lists, fences and inline code from rule docs', () => {
    const blocks = markdownToBlocks(
      'Use a `button`.\n\n- one\n- two\n\n```html\n<button>Go</button>\n```',
    );
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'list', 'code']);
    expect(blocks[2]).toEqual({ type: 'code', lang: 'html', text: '<button>Go</button>' });
  });
});

describe('parseInline', () => {
  it('reads code, bold and links', () => {
    expect(parseInline('Use `button`, **always**, see [the rule](https://example.com/r).')).toEqual(
      [
        text('Use '),
        code('button'),
        text(', '),
        strong('always'),
        text(', see '),
        link('the rule', 'https://example.com/r'),
        text('.'),
      ],
    );
  });

  it('stays fast on input built to make the link pattern backtrack', () => {
    const inputs = ['[' + '[\\'.repeat(20_000), '[\\](' + '[!](!'.repeat(20_000)];
    const start = performance.now();
    for (const md of inputs)
      expect(
        parseInline(md)
          .map((c) => c.text)
          .join(''),
      ).toBe(md);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('trimTrailingSlashes', () => {
  it('drops every trailing slash and nothing else', () => {
    expect(trimTrailingSlashes('https://acme.atlassian.net///')).toBe('https://acme.atlassian.net');
    expect(trimTrailingSlashes('https://api.github.com')).toBe('https://api.github.com');
    expect(trimTrailingSlashes('/'.repeat(50_000))).toBe('');
  });
});
