import {
  parseArgs,
  parseCompareArgs,
  parseMergeArgs,
  parseShard,
  runsBypassDiagnostic,
} from './args.js';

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

  it('reads --color-schemes for timing runs, which need their own --out (#504)', () => {
    expect(parseArgs(['--color-schemes=light,dark', '--out=bench-dark'])).toMatchObject({
      colorSchemes: ['light', 'dark'],
      out: 'bench-dark',
    });
    expect(() => parseArgs(['--color-schemes=light,dark'])).toThrow(/needs --out/);
    expect(() => parseArgs(['--color-schemes=dark', '--out=x'])).toThrow(/light or light,dark/);
    expect(() => parseArgs(['--color-schemes=light,dark', '--out=x', '--suite=external'])).toThrow(
      /seeded suite only/,
    );
    expect(() => parseArgs(['--color-schemes=light,dark', '--out=x', '--shard=1/2'])).toThrow(
      /not for sharded runs/,
    );
  });

  it('accepts --ai=mock only', () => {
    expect(parseArgs(['--ai=mock'])).toMatchObject({ ai: 'mock' });
    expect(() => parseArgs(['--ai=anthropic'])).toThrow(/only accepts "mock"/);
  });

  it('selects a criterion suite with its tools and the IBM engine file', () => {
    expect(parseArgs(['--suite=non-text-contrast'])).toEqual({
      suite: 'non-text-contrast',
      out: 'bench-results',
      concurrency: 4,
    });
    expect(
      parseArgs([
        '--suite=non-text-contrast',
        '--tools=axe-core,ibm-equal-access',
        '--ibm-engine=/tmp/ace.js',
        '--filter=visual/',
      ]),
    ).toMatchObject({
      suite: 'non-text-contrast',
      tools: ['axe-core', 'ibm-equal-access'],
      ibmEngine: '/tmp/ace.js',
      filter: 'visual/',
    });
  });

  it('refuses criterion-suite options elsewhere and other suites’ options on it', () => {
    expect(() => parseArgs(['--tools=axe-core'])).toThrow(/need a criterion suite/);
    expect(() => parseArgs(['--suite=external', '--ibm-engine=ace.js'])).toThrow(
      /need a criterion suite/,
    );
    expect(() => parseArgs(['--suite=non-text-contrast', '--tools=pa11y'])).toThrow(
      /--tools accepts clear-a11y, axe-core, ibm-equal-access, got "pa11y"/,
    );
    expect(() => parseArgs(['--suite=non-text-contrast', '--engines=static'])).toThrow(
      /--tools, not --engines/,
    );
    expect(() => parseArgs(['--suite=non-text-contrast', '--ai=mock'])).toThrow(
      /seeded suite only/,
    );
    expect(() => parseArgs(['--suite=non-text-contrast', '--shard=1/2'])).toThrow(
      /seeded suite only/,
    );
    expect(() => parseArgs(['--suite=non-text-contrast', '--sources=alphagov'])).toThrow(
      /needs --suite=external/,
    );
  });

  it('selects the external suite and its sources', () => {
    expect(parseArgs(['--suite=external', '--sources=alphagov,act-rules'])).toMatchObject({
      suite: 'external',
      sources: ['alphagov', 'act-rules'],
    });
    expect(() => parseArgs(['--suite=other'])).toThrow(/"seeded", "external" or a criterion suite/);
    expect(() => parseArgs(['--sources=alphagov'])).toThrow(/needs --suite=external/);
    expect(() => parseArgs(['--suite=external', '--ai=mock'])).toThrow(/seeded pages only/);
  });

  it('rejects labels that could escape the output directory', () => {
    expect(() => parseArgs(['--label=../x'])).toThrow(/simple name/);
  });

  it('reads a shard of the seeded suite', () => {
    expect(parseArgs(['--shard=2/3', '--out=bench-shard'])).toEqual({
      suite: 'seeded',
      shard: { index: 2, total: 3 },
      out: 'bench-shard',
      concurrency: 4,
    });
    expect(() => parseArgs(['--suite=external', '--shard=1/2'])).toThrow(/seeded suite only/);
    expect(() => parseArgs(['--shard=1/2', '--label=x'])).toThrow(/bench:merge/);
  });
});

describe('parseShard', () => {
  it('accepts <index>/<total> with 1 <= index <= total', () => {
    expect(parseShard('1/1')).toEqual({ index: 1, total: 1 });
    expect(parseShard('3/3')).toEqual({ index: 3, total: 3 });
  });

  it('rejects anything else', () => {
    for (const bad of ['0/3', '4/3', '1', '1/2/3', 'a/3', '1.5/3', '-1/3', '', '/3', '1/'])
      expect(() => parseShard(bad), bad).toThrow(/--shard must be/);
    expect(() => parseShard('1'.repeat(50_000) + '/2')).toThrow(/--shard must be/);
  });
});

describe('parseMergeArgs', () => {
  it('needs --from and defaults the output directory', () => {
    expect(parseMergeArgs(['--from=bench-shards'])).toEqual({
      from: 'bench-shards',
      out: 'bench-results',
    });
    expect(parseMergeArgs(['--from', 'x', '--out=y', '--label=run-1'])).toEqual({
      from: 'x',
      out: 'y',
      label: 'run-1',
    });
    expect(() => parseMergeArgs([])).toThrow(/--from/);
    expect(() => parseMergeArgs(['--from=x', '--label=../y'])).toThrow(/simple name/);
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

describe('parseCompareArgs', () => {
  it('needs --base and --head', () => {
    expect(() => parseCompareArgs([])).toThrow(/--base/);
    expect(() => parseCompareArgs(['--base=a'])).toThrow(/--head/);
  });

  it('reads the paths, labels and output file', () => {
    expect(parseCompareArgs(['--base', 'main', '--head=bench-results/external'])).toEqual({
      base: 'main',
      head: 'bench-results/external',
      baseLabel: 'base',
      headLabel: 'head',
    });
    expect(
      parseCompareArgs([
        '--base=a/latest.json',
        '--head=b',
        '--base-label=main@9281718',
        '--head-label=feat/x',
        '--out=compare.md',
      ]),
    ).toEqual({
      base: 'a/latest.json',
      head: 'b',
      baseLabel: 'main@9281718',
      headLabel: 'feat/x',
      out: 'compare.md',
    });
  });
});
