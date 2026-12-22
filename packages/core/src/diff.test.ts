import {
  DEFAULT_STATE_ONLY_ENGINES,
  diffScans,
  engineStoppedOn,
  foldedIdsOf,
  RunDiffSchema,
  stopCoversFinding,
} from './diff.js';
import { createFinding, type Finding, type FindingInput } from './finding.js';
import { summarize, type ScanResult, type ScannedPage } from './report.js';

const URL_A = 'http://localhost:3000/';
const URL_B = 'http://localhost:3000/checkout';

const finding = (selector: string, overrides: Partial<FindingInput> = {}): Finding =>
  createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-keyboard',
    page: { url: URL_A },
    target: { selector },
    message: `No visible focus on ${selector}.`,
    ...overrides,
  });

const page = (url: string, extra: Partial<ScannedPage> = {}): ScannedPage => ({
  url,
  viewport: 'desktop',
  states: ['default'],
  ...extra,
});

const result = (
  findings: Finding[],
  pages: ScannedPage[] = [page(URL_A), page(URL_B)],
  errors: ScanResult['errors'] = [],
  startedAt = '2026-12-01T10:00:00.000Z',
): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.0.0-test' },
  startedAt,
  finishedAt: startedAt.replace('10:00:00', '10:01:00'),
  targets: [URL_A],
  pages,
  findings,
  errors,
  summary: summarize(findings),
});

