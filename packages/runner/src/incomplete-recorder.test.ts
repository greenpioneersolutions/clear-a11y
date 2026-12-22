import type { IncompletePage, IncompletePageReason } from '@clear-a11y/core';
import { createIncompleteRecorder } from './incomplete-recorder.js';

const view = { url: 'app://org.example/cart', state: 'default', viewport: 'Pixel 8' };

function recorder(engine = 'ai-native-label-quality') {
  const entries: IncompletePage[] = [];
  const debug: string[] = [];
  const rec = createIncompleteRecorder({
    engine,
    log: { debug: (message) => debug.push(message) },
    push: (entry) => {
      entries.push(entry);
    },
  });
  return { rec, entries, debug };
}

describe('createIncompleteRecorder (ADR 0026)', () => {
  it('tags a report with the engine and the view', () => {
    const { rec, entries } = recorder();
    rec.report(view, 'cap', { ruleId: 'ai/native-label-quality' });
    expect(entries).toEqual([
      {
        ...view,
        engine: 'ai-native-label-quality',
        reason: 'cap',
        ruleId: 'ai/native-label-quality',
      },
    ]);
  });

  it('keeps one entry per key and raises its reason in place: incomplete > time-budget > cap', () => {
    const { rec, entries } = recorder();
    rec.report(view, 'cap', { ruleId: 'ai/x' });
    const [stored] = entries;
    rec.report(view, 'time-budget', { ruleId: 'ai/x' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toBe(stored);
    expect(stored?.reason).toBe('time-budget');
    rec.report(view, 'incomplete', { ruleId: 'ai/x' });
    // A less informative repeat is ignored.
    rec.report(view, 'cap', { ruleId: 'ai/x' });
    rec.report(view, 'time-budget', { ruleId: 'ai/x' });
    expect(entries).toEqual([
      { ...view, engine: 'ai-native-label-quality', reason: 'incomplete', ruleId: 'ai/x' },
    ]);
  });

  it('lets any gap replace too-little-text, and never the other way round (Amendment 1)', () => {
    const { rec, entries } = recorder('engine-at');
    const ruleId = 'at/page-language-mismatch';
    rec.report(view, 'too-little-text', { ruleId });
    expect(entries[0]?.reason).toBe('too-little-text');
    rec.report(view, 'incomplete', { ruleId });
    rec.report(view, 'too-little-text', { ruleId });
    expect(entries).toEqual([{ ...view, engine: 'engine-at', reason: 'incomplete', ruleId }]);
    const other = recorder('engine-at');
    other.rec.report(view, 'cap', { ruleId });
    other.rec.report(view, 'too-little-text', { ruleId });
    expect(other.entries[0]?.reason).toBe('cap');
  });

  it('keys by view and rule id', () => {
    const { rec, entries } = recorder();
    rec.report(view, 'cap', { ruleId: 'ai/x' });
    rec.report(view, 'cap', { ruleId: 'ai/y' });
    rec.report(view, 'cap');
    rec.report({ ...view, state: 'tap:id=menu' }, 'cap', { ruleId: 'ai/x' });
    rec.report({ ...view, viewport: 'iPhone 16' }, 'cap', { ruleId: 'ai/x' });
    expect(entries.map((e) => [e.state, e.viewport, e.ruleId ?? ''])).toEqual([
      ['default', 'Pixel 8', 'ai/x'],
      ['default', 'Pixel 8', 'ai/y'],
      ['default', 'Pixel 8', ''],
      ['tap:id=menu', 'Pixel 8', 'ai/x'],
      ['default', 'iPhone 16', 'ai/x'],
    ]);
  });

  it('records an empty rule id as an engine-wide entry, the same key as none', () => {
    const { rec, entries } = recorder();
    rec.report(view, 'cap', { ruleId: '' });
    rec.report(view, 'incomplete');
    rec.report(view, 'time-budget', {});
    expect(entries).toEqual([{ ...view, engine: 'ai-native-label-quality', reason: 'incomplete' }]);
    expect(entries[0]).not.toHaveProperty('ruleId');
  });

  it('logs and ignores an invalid report', () => {
    const { rec, entries, debug } = recorder('engine-native');
    rec.report(view, 'later' as IncompletePageReason);
    expect(entries).toEqual([]);
    expect(debug).toEqual(['engine-native: invalid incomplete report ignored']);
  });

  it('ignores reports after close, also ones that would raise a stored reason', () => {
    const { rec, entries } = recorder();
    rec.report(view, 'cap', { ruleId: 'ai/x' });
    rec.close();
    rec.report(view, 'incomplete', { ruleId: 'ai/x' });
    rec.report(view, 'incomplete');
    expect(entries).toEqual([
      { ...view, engine: 'ai-native-label-quality', reason: 'cap', ruleId: 'ai/x' },
    ]);
  });
});
