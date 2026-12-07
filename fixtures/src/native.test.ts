import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSuccessCriterion } from '@clear-a11y/core';

/*
 * Keeps fixtures/expected-native/ in step with the fixture app (fixtures/native/app) without
 * building it: the app is outside the workspace, so its sources are read as text.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appSrc = join(root, 'native', 'app', 'src');
const expectedNativeDir = join(root, 'expected-native');

/** WCAG criteria of each native rule (RuleMeta in packages/engines/native, ADR 0026). */
const NATIVE_RULE_CRITERIA: Readonly<Record<string, readonly string[]>> = {
  'native/missing-label': ['1.1.1', '4.1.2'],
  'native/label-in-name': ['2.5.3'],
  'native/duplicate-label': ['2.4.6'],
  'native/missing-role': ['4.1.2'],
  'native/swipe-order': ['1.3.2'],
  'native/target-size': ['2.5.8'],
  'native/contrast': ['1.4.3'],
  'native/text-scaling': ['1.4.4'],
  'native/orientation-lock': ['1.3.4'],
  'native/keyboard-unreachable': ['2.1.1'],
  'native/keyboard-trap': ['2.1.2'],
  'native/focus-order': ['2.4.3'],
  'native/focus-visible': ['2.4.7'],
};

/** Keyboard walks only run on Android. */
const ANDROID_ONLY_RULES = new Set([
  'native/keyboard-unreachable',
  'native/keyboard-trap',
  'native/focus-order',
  'native/focus-visible',
]);

const PLATFORMS = ['android', 'ios'];

interface ExpectedNativeIssue {
  id: string;
  rule: string;
  wcag: string[];
  target?: string;
  platforms?: string[];
  description: string;
}

