import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import type { Platform } from '@clear-a11y/device';
import { describe, expect, it } from 'vitest';
import {
  loadNativeExpected,
  nativeBenchmarkToMarkdown,
  nativeFindingMatchesIssue,
  NativeExpectedSchema,
  runNativeBenchmark,
  scoreNativeBenchmark,
  type NativeExpected,
  type NativeExpectedIssue,
} from './native.js';

const finding = (
  screen: string,
  testId: string,
  wcag: string[],
  tier: Tier = 'violation',
  ruleId = 'native/missing-label',
): Finding =>
  createFinding({
    ruleId,
    wcag,
    tier,
    confidence: 0.9,
    engine: 'engine-native',
    page: { url: `app://org.cleara11y.fixture/${screen}`, state: 'default', viewport: 'phone' },
    target: { selector: `id=${testId}` },
    message: 'msg',
    ...(tier === 'needs-review' ? { question: 'Is it ok?' } : {}),
  });

const issue = (
  target: string | undefined,
  wcag: string[],
  platforms: Platform[] = ['android', 'ios'],
): NativeExpectedIssue => ({
  id: `x#${target ?? 'screen'}`,
  wcag,
  ...(target ? { target } : {}),
  platforms,
  description: 'd',
});

const cart: NativeExpected = {
  screen: 'missing-label',
  title: 't',
  correctPattern: false,
  issues: [issue('cart_button', ['4.1.2', '1.1.1'])],
};
const okLayout: NativeExpected = {
  screen: 'ok-layout',
  title: 't',
  correctPattern: true,
  issues: [],
};
const keyboard: NativeExpected = {
  screen: 'keyboard',
  title: 't',
  correctPattern: false,
  issues: [issue('unreachable_button', ['2.1.1'], ['android'])],
};

describe('NativeExpectedSchema', () => {
  it('defaults platforms to both and accepts a screen-level issue without a target', () => {
    const parsed = NativeExpectedSchema.parse({
      screen: 'orientation-lock',
      title: 't',
      correctPattern: false,
      issues: [{ id: 'a', wcag: ['1.3.4'], description: 'd' }],
    });
    expect(parsed.issues[0]?.platforms).toEqual(['android', 'ios']);
    expect(parsed.issues[0]?.target).toBeUndefined();
  });
  it('rejects a correct-pattern screen that lists issues', () => {
    const r = NativeExpectedSchema.safeParse({
      screen: 's',
      title: 't',
      correctPattern: true,
      issues: [{ id: 'a', wcag: ['4.1.2'], description: 'd' }],
    });
    expect(r.success).toBe(false);
  });
  it('rejects an issue without a criterion or with an unknown platform', () => {
    const base = { screen: 's', title: 't', correctPattern: false };
    expect(
      NativeExpectedSchema.safeParse({ ...base, issues: [{ id: 'a', wcag: [], description: 'd' }] })
        .success,
    ).toBe(false);
    expect(
      NativeExpectedSchema.safeParse({
        ...base,
        issues: [{ id: 'a', wcag: ['1.1.1'], platforms: ['web'], description: 'd' }],
      }).success,
    ).toBe(false);
  });
});

describe('nativeFindingMatchesIssue', () => {
  const i = issue('cart_button', ['4.1.2']);
  it('matches the same screen, overlapping SC and testID', () => {
    expect(
      nativeFindingMatchesIssue(
        finding('missing-label', 'cart_button', ['4.1.2']),
        i,
        'missing-label',
      ),
    ).toBe(true);
  });
  it('matches when only one criterion overlaps', () => {
    const f = finding('missing-label', 'cart_button', ['1.1.1', '4.1.2']);
    expect(nativeFindingMatchesIssue(f, i, 'missing-label')).toBe(true);
  });
  it('rejects another screen, no SC overlap, or another testID', () => {
    expect(
      nativeFindingMatchesIssue(finding('ok-layout', 'cart_button', ['4.1.2']), i, 'missing-label'),
    ).toBe(false);
    expect(
      nativeFindingMatchesIssue(
        finding('missing-label', 'cart_button', ['2.5.8']),
        i,
        'missing-label',
      ),
    ).toBe(false);
    expect(
      nativeFindingMatchesIssue(finding('missing-label', 'other', ['4.1.2']), i, 'missing-label'),
    ).toBe(false);
  });
  it('does not treat a testID that merely contains the target as a match', () => {
    expect(
      nativeFindingMatchesIssue(
        finding('missing-label', 'cart_button_2', ['4.1.2']),
        i,
        'missing-label',
      ),
    ).toBe(false);
  });
  it('lets a screen-level issue match any element on the screen', () => {
    const screenIssue = issue(undefined, ['1.3.4']);
    expect(
      nativeFindingMatchesIssue(
        finding('orientation-lock', 'root', ['1.3.4'], 'needs-review'),
        screenIssue,
        'orientation-lock',
      ),
    ).toBe(true);
  });
  it('reads the screen from the last URL segment, ignoring a query', () => {
    const f = createFinding({
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.9,
      engine: 'engine-native',
      page: {
        url: 'app://org.cleara11y.fixture/missing-label?x=1',
        state: 'default',
        viewport: 'phone',
      },
      target: { selector: 'id=cart_button' },
      message: 'm',
    });
    expect(nativeFindingMatchesIssue(f, i, 'missing-label')).toBe(true);
  });
});

