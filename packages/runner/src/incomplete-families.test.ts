import type { Engine } from '@clear-a11y/browser';
import type { IncompletePage, OptInFamily, ScanError } from '@clear-a11y/core';
import { incompleteFamiliesField, incompleteFamiliesOf } from './incomplete-families.js';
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

const gap = (engineName: string, reason: IncompletePage['reason'] = 'cap'): IncompletePage => ({
  url: 'https://a.test/',
  state: 'default',
  viewport: 'desktop',
  engine: engineName,
  reason,
  ruleId: 'x/y',
});

describe('incompleteFamiliesOf', () => {
  it('unions engine hooks, failed engines and extra families, deduped in family order', () => {
    const engines = [
      engine('persona', ['persona']),
      engine('engine-static'),
      engine('ai-judges', []),
      engine('engine-pdf', ['pdf']),
    ];
    expect(
      incompleteFamiliesOf(engines, { errors: [error('ai-judges'), error('engine-pdf')] }),
    ).toEqual(['ai', 'pdf', 'persona']);
    expect(incompleteFamiliesOf([], { errors: [error('engine-visual')] }, ['pdf', 'pdf'])).toEqual([
      'pdf',
    ]);
  });

  it('adds the family of every opt-in engine that left a page view unfinished', () => {
    // The engine's own hook says nothing: the entry alone flags the family (decision 46).
    expect(
      incompleteFamiliesOf([engine('ai-judges', [])], {
        errors: [],
        incompletePages: [gap('ai-judges'), gap('persona', 'incomplete')],
      }),
    ).toEqual(['ai', 'persona']);
  });

  it('is empty when every family finished and no opt-in engine failed or stopped', () => {
    expect(
      incompleteFamiliesOf([engine('ai-judges', [])], {
        errors: [error('engine-keyboard')],
        incompletePages: [gap('engine-keyboard')],
      }),
    ).toEqual([]);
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

  it('collectScan and toScanResult add the family of an opt-in engine with a page gap', async () => {
    const scanner = {
      engines: [engine('ai-judges', [])],
      scanUrl: async () => ({
        findings: [],
        pages: [],
        errors: [],
        passes: [],
        incompletePages: [gap('ai-judges')],
      }),
    } as unknown as Scanner;
    const collected = await collectScan(scanner, ['https://a.test/']);
    expect(collected.incompleteFamilies).toEqual(['ai']);
    const { incompleteFamilies: _, ...withoutFamilies } = collected;
    expect(
      toScanResult(withoutFamilies, { startedAt: 'now', targets: [] }).incompleteFamilies,
    ).toEqual(['ai']);
  });

  it('toScanResult adds the families of failed opt-in engines', () => {
    const result = toScanResult(
      { findings: [], pages: [], errors: [error('ai-native-label-quality')], resolved: [] },
      { startedAt: 'now', targets: [] },
    );
    expect(result.incompleteFamilies).toEqual(['ai']);
  });
});
