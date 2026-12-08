import type { Engine } from '@clear-a11y/browser';
import type { OptInFamily, ScanError } from '@clear-a11y/core';
import {
  familyOfEngine,
  incompleteFamiliesField,
  incompleteFamiliesOf,
} from './incomplete-families.js';
import { collectScan, toScanResult, type Scanner } from './scan.js';

const engine = (name: string, families?: readonly OptInFamily[]): Engine => ({
  name,
  run: async () => [],
  ...(families ? { incompleteFamilies: () => families } : {}),
});

const error = (engineName: string): ScanError => ({
  url: 'https://a.test/',
  state: 'default',
  viewport: 'desktop',
  engine: engineName,
  message: 'failed',
});

describe('familyOfEngine', () => {
  it('maps opt-in engine names to their family', () => {
    expect(familyOfEngine('engine-pdf')).toBe('pdf');
    expect(familyOfEngine('ai-judges')).toBe('ai');
    expect(familyOfEngine('ai-native-label-quality')).toBe('ai');
    expect(familyOfEngine('persona')).toBe('persona');
    expect(familyOfEngine('persona-keyboard-only')).toBe('persona');
  });

  it('maps every other engine to nothing', () => {
    for (const name of ['engine-static', 'engine-visual', 'engine-native', 'repo-runtime', 'e'])
      expect(familyOfEngine(name)).toBeUndefined();
  });
});

describe('incompleteFamiliesOf', () => {
  it('unions engine hooks, failed engines and extra families, deduped in family order', () => {
    const engines = [
      engine('persona', ['persona']),
      engine('engine-static'),
      engine('ai-judges', []),
      engine('engine-pdf', ['pdf']),
    ];
    expect(incompleteFamiliesOf(engines, [error('ai-judges'), error('engine-pdf')])).toEqual([
      'ai',
      'pdf',
      'persona',
    ]);
    expect(incompleteFamiliesOf([], [error('engine-visual')], ['pdf', 'pdf'])).toEqual(['pdf']);
  });

  it('is empty when every family finished and no opt-in engine failed', () => {
    expect(incompleteFamiliesOf([engine('ai-judges', [])], [error('engine-keyboard')])).toEqual([]);
  });

  it('gives a field only when there is something to report', () => {
    expect(incompleteFamiliesField([])).toEqual({});
    expect(incompleteFamiliesField(undefined)).toEqual({});
    expect(incompleteFamiliesField(['persona', 'ai'])).toEqual({
      incompleteFamilies: ['ai', 'persona'],
    });
  });
});

describe('collectScan and toScanResult', () => {
  const scannerWith = (engines: Engine[], errors: ScanError[] = []): Scanner =>
    ({
      engines,
      scanUrl: async () => ({ findings: [], pages: [], errors, passes: [] }),
    }) as unknown as Scanner;

  it('read the engines once at the end and put the families on the result', async () => {
    const hook = vi.fn((): readonly OptInFamily[] => ['pdf']);
    const engines: Engine[] = [
      { name: 'engine-pdf', run: async () => [], incompleteFamilies: hook },
    ];
    const collected = await collectScan(scannerWith(engines, [error('persona')]), [
      'https://a.test/',
      'https://a.test/b',
    ]);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(collected.incompleteFamilies).toEqual(['pdf', 'persona']);
    const result = toScanResult(collected, { startedAt: 'now', targets: [] });
    expect(result.incompleteFamilies).toEqual(['pdf', 'persona']);
  });

  it('leave the field out when every family finished', async () => {
    const collected = await collectScan(scannerWith([engine('ai-judges', [])]), [
      'https://a.test/',
    ]);
    expect(collected).not.toHaveProperty('incompleteFamilies');
    expect(toScanResult(collected, { startedAt: 'now', targets: [] })).not.toHaveProperty(
      'incompleteFamilies',
    );
  });

  it('toScanResult adds the families of failed opt-in engines', () => {
    const result = toScanResult(
      { findings: [], pages: [], errors: [error('ai-native-label-quality')], resolved: [] },
      { startedAt: 'now', targets: [] },
    );
    expect(result.incompleteFamilies).toEqual(['ai']);
  });
});
