import { toOverlayItem } from './live.js';
import {
  headingOutline,
  isLabelQuestion,
  labelQuestionFields,
  MAX_OUTLINE_SECTIONS,
  outlineNote,
  type LabelList,
} from './outline.js';
import { finding } from '../../test/data.js';

/** engine-at's one outline question per page (#267), with the evidence it writes. */
const outlineFinding = (data: Record<string, unknown>) =>
  finding({
    ruleId: 'at/heading-outline',
    engine: 'engine-at',
    wcag: ['1.3.1', '2.4.6'],
    tier: 'needs-review',
    selector: '#s1',
    message: "Heading navigation reveals 3 problems in this page's outline.",
    question:
      'Read the outline in the evidence, with the start of each section. Does each heading say what its section is about, with a level that matches how the sections nest?',
    evidence: { data },
  });

const OUTLINE_DATA = {
  problem: 'outline',
  problems: [
    { kind: 'generic', heading: 'Section 1', level: 2, selector: '#s1', wording: 'numbered' },
    { kind: 'generic', heading: 'Heading 2', level: 2, selector: '#s2', wording: 'placeholder' },
    { kind: 'skipped', heading: 'Opening hours', level: 4, selector: '#h', from: 2, to: 4 },
    { kind: 'duplicate', heading: 'Details', level: 3, selector: '#d2', first: '#d1' },
    { kind: 'generic', heading: 'More', level: 2, selector: '#m', wording: 'vague' },
    'not a problem',
    { kind: 'unknown', heading: 'X', level: 2 },
  ],
  outline: 'h1 Garden centre\n  h2 Section 1',
  sections: [
    { level: 1, heading: 'Garden centre' },
    { level: 2, heading: 'Section 1', lead: 'We sell plants, seeds and tools.' },
    { level: 2, heading: 'Heading 2' },
    { level: 4, heading: 'Opening hours', lead: 'Open daily from 9 to 5.' },
    { level: 3, heading: 'Details' },
    { level: 3, heading: 'Details' },
    { level: 2, heading: 'More' },
    { level: 9, heading: 'Bad level' },
    { level: 2 },
    null,
  ],
};

describe('heading outline in the overlay (2.4.6, #202 item 4)', () => {
  it("reads the outline and puts engine-at's notes on the headings they are about", () => {
    const o = headingOutline(outlineFinding(OUTLINE_DATA));
    expect(o?.more).toBe(0);
    expect(o?.sections).toEqual([
      { level: 1, heading: 'Garden centre', notes: [] },
      {
        level: 2,
        heading: 'Section 1',
        lead: 'We sell plants, seeds and tools.',
        notes: ['Gives a number, not a topic'],
      },
      { level: 2, heading: 'Heading 2', notes: ['Looks like text left from a template'] },
      {
        level: 4,
        heading: 'Opening hours',
        lead: 'Open daily from 9 to 5.',
        notes: ['Skips from h2 to h4'],
      },
      { level: 3, heading: 'Details', notes: ['Same heading more than once in this section'] },
      { level: 3, heading: 'Details', notes: ['Same heading more than once in this section'] },
      { level: 2, heading: 'More', notes: ['Names no topic'] },
    ]);
  });

  it('is only read from the outline question, and only when it has an outline', () => {
    expect(headingOutline(finding({ evidence: { data: OUTLINE_DATA } }))).toBeUndefined();
    expect(headingOutline(outlineFinding({ problem: 'outline' }))).toBeUndefined();
    expect(headingOutline(outlineFinding({ sections: 'h1 Title' }))).toBeUndefined();
    expect(headingOutline(outlineFinding({ sections: [{ level: 0, heading: 'x' }] }))).toBe(
      undefined,
    );
  });

  it('caps the sections and counts the rest', () => {
    const sections = Array.from({ length: MAX_OUTLINE_SECTIONS + 5 }, (_, i) => ({
      level: 2,
      heading: `Topic ${i}`,
    }));
    const o = headingOutline(outlineFinding({ sections }));
    expect(o?.sections).toHaveLength(MAX_OUTLINE_SECTIONS);
    expect(o?.more).toBe(5);
  });

  it('notes a skipped level without levels in the evidence', () => {
    expect(outlineNote({ kind: 'skipped' })).toBe('Skips a level');
    expect(outlineNote({ kind: 'empty' })).toBeUndefined();
  });

  it('handles long adversarial heading text quickly', () => {
    const long = `${' \n'.repeat(100_000)}Topic${'\t '.repeat(100_000)}`;
    const start = Date.now();
    const o = headingOutline(
      outlineFinding({
        sections: [{ level: 2, heading: long, lead: long }],
        problems: [{ kind: 'generic', heading: long, level: 2, wording: 'vague' }],
      }),
    );
    expect(Date.now() - start).toBeLessThan(1000);
    expect(o?.sections[0]).toEqual({
      level: 2,
      heading: 'Topic',
      lead: 'Topic',
      notes: ['Names no topic'],
    });
  });

  it('shows the outline on the outline item', () => {
    const item = { finding: outlineFinding(OUTLINE_DATA) };
    expect(toOverlayItem(item, 1, 1, 1).outline?.sections).toHaveLength(7);
    expect(toOverlayItem({ finding: finding() }, 1, 1, 1).outline).toBeUndefined();
  });
});

describe('labels in the overlay (2.4.6, #202 item 4)', () => {
  const duplicate = finding({
    ruleId: 'at/label-duplicate',
    engine: 'engine-at',
    wcag: ['2.4.6'],
    tier: 'needs-review',
    selector: '#street-1',
    evidence: { data: { label: 'Street', fields: ['#street-1', '#street-2', 7, 'x'.repeat(600)] } },
  });

  it('knows the label questions', () => {
    expect(isLabelQuestion(duplicate)).toBe(true);
    expect(isLabelQuestion({ ruleId: 'at/label-no-text' })).toBe(true);
    expect(isLabelQuestion({ ruleId: 'at/label-purpose-mismatch' })).toBe(true);
    expect(isLabelQuestion({ ruleId: 'at/heading-outline' })).toBe(false);
  });

  it('marks the target and every field of a duplicate set', () => {
    expect(labelQuestionFields(duplicate)).toEqual(['#street-1', '#street-2']);
    expect(labelQuestionFields(finding({ selector: '#dob' }))).toEqual(['#dob']);
  });

  it('shows the label list on label items only', () => {
    const labels: LabelList = {
      scope: 'form',
      fields: [
        { label: 'Street', kind: 'text', group: 'Billing', flagged: true },
        { label: 'Street', kind: 'text', flagged: true },
      ],
      more: 0,
    };
    expect(toOverlayItem({ finding: duplicate }, 1, 1, 1, undefined, { labels }).labels).toEqual(
      labels,
    );
    expect(
      toOverlayItem({ finding: finding() }, 1, 1, 1, undefined, { labels }).labels,
    ).toBeUndefined();
    expect(
      toOverlayItem({ finding: duplicate }, 1, 1, 1, undefined, {
        labels: { scope: 'page', fields: [], more: 0 },
      }).labels,
    ).toBeUndefined();
  });
});
