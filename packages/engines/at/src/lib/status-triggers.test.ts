import type { ChangedElement, ProbeReport } from './recorder.js';
import { judgeStatusMessages } from './status-messages.js';
import {
  fieldPhrase,
  fieldRevealsSection,
  safeStatusFields,
  withoutDisclosed,
  type StatusField,
} from './status-triggers.js';

const el = (over: Partial<ChangedElement> = {}): ChangedElement => ({
  selector: '#chart',
  text: 'Small frame: riders 150 to 165 cm. Large frame: riders 175 to 190 cm.',
  isPopup: false,
  hasFocusable: false,
  insideTrigger: false,
  inLiveRegion: false,
  hasFocus: false,
  ...over,
});

const report = (over: Partial<ProbeReport> = {}): ProbeReport => ({
  announcements: [],
  insertedWithContent: [],
  changedText: [],
  shown: [el()],
  hidden: [],
  reverted: false,
  focus: { before: '#size-chart', after: '#size-chart', kind: 'trigger' },
  nativeSubmit: false,
  descriptions: [],
  ...over,
});

const ctx = {
  url: 'http://127.0.0.1:4173/at/status-message-disclosure-ok.html',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 720 },
};

const tick = {
  selector: '#size-chart',
  kind: 'change' as const,
  phrase: 'Ticking "Show the size chart"',
  name: 'Show the size chart',
};

describe('fieldPhrase', () => {
  it('names the value actually typed', () => {
    expect(fieldPhrase({ selector: '#q', kind: 'type', name: 'Search walks' })).toBe(
      'Typing "abc" into "Search walks"',
    );
    expect(fieldPhrase({ selector: '#port', kind: 'type', name: 'Port', number: true })).toBe(
      'Typing "2" into "Port"',
    );
  });

  it('names the option chosen and the box ticked', () => {
    expect(
      fieldPhrase({
        selector: '#sort',
        kind: 'select',
        name: 'Sort by',
        option: { index: 1, label: 'Distance' },
      }),
    ).toBe('Choosing "Distance" in "Sort by"');
    expect(fieldPhrase({ selector: '#dogs', kind: 'check', name: 'Dog-friendly only' })).toBe(
      'Ticking "Dog-friendly only"',
    );
  });
});

describe('disclosures after a change (aria-controls, aria-expanded)', () => {
  it('reports text with a number that a checkbox reveals when it is no disclosure', () => {
    const found = judgeStatusMessages(ctx, { report: report(), messages: [] }, tick, {
      revealsSection: false,
    });
    expect(found.map((f) => f.ruleId)).toEqual(['at/status-message-not-announced']);
  });

  it('drops what the field revealed inside the element it names in aria-controls', () => {
    const obs = withoutDisclosed({ report: report(), messages: [] }, ['#chart']);
    expect(obs.report.shown).toEqual([]);
    expect(judgeStatusMessages(ctx, obs, tick, { revealsSection: false })).toEqual([]);
  });

  it('still reports a message shown elsewhere, and text that changed in the controlled element', () => {
    const r = report({
      shown: [el(), el({ selector: '#basket-note', text: '2 items in your basket' })],
      changedText: [el({ selector: '#results-count', text: '12 bikes found' })],
    });
    const obs = withoutDisclosed({ report: r, messages: [] }, ['#chart']);
    expect(obs.report.shown.map((c) => c.selector)).toEqual(['#basket-note']);
    expect(obs.report.changedText.map((c) => c.selector)).toEqual(['#results-count']);
    expect(
      judgeStatusMessages(ctx, obs, tick, { revealsSection: false }).map((f) => f.target.selector),
    ).toEqual(['#results-count', '#basket-note']);
  });

  it('leaves the observation alone when nothing was disclosed', () => {
    const obs = { report: report(), messages: [] };
    expect(withoutDisclosed(obs, [])).toBe(obs);
  });

  it('treats everything a field with aria-expanded shows as a section it opens', () => {
    expect(fieldRevealsSection({ expands: true })).toBe(true);
    expect(fieldRevealsSection({})).toBe(false);
    expect(
      judgeStatusMessages(ctx, { report: report(), messages: [] }, tick, {
        revealsSection: fieldRevealsSection({ expands: true }),
      }),
    ).toEqual([]);
  });
});

describe('safeStatusFields (#119)', () => {
  const field = (over: Partial<StatusField>): StatusField => ({
    selector: '#f',
    kind: 'select',
    name: 'Sort by',
    ...over,
  });

  it('never changes a select to an option that reads like it deletes or pays', () => {
    const kept = safeStatusFields([
      field({ selector: '#sort', option: { index: 1, label: 'Price', text: 'Price' } }),
      field({
        selector: '#saved',
        option: { index: 2, label: 'Delete all saved searches', text: 'Delete all saved searches' },
      }),
      field({
        selector: '#hidden',
        option: { index: 1, label: 'Ｗｉｐｅ', text: 'Ｗｉｐｅ history' },
      }),
    ]);
    expect(kept.map((f) => f.selector)).toEqual(['#sort']);
  });

  it('reads every string the page tested, uncut', () => {
    const kept = safeStatusFields([
      field({ selector: '#q', kind: 'type', name: 'Search', tested: ['Search', 'q', 'q'] }),
      field({
        selector: '#x',
        kind: 'check',
        name: 'Options',
        tested: [`${'x '.repeat(60)}del\u200bete my account`, '', 'x'],
      }),
    ]);
    expect(kept.map((f) => f.selector)).toEqual(['#q']);
  });
});