interface ExpectedNativeScreen {
  screen: string;
  title: string;
  correctPattern: boolean;
  issues: ExpectedNativeIssue[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string');

/** Checks the shape the bench and the live test read; throws a readable error when it is wrong. */
function parseExpected(file: string, raw: unknown): ExpectedNativeScreen {
  if (!isRecord(raw)) throw new Error(`${file}: not a JSON object`);
  const { screen, title, correctPattern, issues } = raw;
  if (typeof screen !== 'string' || typeof title !== 'string') {
    throw new Error(`${file}: screen and title must be strings`);
  }
  if (typeof correctPattern !== 'boolean') throw new Error(`${file}: correctPattern is required`);
  if (!Array.isArray(issues)) throw new Error(`${file}: issues must be an array`);
  const parsed = issues.map((issue, i): ExpectedNativeIssue => {
    const where = `${file} issue ${i}`;
    if (!isRecord(issue)) throw new Error(`${where}: not an object`);
    const { id, rule, wcag, target, platforms, description } = issue;
    if (typeof id !== 'string' || typeof rule !== 'string' || typeof description !== 'string') {
      throw new Error(`${where}: id, rule and description must be strings`);
    }
    if (!isStringArray(wcag)) throw new Error(`${where}: wcag must be a list of criteria`);
    if (target !== undefined && typeof target !== 'string') {
      throw new Error(`${where}: target must be a testID string`);
    }
    if (platforms !== undefined && !isStringArray(platforms)) {
      throw new Error(`${where}: platforms must be a list`);
    }
    return {
      id,
      rule,
      wcag,
      description,
      ...(target !== undefined ? { target } : {}),
      ...(platforms !== undefined ? { platforms } : {}),
    };
  });
  return { screen, title, correctPattern, issues: parsed };
}

/** Screen names from routes.ts (`SCREEN_NAMES = [...] as const`). */
function screenNames(routesSource: string): string[] {
  const list = /SCREEN_NAMES = \[([\s\S]*?)\] as const/.exec(routesSource)?.[1] ?? '';
  return [...list.matchAll(/'([a-z-]+)'/g)].map((m) => m[1] ?? '');
}

/** Screen name to its component file, from registry.ts (imports and the SCREENS map). */
function screenFiles(registrySource: string): Map<string, string> {
  const fileOf = new Map<string, string>();
  for (const m of registrySource.matchAll(/import \{ (\w+) \} from '\.\/screens\/(\w+)';/g)) {
    fileOf.set(m[1] ?? '', join(appSrc, 'screens', `${m[2] ?? ''}.tsx`));
  }
  const files = new Map<string, string>();
  for (const m of registrySource.matchAll(/^\s*'?([a-z-]+)'?: (\w+Screen),$/gm)) {
    const file = fileOf.get(m[2] ?? '');
    if (file) files.set(m[1] ?? '', file);
  }
  return files;
}

/** True when the source names `id` as a string literal (a testID prop or a value it is built from). */
const mentions = (source: string, id: string): boolean =>
  [`"${id}"`, `'${id}'`, `\`${id}\``].some((literal) => source.includes(literal));

const screens = screenNames(readFileSync(join(appSrc, 'routes.ts'), 'utf-8'));
const files = screenFiles(readFileSync(join(appSrc, 'registry.ts'), 'utf-8'));
const expectedFiles = readdirSync(expectedNativeDir)
  .filter((f) => f.endsWith('.json'))
  .sort();
const expected = expectedFiles.map((f) => ({
  file: f,
  data: parseExpected(f, JSON.parse(readFileSync(join(expectedNativeDir, f), 'utf-8'))),
}));

const cases = expected.map((e): [string, ExpectedNativeScreen] => [e.file, e.data]);

describe('native fixture app and expected findings', () => {
  it('reads the screen list and a component file for every screen', () => {
    expect(screens).toContain('home');
    expect(screens.length).toBeGreaterThan(1);
    for (const screen of screens) {
      const file = files.get(screen);
      expect(file, `registry.ts has no component for ${screen}`).toBeDefined();
      expect(existsSync(file ?? ''), file).toBe(true);
    }
  });

  it('has one expected-findings file per screen except home, named after the screen', () => {
    expect(expectedFiles).toEqual(
      screens
        .filter((s) => s !== 'home')
        .map((s) => `${s}.json`)
        .sort(),
    );
    for (const { file, data } of expected) expect(file).toBe(`${data.screen}.json`);
  });

  it.each(cases)('%s lists issues only on barrier screens', (_file, data) => {
    if (data.correctPattern) expect(data.issues).toEqual([]);
    else expect(data.issues.length).toBeGreaterThan(0);
    expect(data.title.trim()).not.toBe('');
  });

  it.each(cases)(
    '%s issues match a native rule, its criteria and an element on the screen',
    (file, data) => {
      const screenFile = files.get(data.screen);
      expect(screenFile, `${file}: no component for screen ${data.screen}`).toBeDefined();
      const source = readFileSync(screenFile ?? '', 'utf-8');
      const ids = new Set<string>();
      for (const issue of data.issues) {
        const where = `${file} ${issue.id}`;
        expect(ids.has(issue.id), `${where}: duplicate id`).toBe(false);
        ids.add(issue.id);
        expect(issue.id, where).toBe(`${issue.rule}#${issue.target ?? 'screen'}`);

        const criteria = NATIVE_RULE_CRITERIA[issue.rule];
        expect(criteria, `${where}: unknown rule ${issue.rule}`).toBeDefined();
        expect(issue.wcag.length, where).toBeGreaterThan(0);
        for (const sc of issue.wcag) {
          expect(getSuccessCriterion(sc), `${where}: unknown SC ${sc}`).toBeDefined();
          expect(criteria ?? [], `${where}: ${sc} is not a criterion of ${issue.rule}`).toContain(
            sc,
          );
        }

        const platforms = issue.platforms ?? PLATFORMS;
        expect(platforms.length, `${where}: platforms may not be empty`).toBeGreaterThan(0);
        expect(new Set(platforms).size, `${where}: duplicate platform`).toBe(platforms.length);
        for (const p of platforms) expect(PLATFORMS, where).toContain(p);
        if (ANDROID_ONLY_RULES.has(issue.rule)) expect(platforms, where).toEqual(['android']);

        if (issue.target !== undefined) {
          expect(mentions(source, issue.target), `${where}: no testID ${issue.target}`).toBe(true);
        }
        expect(issue.description.trim(), where).not.toBe('');
      }
    },
  );
});

describe('native fixture test helpers', () => {
  it('parseExpected rejects files the bench and live test cannot read', () => {
    expect(() => parseExpected('a.json', [])).toThrow('a.json: not a JSON object');
    expect(() => parseExpected('a.json', { screen: 's', title: 't', issues: [] })).toThrow(
      'correctPattern is required',
    );
    expect(() =>
      parseExpected('a.json', { screen: 's', title: 't', correctPattern: false, issues: {} }),
    ).toThrow('issues must be an array');
    const issue = { id: 'i', rule: 'r', wcag: ['1.1.1'], description: 'd' };
    expect(() =>
      parseExpected('a.json', {
        screen: 's',
        title: 't',
        correctPattern: false,
        issues: [{ ...issue, wcag: '1.1.1' }],
      }),
    ).toThrow('a.json issue 0: wcag must be a list of criteria');
    expect(() =>
      parseExpected('a.json', {
        screen: 's',
        title: 't',
        correctPattern: false,
        issues: [{ ...issue, target: 3 }],
      }),
    ).toThrow('target must be a testID string');
    expect(
      parseExpected('a.json', {
        screen: 's',
        title: 't',
        correctPattern: false,
        issues: [{ ...issue, platforms: ['android'] }],
      }),
    ).toEqual({
      screen: 's',
      title: 't',
      correctPattern: false,
      issues: [{ ...issue, platforms: ['android'] }],
    });
  });

  it('screenNames and screenFiles read the routes and registry formats', () => {
    expect(
      screenNames("export const SCREEN_NAMES = [\n  'home',\n  'ok-layout',\n] as const;"),
    ).toEqual(['home', 'ok-layout']);
    expect(screenNames('no list here')).toEqual([]);
    const registry = [
      "import { HomeScreen } from './screens/HomeScreen';",
      "import { OkLayoutScreen } from './screens/OkLayoutScreen';",
      'export const SCREENS = {',
      '  home: HomeScreen,',
      "  'ok-layout': OkLayoutScreen,",
      "  'missing': MissingScreen,",
      '};',
    ].join('\n');
    expect([...screenFiles(registry)]).toEqual([
      ['home', join(appSrc, 'screens', 'HomeScreen.tsx')],
      ['ok-layout', join(appSrc, 'screens', 'OkLayoutScreen.tsx')],
    ]);
  });

  it('mentions finds a testID in any string literal and nothing else', () => {
    expect(mentions('<Text testID="step_1" />', 'step_1')).toBe(true);
    expect(mentions("{ id: 'more_1' }", 'more_1')).toBe(true);
    expect(mentions('testID={`home_link`}', 'home_link')).toBe(true);
    expect(mentions('<Text testID="step_10" />', 'step_1')).toBe(false);
    expect(mentions('// step_1 is above', 'step_1')).toBe(false);
  });
});
