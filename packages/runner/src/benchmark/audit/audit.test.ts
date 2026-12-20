import { createFinding, type Finding } from '@clear-a11y/core';
import {
  AuditParseError,
  auditFormatOf,
  auditScoreToMarkdown,
  buildAuditMapping,
  groupFindingsByAuditPage,
  matchAudit,
  pageKey,
  parseAudit,
  parseCsv,
  parseScList,
  scoreAudit,
  type AuditIssue,
} from './index.js';

const finding = (
  url: string,
  selector: string,
  wcag: string[],
  tier: Finding['tier'] = 'violation',
  engine = 'engine-static',
) =>
  createFinding({
    ruleId: `${engine.replace('engine-', '')}/rule-${wcag[0]}-${selector}`,
    wcag,
    tier,
    confidence: 0.9,
    engine,
    page: { url },
    target: { selector },
    message: `${selector} fails ${wcag[0]}`,
    ...(tier === 'needs-review' ? { question: 'q?' } : {}),
  });

/** The i-th item, or a test failure. */
const at = <T>(items: readonly T[], i: number): T => {
  const item = items[i];
  if (item === undefined) throw new Error(`no item ${i}`);
  return item;
};

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas, CRLF and a BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });

  it('rejects an unclosed quote', () => {
    expect(() => parseCsv('a\n"open')).toThrow(AuditParseError);
  });
});

describe('parseScList', () => {
  it('pulls success criteria out of free text, once each', () => {
    expect(parseScList('WCAG 1.4.3; SC 1.4.11 Non-text Contrast, 1.4.3')).toEqual([
      '1.4.3',
      '1.4.11',
    ]);
    expect(parseScList('none')).toEqual([]);
  });
});

describe('parseAudit', () => {
  it('reads CSV with flexible column names', () => {
    const csv = [
      'URL,Success criterion,Issue,Selector,Severity',
      'https://shop.example/cart,1.4.3,Grey price text,.price,high',
      'pages/home.html,"2.4.7; 2.4.11",No focus ring on menu,,',
    ].join('\n');
    expect(parseAudit(csv, 'csv')).toEqual([
      {
        id: 'row-1',
        page: 'https://shop.example/cart',
        wcag: ['1.4.3'],
        description: 'Grey price text',
        selector: '.price',
        severity: 'high',
      },
      {
        id: 'row-2',
        page: 'pages/home.html',
        wcag: ['2.4.7', '2.4.11'],
        description: 'No focus ring on menu',
      },
    ]);
  });

  it('reads JSON as an array or { issues: [...] }, with sc as a string or list', () => {
    const issues = [
      { id: 'A-1', page: 'https://a.example/', sc: ['1.1.1'], description: 'logo has no alt' },
    ];
    expect(parseAudit(JSON.stringify(issues), 'json')).toEqual([
      { id: 'A-1', page: 'https://a.example/', wcag: ['1.1.1'], description: 'logo has no alt' },
    ]);
    expect(parseAudit(JSON.stringify({ issues }), 'json')).toHaveLength(1);
  });

  it('reports every problem with its row at once', () => {
    const csv = [
      'page,sc,description,colour',
      ',1.4.3,x',
      'https://a.example,9.9.9,y',
      'notes.txt,1.1.1,z',
      'https://a.example,,w',
    ].join('\n');
    let err: AuditParseError | undefined;
    try {
      parseAudit(csv, 'csv');
    } catch (e) {
      err = e as AuditParseError;
    }
    expect(err?.problems).toEqual([
      'unknown column(s) "colour": use page, sc, description, selector, severity, id',
      'row 1: "page" is required (a URL or a saved HTML file)',
      'row 2: 9.9.9 is not a WCAG 2.2 success criterion',
      'row 3: "page" must be an http(s) URL or a saved .html file, got "notes.txt"',
      'row 4: "sc" needs a WCAG success criterion such as 1.4.3',
    ]);
  });

  it('rejects duplicate ids and empty files', () => {
    expect(() =>
      parseAudit(
        JSON.stringify([
          { id: 'x', page: 'https://a.example', sc: '1.1.1', description: 'a' },
          { id: 'x', page: 'https://a.example', sc: '1.1.1', description: 'b' },
        ]),
        'json',
      ),
    ).toThrow(/duplicate id "x"/);
    expect(() => parseAudit('page,sc,description\n', 'csv')).toThrow(/no issues/);
  });

  it('picks the format from the extension', () => {
    expect(auditFormatOf('audit.CSV')).toBe('csv');
    expect(auditFormatOf('/x/audit.json')).toBe('json');
    expect(() => auditFormatOf('audit.xlsx')).toThrow(/\.csv or \.json/);
  });
});

describe('pageKey', () => {
  it('ignores fragments, trailing slashes and host case, keeps the query', () => {
    expect(pageKey('https://Shop.Example/cart/#top')).toBe('https://shop.example/cart');
    expect(pageKey('https://shop.example/?step=2')).toBe('https://shop.example/?step=2');
    expect(pageKey('./pages\\home.html')).toBe('pages/home.html');
  });
});