describe('diffScans', () => {
  const kept = finding('#kept');
  const gone = finding('#gone', { tier: 'likely' });
  const added = finding('#added');

  it('labels findings new, fixed or recurring by stable id', () => {
    const diff = diffScans(result([kept, gone]), result([kept, added]));
    expect(diff.new.map((f) => f.target.selector)).toEqual(['#added']);
    expect(diff.fixed.map((f) => f.target.selector)).toEqual(['#gone']);
    expect(diff.recurring.map((f) => f.target.selector)).toEqual(['#kept']);
    expect(diff.unverified).toEqual([]);
    expect(diff.summary).toEqual({
      new: 1,
      fixed: 1,
      recurring: 1,
      unverified: 0,
      newByTier: { violation: 1, likely: 0, 'needs-review': 0 },
      fixedByTier: { violation: 0, likely: 1, 'needs-review': 0 },
    });
  });

  it('reports the current version of a recurring finding', () => {
    const before = finding('#kept', { message: 'old wording' });
    const after = finding('#kept', { message: 'new wording' });
    expect(before.id).toBe(after.id);
    expect(diffScans(result([before]), result([after])).recurring[0]?.message).toBe('new wording');
  });

  it('does not call a repo finding fixed when a runtime finding now holds it (foldedIds)', () => {
    // Earlier repo scan without the runtime layer: only the repo rule's finding.
    const repoPage = page('repo:src/Picker.tsx', { viewport: 'none', states: ['source'] });
    const repo = finding('<select id="country" onChange>', {
      ruleId: 'repo/context-change/on-input',
      wcag: ['3.2.2'],
      tier: 'needs-review',
      question: 'Does text before the control say so?',
      engine: 'repo-eslint',
      page: { url: 'repo:src/Picker.tsx', state: 'source', viewport: 'none' },
    });
    // Later scan with the runtime layer: the repo finding is folded into the runtime one.
    const runtime = finding('#country', {
      ruleId: 'states/context-change-on-input',
      wcag: ['3.2.2'],
      engine: 'engine-states',
      evidence: { data: { foldedIds: [repo.id], alsoReportedBy: [repo.ruleId] } },
    });
    const diff = diffScans(
      result([repo], [repoPage, page(URL_A)]),
      result([runtime], [repoPage, page(URL_A)]),
    );
    expect(diff.fixed).toEqual([]);
    expect(diff.unverified).toEqual([]);
    expect(diff.new).toEqual([]);
    expect(diff.recurring.map((f) => f.id)).toEqual([runtime.id]);
    expect(foldedIdsOf(runtime)).toEqual([repo.id]);
    expect(foldedIdsOf(repo)).toEqual([]);
  });

  it('treats everything as new when there is no baseline', () => {
    const diff = diffScans(undefined, result([kept, added]));
    expect(diff.baseline).toBeUndefined();
    expect(diff.new).toHaveLength(2);
    expect(diff.fixed).toEqual([]);
    expect(diff.summary.new).toBe(2);
  });

  it('does not call a finding fixed when its page was not scanned again', () => {
    const elsewhere = finding('#cart', { page: { url: URL_B } });
    const diff = diffScans(result([kept, elsewhere]), result([kept], [page(URL_A)]));
    expect(diff.fixed).toEqual([]);
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#cart']);
    expect(diff.summary.unverified).toBe(1);
  });

  it('does not call a finding fixed when its page failed to load', () => {
    const diff = diffScans(
      result([kept]),
      result([], [page(URL_A, { error: 'net::ERR_CONNECTION_REFUSED', states: [] })]),
    );
    expect(diff.fixed).toEqual([]);
    expect(diff.unverified).toHaveLength(1);
  });

  it('does not call a finding fixed when its state or viewport was not scanned', () => {
    const inMenu = finding('#menu a', { page: { url: URL_A, state: 'menu:open' } });
    const onMobile = finding('#nav', { page: { url: URL_A, viewport: 'mobile' } });
    const diff = diffScans(result([inMenu, onMobile]), result([], [page(URL_A)]));
    expect(diff.fixed).toEqual([]);
    expect(diff.unverified).toHaveLength(2);
  });

  it('does not call a finding fixed when its engine failed on that page this time', () => {
    const errors = [
      {
        url: URL_A,
        state: 'default',
        viewport: 'desktop',
        engine: 'engine-keyboard',
        message: 'engine-keyboard timed out',
      },
    ];
    const other = finding('#img', { engine: 'engine-static', ruleId: 'static/image-alt' });
    const diff = diffScans(result([kept, other]), result([], undefined, errors));
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#kept']);
    expect(diff.fixed.map((f) => f.target.selector)).toEqual(['#img']);
  });

  it('does not call a finding fixed when its engine ran out of time on that page this time', () => {
    const other = finding('#img', { engine: 'engine-static', ruleId: 'static/image-alt' });
    const elsewhere = finding('#cart', { page: { url: URL_B } });
    const current: ScanResult = {
      ...result([]),
      incompletePages: [
        {
          url: URL_A,
          state: 'default',
          viewport: 'desktop',
          engine: 'engine-keyboard',
          reason: 'time-budget',
        },
      ],
    };
    const diff = diffScans(result([kept, other, elsewhere]), current);
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#kept']);
    expect(diff.fixed.map((f) => f.target.selector).sort()).toEqual(['#cart', '#img']);
  });

  it('does not call an engine-states finding in a derived state fixed when its budget ran out', () => {
    // engine-states runs in default but tags findings with the states it opened; the runner copies
    // its default entry onto the page view's states.
    const inForm = finding('#signup input', {
      engine: 'engine-states',
      ruleId: 'states/error-not-associated',
      page: { url: URL_A, state: 'form-empty#signup' },
    });
    const pages = [page(URL_A, { states: ['default', 'form-empty#signup'] }), page(URL_B)];
    const cut = (state: string) => ({
      url: URL_A,
      state,
      viewport: 'desktop',
      engine: 'engine-states',
      reason: 'time-budget' as const,
    });
    const current: ScanResult = {
      ...result([], pages),
      incompletePages: [cut('default'), cut('form-empty#signup')],
    };
    const diff = diffScans(result([inForm], pages), current);
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#signup input']);
    expect(diff.fixed).toEqual([]);
  });

  it("names why the engine did not finish on the finding's page view", () => {
    const view = { url: URL_A, state: 'default', viewport: 'desktop', engine: 'engine-keyboard' };
    const failed = { errors: [{ ...view, message: 'timed out' }] };
    const cut = { errors: [], incompletePages: [{ ...view, reason: 'time-budget' as const }] };
    expect(engineStoppedOn(failed, kept)).toBe('error');
    expect(engineStoppedOn(cut, kept)).toBe('time-budget');
    expect(engineStoppedOn({ errors: [] }, kept)).toBeUndefined();
    const inMenu = finding('#menu a', { page: { url: URL_A, state: 'menu:open' } });
    expect(engineStoppedOn(cut, inMenu)).toBeUndefined();
    const static_ = finding('#img', { engine: 'engine-static', ruleId: 'static/image-alt' });
    expect(engineStoppedOn(failed, static_)).toBeUndefined();
  });

  it('lets an error win over incomplete reasons, else names the first covering entry', () => {
    const view = { url: URL_A, state: 'default', viewport: 'desktop', engine: 'engine-keyboard' };
    const capped = { ...view, reason: 'cap' as const, ruleId: 'keyboard/focus-not-visible' };
    const gap = { ...view, reason: 'incomplete' as const };
    expect(engineStoppedOn({ errors: [], incompletePages: [capped, gap] }, kept)).toBe('cap');
    expect(engineStoppedOn({ errors: [], incompletePages: [gap] }, kept)).toBe('incomplete');
    expect(
      engineStoppedOn(
        { errors: [{ ...view, message: 'x' }], incompletePages: [capped, gap] },
        kept,
      ),
    ).toBe('error');
    const otherRule = { ...capped, ruleId: 'keyboard/trap' };
    expect(engineStoppedOn({ errors: [], incompletePages: [otherRule] }, kept)).toBeUndefined();
  });

  it('does not call an AI finding fixed when the AI engine failed on its page view', () => {
    // Web AI judges run as engine `ai-judges` but tag findings `ai-<judgeId>`.
    const alt = finding('#hero img', {
      engine: 'ai-alt-text',
      ruleId: 'ai/alt-text',
      tier: 'likely',
      confidence: 0.8,
    });
    const errors = [
      { url: URL_A, state: 'default', viewport: 'desktop', engine: 'ai-judges', message: 'x' },
    ];
    const diff = diffScans(result([alt, kept]), result([], undefined, errors));
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#hero img']);
    expect(diff.fixed.map((f) => f.target.selector)).toEqual(['#kept']);
  });

  it('does not call an engine-states finding in a derived state fixed when it failed on default', () => {
    const inForm = finding('#signup input', {
      engine: 'engine-states',
      ruleId: 'states/error-not-associated',
      page: { url: URL_A, state: 'form-empty#x' },
    });
    const pages = [page(URL_A, { states: ['default', 'form-empty#x'] }), page(URL_B)];
    const errors = [
      { url: URL_A, state: 'default', viewport: 'desktop', engine: 'engine-states', message: 'x' },
    ];
    const diff = diffScans(result([inForm], pages), result([], pages, errors));
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#signup input']);
    expect(diff.fixed).toEqual([]);
  });

  it('leaves only the capped rule unverified', () => {
    const trap = finding('#widget', { ruleId: 'keyboard/trap', wcag: ['2.1.2'] });
    const current: ScanResult = {
      ...result([]),
      incompletePages: [
        {
          url: URL_A,
          state: 'default',
          viewport: 'desktop',
          engine: 'engine-keyboard',
          reason: 'cap',
          ruleId: 'keyboard/trap',
        },
      ],
    };
    const diff = diffScans(result([kept, trap]), current);
    expect(diff.unverified.map((f) => f.target.selector)).toEqual(['#widget']);
    expect(diff.fixed.map((f) => f.target.selector)).toEqual(['#kept']);
  });

  it('sorts each list by tier, then page and selector', () => {
    const diff = diffScans(
      undefined,
      result([
        finding('#b', { tier: 'likely' }),
        finding('#z'),
        finding('#a'),
        finding('#q', {
          tier: 'needs-review',
          question: 'Is the label meaningful?',
        }),
      ]),
    );
    expect(diff.new.map((f) => f.target.selector)).toEqual(['#a', '#z', '#b', '#q']);
  });

  it('records which runs were compared and validates against its schema', () => {
    const diff = diffScans(
      result([gone]),
      result([kept], undefined, [], '2026-12-02T10:00:00.000Z'),
    );
    expect(diff.baseline).toEqual({
      startedAt: '2026-12-01T10:00:00.000Z',
      finishedAt: '2026-12-01T10:01:00.000Z',
      targets: [URL_A],
    });
    expect(diff.current.startedAt).toBe('2026-12-02T10:00:00.000Z');
    expect(RunDiffSchema.parse(diff)).toEqual(diff);
  });

  it('ignores duplicate ids inside one result', () => {
    const diff = diffScans(result([kept, kept]), result([kept, kept, added, added]));
    expect(diff.recurring).toHaveLength(1);
    expect(diff.new).toHaveLength(1);
  });
});

