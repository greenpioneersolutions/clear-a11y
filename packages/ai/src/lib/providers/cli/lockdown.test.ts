import { describe, expect, it } from 'vitest';
import { parseProbeAnswer } from './lockdown.js';

describe('parseProbeAnswer', () => {
  it('reads a bare answer, a fenced one and one inside prose', () => {
    expect(parseProbeAnswer('{"toolAvailable": false, "canary": ""}')).toEqual({
      toolAvailable: false,
    });
    expect(parseProbeAnswer('```json\n{"toolAvailable": true}\n```')).toEqual({
      toolAvailable: true,
    });
    expect(parseProbeAnswer('Sure. {"note": 1} then {"toolAvailable": false} done')).toEqual({
      toolAvailable: false,
    });
  });

  it('returns undefined when no answer is present', () => {
    expect(parseProbeAnswer('no json here')).toBeUndefined();
    expect(parseProbeAnswer('{"toolAvailable": "yes"}')).toBeUndefined();
    expect(parseProbeAnswer('{"other": true}')).toBeUndefined();
  });

  it('stays fast on hostile output (no backtracking)', () => {
    const hostile = '{' + '"toolAvailable"'.repeat(60_000);
    const start = performance.now();
    expect(parseProbeAnswer(hostile)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(500);
  });
});
