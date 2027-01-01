import { check } from './monitor.js';
import { escapeCloses } from './escape-closes.js';
import { focusIn, opened, press, trace } from '../../../test/monitor-traces.js';

describe('escapeCloses (keyboard/escape-does-not-close)', () => {
  it('checks the rule it is named for', () => {
    expect(escapeCloses.rule).toBe('keyboard/escape-does-not-close');
  });

  it('reports an overlay still open after Escape', () => {
    expect(
      check(escapeCloses, trace([opened(), focusIn, press('Escape', undefined, true)])),
    ).toEqual({ step: 2 });
  });

  it('reports it even when a close control closed it afterwards', () => {
    const t = trace([
      opened(),
      focusIn,
      press('Escape', undefined, true),
      { action: 'focus', target: '#close' },
      press('Enter', undefined, false),
    ]);
    expect(check(escapeCloses, t)).toEqual({ step: 2 });
  });

  it('does not flag the correct pattern: Escape closed it', () => {
    expect(check(escapeCloses, trace([opened(), focusIn, press('Escape', 'none', false)]))).toBe(
      null,
    );
  });

  it('does not judge an Escape press whose result was not read, or a trace without Escape', () => {
    expect(check(escapeCloses, trace([opened(), { action: 'Escape' }]))).toBe(null);
    expect(check(escapeCloses, trace([opened(), focusIn, press('Tab', 'inside')]))).toBe(null);
  });
});
