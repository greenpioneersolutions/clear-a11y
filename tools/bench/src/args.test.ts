import { parseArgs, runsBypassDiagnostic } from './args.js';

describe('parseArgs', () => {
  it('uses defaults', () => {
    expect(parseArgs([])).toEqual({ suite: 'seeded', out: 'bench-results', concurrency: 4 });
  });

  it('reads both --flag=value and --flag value', () => {
    expect(
      parseArgs(['--label=s01-axe', '--out', 'tmp', '--filter=keyboard/', '--concurrency=4']),
    ).toEqual({
      suite: 'seeded',
      label: 's01-axe',
      out: 'tmp',
      filter: 'keyboard/',
      concurrency: 4,
    });
  });

  it('accepts --ai=mock only', () => {
    expect(parseArgs(['--ai=mock'])).toMatchObject({ ai: 'mock' });
    expect(() => parseArgs(['--ai=anthropic'])).toThrow(/only accepts "mock"/);
  });

  it('selects the external suite and its sources', () => {
    expect(parseArgs(['--suite=external', '--sources=alphagov,act-rules'])).toMatchObject({
      suite: 'external',
      sources: ['alphagov', 'act-rules'],
    });
    expect(() => parseArgs(['--suite=other'])).toThrow(/seeded" or "external/);
    expect(() => parseArgs(['--sources=alphagov'])).toThrow(/needs --suite=external/);
    expect(() => parseArgs(['--suite=external', '--ai=mock'])).toThrow(/seeded pages only/);
  });

  it('rejects labels that could escape the output directory', () => {
    expect(() => parseArgs(['--label=../x'])).toThrow(/simple name/);
  });
});

describe('runsBypassDiagnostic', () => {
  it('runs with the ACT source, unless a filter points elsewhere', () => {
    expect(runsBypassDiagnostic({})).toBe(true);
    expect(runsBypassDiagnostic({ sources: ['act-rules', 'w3c-bad'] })).toBe(true);
    expect(runsBypassDiagnostic({ filter: 'act-rules/WAI' })).toBe(true);
    expect(runsBypassDiagnostic({ sources: ['w3c-bad'] })).toBe(false);
    expect(runsBypassDiagnostic({ filter: 'alphagov/tests' })).toBe(false);
  });
});