describe('scoreNativeBenchmark', () => {
  it('scores recall, precision, noise and the by-SC and by-screen tables per platform', () => {
    const r = scoreNativeBenchmark([
      {
        platform: 'android',
        expected: cart,
        findings: [
          finding('missing-label', 'cart_button', ['4.1.2']),
          finding('missing-label', 'bogus', ['4.1.2']), // violation false positive
          finding(
            'missing-label',
            'cart_button',
            ['2.4.6'],
            'needs-review',
            'native/duplicate-label',
          ),
        ],
      },
      {
        platform: 'android',
        expected: okLayout,
        findings: [finding('ok-layout', 'x', ['2.5.8'], 'likely', 'native/target-size')],
      },
    ]);
    const a = r.platforms.android;
    expect(a).toBeDefined();
    expect(a?.screens).toBe(2);
    expect(a?.expectedIssues).toBe(1);
    expect(a?.matchedIssues).toBe(1);
    expect(a?.recall).toBe(1);
    expect(a?.violation).toEqual({ total: 2, truePositive: 1, falsePositive: 1, precision: 0.5 });
    expect(a?.findings.total).toBe(4);
    expect(a?.findings.byTier).toEqual({ violation: 2, likely: 1, 'needs-review': 1 });
    expect(a?.falsePositives).toHaveLength(1);
    expect(a?.falsePositives[0]?.selector).toBe('id=bogus');
    expect(a?.correctPatternNoise).toEqual([
      { screen: 'ok-layout', ruleId: 'native/target-size', selector: 'id=x', tier: 'likely' },
    ]);
    expect(a?.bySc['4.1.2']).toEqual({ expected: 1, matched: 1, recall: 1 });
    // The issue also lists 1.1.1, but no matching finding cites it.
    expect(a?.bySc['1.1.1']).toEqual({ expected: 1, matched: 0, recall: 0 });
    expect(a?.byScreen['ok-layout']).toEqual({ expected: 0, matched: 0, recall: 1 });
    expect(r.platforms.ios).toBeUndefined();
  });

  it('lists missed issues and counts recall from any tier', () => {
    const r = scoreNativeBenchmark([
      { platform: 'ios', expected: cart, findings: [] },
      { platform: 'ios', expected: okLayout, findings: [] },
    ]);
    const p = r.platforms.ios;
    expect(p?.recall).toBe(0);
    expect(p?.violation.precision).toBeNull();
    expect(p?.missed).toEqual([
      { screen: 'missing-label', id: 'x#cart_button', wcag: ['4.1.2', '1.1.1'], description: 'd' },
    ]);
    const tiered = scoreNativeBenchmark([
      {
        platform: 'ios',
        expected: cart,
        findings: [finding('missing-label', 'cart_button', ['4.1.2'], 'likely')],
      },
    ]);
    expect(tiered.platforms.ios?.recall).toBe(1);
    expect(tiered.platforms.ios?.violation.total).toBe(0);
  });

  it('counts only the issues expected on each platform', () => {
    const kbFinding = finding(
      'keyboard',
      'unreachable_button',
      ['2.1.1'],
      'likely',
      'native/keyboard-unreachable',
    );
    const r = scoreNativeBenchmark([
      { platform: 'android', expected: keyboard, findings: [kbFinding] },
      { platform: 'ios', expected: keyboard, findings: [] },
    ]);
    expect(r.platforms.android?.expectedIssues).toBe(1);
    expect(r.platforms.android?.recall).toBe(1);
    // iOS does not support keyboard walks: nothing expected, nothing missed.
    expect(r.platforms.ios?.expectedIssues).toBe(0);
    expect(r.platforms.ios?.missed).toEqual([]);
  });

  it('treats a violation matching only an issue of another platform as a false positive', () => {
    const kbViolation = finding(
      'keyboard',
      'unreachable_button',
      ['2.1.1'],
      'violation',
      'native/keyboard-unreachable',
    );
    const r = scoreNativeBenchmark([
      { platform: 'ios', expected: keyboard, findings: [kbViolation] },
    ]);
    expect(r.platforms.ios?.violation).toEqual({
      total: 1,
      truePositive: 0,
      falsePositive: 1,
      precision: 0,
    });
  });

  it('returns no platforms for no entries', () => {
    expect(scoreNativeBenchmark([])).toEqual({ platforms: {} });
  });
});

