import { createFinding, type Finding, type FindingInput } from './finding.js';
import { ScanResultSchema } from './report.js';
import {
  countRetestStatuses,
  decideRetestStatus,
  findingsOnElement,
  matchSourceFindings,
  newFindingIds,
  RETEST_STATUSES,
  type RetestFacts,
  type RetestItem,
} from './retest.js';

const make = (over: Partial<FindingInput> = {}): Finding =>
  createFinding({
    ruleId: 'keyboard/click-not-focusable',
    wcag: ['2.1.1'],
    tier: 'likely',
    confidence: 0.9,
    engine: 'engine-keyboard',
    page: { url: 'http://localhost/shop.html' },
    target: { selector: '#save' },
    message: 'The div reacts to clicks but cannot be reached with the keyboard.',
    ...over,
  });

const facts = (over: Partial<RetestFacts> = {}): RetestFacts => ({
  engineRan: true,
  stateReached: true,
  locatedBy: 'selector',
  sameRule: [],
  otherRules: [],
  ...over,
});

describe('decideRetestStatus', () => {
  const prev = make();

  it('is resolved when the rule no longer fires and there are no fix checks', () => {
    const d = decideRetestStatus(prev, facts());
    expect(d.status).toBe('resolved');
    expect(d.note).toMatch(/no extra fix checks/);
    expect(d.question).toBeUndefined();
  });

  it('is resolved when every fix check passed with the recommended fix', () => {
    const d = decideRetestStatus(
      prev,
      facts({
        verification: {
          outcome: 'recommended',
          checks: [{ id: 'focusable', label: 'Reachable with Tab', passed: true }],
        },
      }),
    );
    expect(d).toMatchObject({ status: 'resolved', note: expect.stringMatching(/every fix check/) });
  });

  it('is resolved-differently when a different fix works', () => {
    const d = decideRetestStatus(
      prev,
      facts({
        locatedBy: 'role-name',
        verification: { outcome: 'alternative', checks: [], note: 'Fixed with ARIA.' },
      }),
    );
    expect(d).toEqual({ status: 'resolved-differently', note: 'Fixed with ARIA.' });
  });

  it('is still-open when the same rule fires again, whatever the fix checks say', () => {
    const d = decideRetestStatus(
      prev,
      facts({ sameRule: [prev], verification: { outcome: 'recommended', checks: [] } }),
    );
    expect(d.status).toBe('still-open');
  });

  it('is still-open when the rule is quiet but a fix check fails', () => {
    const d = decideRetestStatus(
      prev,
      facts({
        verification: {
          outcome: 'unfixed',
          checks: [
            { id: 'focusable', label: 'Reachable with Tab', passed: true },
            { id: 'enter', label: 'Enter activates it', passed: false },
          ],
        },
      }),
    );
    expect(d.status).toBe('still-open');
    expect(d.note).toContain('enter activates it failed');
  });

  it('asks a question when the fix checks cannot decide', () => {
    const d = decideRetestStatus(
      prev,
      facts({
        verification: {
          outcome: 'inconclusive',
          checks: [{ id: 'enter', label: 'Enter activates it', passed: null }],
        },
      }),
    );
    expect(d.status).toBe('not-verifiable');
    expect(d.question).toMatch(/enter activates it/);
  });

  it('is changed when a different rule now fires on the element', () => {
    const other = make({ ruleId: 'visual/target-size', wcag: ['2.5.8'] });
    const d = decideRetestStatus(prev, facts({ otherRules: [other] }));
    expect(d.status).toBe('changed');
    expect(d.note).toContain('visual/target-size');
  });

  it('is element-removed (with a question) when the element is gone', () => {
    const d = decideRetestStatus(prev, facts({ locatedBy: 'none' }));
    expect(d.status).toBe('element-removed');
    expect(d.question).toMatch(/removed .* on purpose/);
  });

  it('is not-verifiable when a non-default state could not be reopened', () => {
    const inDialog = make({ page: { url: 'http://localhost/shop.html', state: 'dialog:open' } });
    const d = decideRetestStatus(inDialog, facts({ locatedBy: 'none', stateReached: false }));
    expect(d.status).toBe('not-verifiable');
  });

  it('never calls a finding fixed when the page, engine or check is missing', () => {
    expect(decideRetestStatus(prev, facts({ pageError: 'net::ERR' })).status).toBe(
      'not-verifiable',
    );
    expect(decideRetestStatus(prev, facts({ engineRan: false })).status).toBe('not-verifiable');
    const manual = decideRetestStatus(prev, facts({ manualOnly: true }));
    expect(manual.status).toBe('not-verifiable');
    expect(manual.question).toMatch(/^Is this fixed/);
  });

  it('says why the engine did not re-check: not run, failed or out of time on this page', () => {
    const notRun = decideRetestStatus(prev, facts({ engineRan: false }));
    expect(notRun.note).toMatch(/did not run in this retest/);
    const failed = decideRetestStatus(prev, facts({ engineRan: false, engineStopped: 'error' }));
    expect(failed.status).toBe('not-verifiable');
    expect(failed.note).toMatch(/engine-keyboard failed on this page/);
    expect(failed.question).toMatch(/^Is this fixed/);
    const cut = decideRetestStatus(prev, facts({ engineRan: false, engineStopped: 'time-budget' }));
    expect(cut.status).toBe('not-verifiable');
    expect(cut.note).toMatch(/engine-keyboard did not finish on this page/);
    const capped = decideRetestStatus(prev, facts({ engineRan: false, engineStopped: 'cap' }));
    expect(capped.status).toBe('not-verifiable');
    expect(capped.note).toBe(
      'engine-keyboard stopped at its cap on this page in this retest, so keyboard/click-not-focusable was not re-checked.',
    );
    expect(capped.question).toMatch(/^Is this fixed/);
    const gap = decideRetestStatus(prev, facts({ engineRan: false, engineStopped: 'incomplete' }));
    expect(gap.status).toBe('not-verifiable');
    expect(gap.note).toMatch(/engine-keyboard did not finish on this page in this retest, so/);
    const short = decideRetestStatus(
      prev,
      facts({ engineRan: false, engineStopped: 'too-little-text' }),
    );
    expect(short.status).toBe('not-verifiable');
    expect(short.note).toBe(
      'engine-keyboard found too little text on this page to check it in this retest, so keyboard/click-not-focusable was not re-checked.',
    );
  });

  it('is resolved without relocation for repo runtime pages', () => {
    const d = decideRetestStatus(prev, facts({ locatedBy: 'none', relocationUnavailable: true }));
    expect(d.status).toBe('resolved');
    expect(d.note).toMatch(/not looked up again/);
  });
});

