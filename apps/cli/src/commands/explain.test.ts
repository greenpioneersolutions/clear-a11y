import { readFileSync } from 'node:fs';
import { renderExplanation } from './explain.js';
import { run } from '../program.js';

const io = () => {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (value: string) => out.push(value),
      err: (value: string) => err.push(value),
      setExitCode: () => undefined,
    },
  };
};

describe('explain command', () => {
  it('renders exact rule knowledge with tier, every SC link, detailed fix, fixtures, coverage, and notice', () => {
    const text = renderExplanation('keyboard/focus-order-backward');
    expect(text).toContain('Focus order jumps backward');
    expect(text).toContain('Tier: likely');
    expect(text).toContain('Engine: engine-keyboard');
    expect(text).toContain('2.4.3 Focus Order');
    expect(text).toContain('https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html');
    expect(text).toContain('fixtures/site/keyboard/focus-order-backward.html');
    expect(text).toContain('Automated findings and seeded-fixture coverage do not prove');
  });

  it('renders exact WCAG knowledge and bounded errors with exit 2', async () => {
    expect(renderExplanation('2.4.3')).toContain('2.4.3 Focus Order');
    expect(renderExplanation('4.1.1')).toContain('Status: removed');
    const h = io();
    expect(await run(['explain', '9.9.9'], h.io)).toBe(2);
    expect(h.err.join('')).toMatch(/Unknown WCAG/);
    const long = io();
    expect(await run(['explain', 'x'.repeat(129)], long.io)).toBe(2);
    expect(long.err.join('').length).toBeLessThan(300);
  });

  it('has no runner, browser, scan, or reporter dependency', () => {
    const source = readFileSync(new URL('./explain.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/@clear-a11y\/(runner|browser|reporter)|\bscan\s*\(/);
  });
});
