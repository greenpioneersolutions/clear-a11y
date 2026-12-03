import { vi } from 'vitest';
import * as browser from '@clear-a11y/browser';
import * as runner from '@clear-a11y/runner';
import { renderExplanation } from './explain.js';
import { run } from '../program.js';

function forbidden() {
  throw new Error('explain invoked a scan or browser dependency');
}
vi.mock('@clear-a11y/browser', async (original) => ({
  ...(await original<typeof browser>()),
  launchBrowser: vi.fn(forbidden),
  startStaticServer: vi.fn(forbidden),
}));
vi.mock('@clear-a11y/runner', async (original) => ({
  ...(await original<typeof runner>()),
  scan: vi.fn(forbidden),
  scanRepo: vi.fn(forbidden),
  runFixtureBenchmark: vi.fn(forbidden),
  allRules: vi.fn(forbidden),
}));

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

  it.each(['keyboard/focus-order-backward', '2.4.3'])(
    'runs explain %s without scan, runner, or browser calls',
    async (target) => {
      const h = io();
      expect(await run(['explain', target], h.io)).toBe(0);
      expect(h.out.join('')).toContain('2.4.3 Focus Order');
      expect(h.err).toEqual([]);
      for (const spy of [
        browser.launchBrowser,
        browser.startStaticServer,
        runner.scan,
        runner.scanRepo,
        runner.runFixtureBenchmark,
        runner.allRules,
      ])
        expect(spy).not.toHaveBeenCalled();
    },
  );
});
