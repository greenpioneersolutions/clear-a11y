import { createFinding, newFindingIds, type Finding } from '@clear-a11y/core';
import { foldedInto } from './folded.js';
import { retestSourceFinding } from './retest.js';

/** The repo rule's finding, as an earlier repo scan without the runtime layer reported it. */
const repoFinding = (line = 8, selector = '<select id="country" onChange>'): Finding =>
  createFinding({
    ruleId: 'repo/context-change/on-input',
    wcag: ['3.2.2'],
    tier: 'needs-review',
    confidence: 0.6,
    engine: 'repo-eslint',
    page: { url: 'repo:src/Picker.tsx', state: 'source', viewport: 'none' },
    target: { selector },
    source: { file: 'src/Picker.tsx', line, column: 7 },
    evidence: { data: { change: 'navigation', code: 'router.push()', handlerLine: 3 } },
    message: 'Changing this control loads another page.',
    question: 'Does text before the control say so?',
  });

/** The runtime finding a later scan (with the runtime layer) folded the repo finding into. */
const runtimeFinding = (data: Record<string, unknown>): Finding =>
  createFinding({
    ruleId: 'states/context-change-on-input',
    wcag: ['3.2.2'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-states',
    page: { url: 'http://127.0.0.1:5173/', state: 'default', viewport: 'desktop' },
    target: { selector: '#country' },
    source: { file: 'src/Picker.tsx', line: 3, component: 'Picker' },
    evidence: { data },
    message: 'Changing this control loaded another page.',
  });

const handler = (line: number) => ({
  ruleId: 'repo/context-change/on-input',
  file: 'src/Picker.tsx',
  line: 3,
  element: { file: 'src/Picker.tsx', line },
});

describe('retest of a repo finding folded into a runtime finding', () => {
  it('is still open, not resolved, after a later scan folds it (earlier report without the runtime layer)', () => {
    const previous = repoFinding();
    const folded = runtimeFinding({
      alsoReportedBy: [previous.ruleId],
      foldedIds: [previous.id],
      handler: handler(8),
    });
    const item = retestSourceFinding(previous, {
      current: [folded],
      previous: [previous],
      fileExists: true,
    });
    expect(item.status).toBe('still-open');
    expect(item.currentFindingIds).toEqual([folded.id]);
    expect(item.note).toMatch(/still reported: it is folded into states\/context-change-on-input/);
    // The runtime finding that holds it is the same issue, not a new one.
    expect(newFindingIds([previous], [folded], [item])).toEqual([]);
  });

  it('finds the fold by the handler element when the repo finding id changed with an edit', () => {
    const previous = repoFinding(8, '<select id="country" onChange>');
    const folded = runtimeFinding({ foldedIds: ['another-id'], handler: handler(11) });
    expect(foldedInto(previous, [folded])).toBe(folded);
    // Another rule, another file or too far away: not the same element.
    expect(
      foldedInto(previous, [
        runtimeFinding({ handler: { ...handler(8), ruleId: 'repo/context-change/on-focus' } }),
      ]),
    ).toBeUndefined();
    expect(
      foldedInto(previous, [
        runtimeFinding({ handler: { ...handler(8), element: { file: 'src/Other.tsx', line: 8 } } }),
      ]),
    ).toBeUndefined();
    expect(foldedInto(previous, [runtimeFinding({ handler: handler(80) })])).toBeUndefined();
  });

  it('is resolved when nothing reports it any more', () => {
    const previous = repoFinding();
    const item = retestSourceFinding(previous, {
      current: [runtimeFinding({})],
      previous: [previous],
      fileExists: true,
    });
    expect(item.status).toBe('resolved');
    expect(item.currentFindingIds).toEqual([]);
  });
});