describe('stopCoversFinding', () => {
  const view = { url: URL_A, state: 'default', viewport: 'desktop' };
  const kb = finding('#a');

  it('matches the same engine on the same page view', () => {
    expect(stopCoversFinding({ ...view, engine: 'engine-keyboard' }, kb)).toBe(true);
    expect(stopCoversFinding({ ...view, engine: 'engine-static' }, kb)).toBe(false);
    expect(stopCoversFinding({ ...view, url: URL_B, engine: 'engine-keyboard' }, kb)).toBe(false);
    expect(stopCoversFinding({ ...view, viewport: 'mobile', engine: 'engine-keyboard' }, kb)).toBe(
      false,
    );
    expect(stopCoversFinding({ ...view, state: 'menu:open', engine: 'engine-keyboard' }, kb)).toBe(
      false,
    );
  });

  it('matches engines of the same opt-in family', () => {
    const alt = finding('#img', { engine: 'ai-alt-text', ruleId: 'ai/alt-text' });
    expect(stopCoversFinding({ ...view, engine: 'ai-judges' }, alt)).toBe(true);
    const persona = finding('#checkout', {
      engine: 'persona-keyboard-only',
      ruleId: 'persona/task-blocked',
    });
    expect(stopCoversFinding({ ...view, engine: 'persona' }, persona)).toBe(true);
    // A finding's family also comes from its rule-id prefix.
    const byRule = finding('#doc', { engine: 'pdf-checks', ruleId: 'pdf/untagged' });
    expect(stopCoversFinding({ ...view, engine: 'engine-pdf' }, byRule)).toBe(true);
  });

  it('does not match a different family or a non-family engine', () => {
    const alt = finding('#img', { engine: 'ai-alt-text', ruleId: 'ai/alt-text' });
    expect(stopCoversFinding({ ...view, engine: 'persona' }, alt)).toBe(false);
    expect(stopCoversFinding({ ...view, engine: 'engine-pdf' }, alt)).toBe(false);
    expect(stopCoversFinding({ ...view, engine: 'engine-static' }, alt)).toBe(false);
    expect(stopCoversFinding({ ...view, engine: 'ai-judges' }, kb)).toBe(false);
  });

  it('matches only the entry rule id when it has one', () => {
    const entry = { ...view, engine: 'engine-keyboard' };
    expect(stopCoversFinding({ ...entry, ruleId: 'keyboard/focus-not-visible' }, kb)).toBe(true);
    expect(stopCoversFinding({ ...entry, ruleId: 'keyboard/trap' }, kb)).toBe(false);
  });

  it('lets an engine-states entry on default cover every state of the page view', () => {
    expect(DEFAULT_STATE_ONLY_ENGINES).toEqual(['engine-states']);
    const inForm = finding('#signup input', {
      engine: 'engine-states',
      ruleId: 'states/error-not-associated',
      page: { url: URL_A, state: 'form-empty#x' },
    });
    expect(stopCoversFinding({ ...view, engine: 'engine-states' }, inForm)).toBe(true);
    expect(
      stopCoversFinding({ ...view, state: 'menu:open', engine: 'engine-states' }, inForm),
    ).toBe(false);
    expect(
      stopCoversFinding({ ...view, viewport: 'mobile', engine: 'engine-states' }, inForm),
    ).toBe(false);
  });

  it('does not let another engine on default cover a derived state', () => {
    const inMenu = finding('#menu a', { page: { url: URL_A, state: 'menu:open' } });
    expect(stopCoversFinding({ ...view, engine: 'engine-keyboard' }, inMenu)).toBe(false);
  });
});