describe('loadNativeExpected and runNativeBenchmark', () => {
  it('loads and validates expected files, sorted, and ignores non-json', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'native-expected-'));
    await writeFile(join(dir, 'b.json'), JSON.stringify(okLayout));
    await writeFile(join(dir, 'a.json'), JSON.stringify(cart));
    await writeFile(join(dir, 'notes.txt'), 'x');
    const all = await loadNativeExpected(dir);
    expect(all.map((e) => e.screen)).toEqual(['missing-label', 'ok-layout']);
  });
  it('names the file when it is invalid', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'native-expected-'));
    await writeFile(join(dir, 'bad.json'), JSON.stringify({ screen: 's' }));
    await expect(loadNativeExpected(dir)).rejects.toThrow(/expected-native\/bad\.json/);
  });
  it('returns an empty list for a missing directory', async () => {
    expect(await loadNativeExpected(join(tmpdir(), 'does-not-exist-native'))).toEqual([]);
  });
  it('is skipped, with a reason, when nothing was recorded', async () => {
    const recorded = await mkdtemp(join(tmpdir(), 'native-recorded-'));
    const expected = await mkdtemp(join(tmpdir(), 'native-expected-'));
    const r = await runNativeBenchmark({ recordedDir: recorded, expectedDir: expected });
    expect(r.skipped).toBe('no recorded captures in fixtures/native/recorded');
    expect(r.platforms).toEqual({});
  });
});

describe('nativeBenchmarkToMarkdown', () => {
  it('says "Not measured" with the reason when skipped', () => {
    const md = nativeBenchmarkToMarkdown({
      skipped: 'no recorded captures in fixtures/native/recorded',
      platforms: {},
    });
    expect(md).toContain('## Native layer (recorded app screens)');
    expect(md).toContain('Not measured: no recorded captures in fixtures/native/recorded');
    expect(md).not.toContain('| Metric |');
  });
  it('renders metric, screen and SC tables and the problem lists when measured', () => {
    const md = nativeBenchmarkToMarkdown(
      scoreNativeBenchmark([
        {
          platform: 'android',
          expected: cart,
          findings: [finding('missing-label', 'bogus', ['4.1.2'])],
        },
        {
          platform: 'android',
          expected: okLayout,
          findings: [finding('ok-layout', 'x', ['2.5.8'], 'likely', 'native/target-size')],
        },
      ]),
    );
    expect(md).toContain('## Native layer (recorded app screens)');
    expect(md).toContain('### Android');
    expect(md).not.toContain('### iOS');
    expect(md).toContain('| Recall (any tier) | 0.0% (0/1) |');
    expect(md).toContain('| Precision of `violation` | 0.0% (0/1) |');
    expect(md).toContain('| Noise in correct-pattern screens | 1 |');
    expect(md).toContain('| missing-label | 0.0% | 0/1 |');
    expect(md).toContain('| 4.1.2 |');
    expect(md).toContain('false positives (violation tier)');
    expect(md).toContain('findings on correct-pattern screens');
    expect(md).toContain('issues missed');
    expect(md).not.toContain('Not measured');
  });
});