const CART = 'https://shop.example/cart';
const issues: AuditIssue[] = [
  {
    id: 'with-selector',
    page: CART,
    wcag: ['1.4.3'],
    description: 'price contrast',
    selector: '.price',
    severity: 'high',
  },
  {
    id: 'selector-elsewhere',
    page: CART,
    wcag: ['1.4.3'],
    description: 'footer contrast',
    selector: 'footer p',
  },
  {
    id: 'no-selector',
    page: CART,
    wcag: ['2.4.7'],
    description: 'no focus ring',
    severity: 'medium',
  },
  { id: 'nothing-found', page: CART, wcag: ['3.3.2'], description: 'coupon has no label' },
  { id: 'saved', page: 'pages/home.html', wcag: ['1.1.1'], description: 'logo alt' },
];
const findings = [
  finding(`${CART}#main`, '.cart > .price', ['1.4.3']),
  finding(CART, '#checkout', ['2.4.7'], 'likely', 'engine-keyboard'),
  finding(CART, 'a.help', ['2.4.7'], 'needs-review', 'engine-keyboard'),
  finding(CART, 'h2', ['1.3.1']),
  finding('http://127.0.0.1:5000/pages/home.html', 'img.logo', ['1.1.1']),
];

describe('matchAudit and scoreAudit', () => {
  const byPage = groupFindingsByAuditPage(issues, findings, (p) => `http://127.0.0.1:5000/${p}`);

  it('groups findings under the audit page they were reported on', () => {
    expect(byPage.get(CART)).toHaveLength(4);
    expect(byPage.get('pages/home.html')).toHaveLength(1);
    // From an earlier report the saved page's server URL is unknown: match on the path's end.
    expect(groupFindingsByAuditPage(issues, findings).get('pages/home.html')).toHaveLength(1);
  });

  it('matches on page + SC + selector, and waits for a person when there is no selector', () => {
    const m = matchAudit(issues, byPage);
    expect(m.map((x) => [x.issue.id, x.status, x.reason, x.candidates.length])).toEqual([
      ['with-selector', 'matched', 'selector', 1],
      ['selector-elsewhere', 'missed', 'selector-mismatch', 1],
      ['no-selector', 'pending', 'unconfirmed', 2],
      ['nothing-found', 'missed', 'no-candidates', 0],
      ['saved', 'pending', 'unconfirmed', 1],
    ]);
  });

  it('writes a mapping file only for issues that need a decision, and uses confirmed picks', () => {
    const first = matchAudit(issues, byPage);
    const mapping = buildAuditMapping('audit.csv', first);
    expect(
      mapping.issues.map((i) => [i.issue, i.match, i.candidates.map((c) => c.selector)]),
    ).toEqual([
      ['no-selector', null, ['#checkout', 'a.help']],
      ['saved', null, ['img.logo']],
    ]);
    at(mapping.issues, 0).match = at(at(mapping.issues, 0).candidates, 0).id;
    at(mapping.issues, 1).match = 'none';
    const second = matchAudit(issues, byPage, mapping);
    expect(second.map((x) => [x.issue.id, x.status, x.reason])).toEqual([
      ['with-selector', 'matched', 'selector'],
      ['selector-elsewhere', 'missed', 'selector-mismatch'],
      ['no-selector', 'matched', 'confirmed'],
      ['nothing-found', 'missed', 'no-candidates'],
      ['saved', 'missed', 'confirmed-none'],
    ]);
    // Decisions survive a rebuild.
    expect(buildAuditMapping('audit.csv', second, mapping).issues.map((i) => i.match)).toEqual([
      at(mapping.issues, 0).match,
      'none',
    ]);
  });

  it('sends a confirmed pick back to undecided when that finding is gone', () => {
    const mapping = buildAuditMapping('audit.csv', matchAudit(issues, byPage));
    at(mapping.issues, 0).match = 'finding-that-no-longer-exists';
    const m = matchAudit(issues, byPage, mapping);
    expect(m[2]).toMatchObject({ status: 'pending', reason: 'stale' });
    expect(at(buildAuditMapping('audit.csv', m, mapping).issues, 0).match).toBeNull();
  });

  it('scores decided issues, gives the range pending issues allow, and lists findings outside the audit', () => {
    const s = scoreAudit('audit.csv', matchAudit(issues, byPage), byPage, new Date(0));
    expect(s).toMatchObject({
      audit: 'audit.csv',
      pages: 2,
      issues: 5,
      matched: 1,
      missed: 2,
      pending: 2,
      recall: 0.333,
      recallLow: 0.2,
      recallHigh: 0.6,
      foundBy: { static: 1 },
      notInAudit: { violation: 2, likely: 1, 'needs-review': 1 },
    });
    expect(s.bySc).toEqual({
      '1.4.3': { expected: 2, matched: 1, recall: 0.5 },
      '3.3.2': { expected: 1, matched: 0, recall: 0 },
    });
    expect(s.bySeverity).toEqual({
      '(none)': { expected: 2, matched: 0, recall: 0 },
      high: { expected: 1, matched: 1, recall: 1 },
    });
    const md = auditScoreToMarkdown(s);
    expect(md).toContain('| Recall over decided issues | 33.3% (1/3) |');
    expect(md).toContain('| Recall range once those are decided | 20.0% to 60.0% |');
    expect(md).toContain('nothing was sent anywhere');
  });

  it('counts a decided issue under every criterion it lists, matched only where cited', () => {
    const multi: AuditIssue[] = [
      {
        id: 'focus',
        page: CART,
        wcag: ['2.4.7', '2.4.11'],
        description: 'focus ring hidden under the sticky footer',
        selector: '#checkout',
      },
    ];
    const s = scoreAudit('audit.csv', matchAudit(multi, byPage), byPage, new Date(0));
    expect(s.matched).toBe(1);
    expect(s.bySc).toEqual({
      '2.4.7': { expected: 1, matched: 1, recall: 1 },
      '2.4.11': { expected: 1, matched: 0, recall: 0 },
    });
  });
});