describe('findingsOnElement', () => {
  const prev = make();
  it('matches the old or relocated selector, same page and viewport, same or default state', () => {
    const same = make();
    const moved = make({ target: { selector: 'button.save' } });
    const otherPage = make({ page: { url: 'http://localhost/other.html' } });
    const mobile = make({ page: { url: 'http://localhost/shop.html', viewport: 'mobile' } });
    const other = make({ ruleId: 'visual/target-size', wcag: ['2.5.8'] });
    const r = findingsOnElement(
      prev,
      [same, moved, otherPage, mobile, other],
      ['#save', 'button.save'],
    );
    expect(r.sameRule).toEqual([same, moved]);
    expect(r.otherRules).toEqual([other]);
  });

  it('does not count issues the previous report already had on the element as a change', () => {
    const other = make({ ruleId: 'visual/target-size', wcag: ['2.5.8'] });
    const r = findingsOnElement(prev, [other], ['#save'], [prev, other]);
    expect(r.otherRules).toEqual([]);
  });
});

describe('matchSourceFindings', () => {
  const src = (line: number, ruleId = 'repo/jsx-a11y/alt-text') =>
    make({
      ruleId,
      engine: 'repo-static',
      page: { url: 'repo:src/Card.tsx', state: 'source', viewport: 'none' },
      target: { selector: `src/Card.tsx:${line}` },
      source: { file: 'src/Card.tsx', line },
    });

  it('pairs one to one, closest line first, within the tolerance', () => {
    const p1 = src(10);
    const p2 = src(30);
    const c1 = src(14);
    const far = src(90);
    const m = matchSourceFindings([p1, p2], [c1, far]);
    expect(m.get(p1.id)).toBe(c1);
    expect(m.has(p2.id)).toBe(false);
  });

  it('only pairs the same rule in the same file', () => {
    const m = matchSourceFindings([src(10)], [src(10, 'repo/jsx-a11y/anchor-is-valid')]);
    expect(m.size).toBe(0);
  });
});

describe('newFindingIds and counts', () => {
  it('lists findings that were not in the previous report and are not the same issue', () => {
    const prev = make();
    const relocated = make({ target: { selector: 'span.save' } });
    const brandNew = make({ target: { selector: '#other' } });
    const item: RetestItem = {
      previous: prev,
      status: 'still-open',
      locatedBy: 'text',
      currentSelector: 'span.save',
      currentFindingIds: [relocated.id],
      checks: [],
      note: '',
    };
    expect(newFindingIds([prev], [prev, relocated, brandNew], [item])).toEqual([brandNew.id]);
    const counts = countRetestStatuses([item]);
    expect(Object.keys(counts)).toEqual([...RETEST_STATUSES]);
    expect(counts['still-open']).toBe(1);
    expect(counts.resolved).toBe(0);
  });
});

describe('ScanResult with a retest block', () => {
  it('validates, and stays optional', () => {
    const base = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.1.0' },
      startedAt: 'a',
      finishedAt: 'b',
      targets: [],
      pages: [],
      findings: [],
      errors: [],
      summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
    };
    expect(ScanResultSchema.safeParse(base).success).toBe(true);
    const withRetest = {
      ...base,
      retest: {
        previous: {
          file: 'report.json',
          startedAt: 'x',
          tool: { name: 'clear-a11y', version: '0.1.0' },
          findings: 1,
        },
        counts: countRetestStatuses([]),
        items: [
          {
            previous: make(),
            status: 'resolved',
            locatedBy: 'selector',
            currentFindingIds: [],
            checks: [],
            note: 'ok',
          },
        ],
        newFindingIds: [],
      },
    };
    expect(ScanResultSchema.safeParse(withRetest).success).toBe(true);
  });
});
