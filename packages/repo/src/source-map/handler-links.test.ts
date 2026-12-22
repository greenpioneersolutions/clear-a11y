import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createFinding, FindingSchema, type Finding } from '@clear-a11y/core';
import { Linter } from 'eslint';
import { jsxConfig, vueConfig } from '../static/eslint-config.js';
import { lintSource } from '../static/lint.js';
import { toFindings } from '../static/to-finding.js';
import { handlerSource, linkHandlerSources, matchHandler } from './handler-links.js';
import { mapFindingsToSource } from './map-findings.js';

/** A small fixture repo: a jump menu and a link that opens a window on focus. */
const PICKER = [
  'export function CountryPicker({ router }) {',
  '  const go = (e) => {',
  '    router.push(`/shop/${e.target.value}`);',
  '  };',
  '  return (',
  '    <form>',
  '      <label htmlFor="country">Country</label>',
  '      <select',
  '        id="country"',
  '        onChange={go}',
  '      >',
  '        <option value="uk">UK</option>',
  '      </select>',
  '      <a href="/help" id="help-link" onFocus={() => window.open("/help")}>Help</a>',
  '    </form>',
  '  );',
  '}',
  '',
].join('\n');
const FILE = 'src/CountryPicker.tsx';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const configs = [...jsxConfig(), ...vueConfig()];

/** The repo layer's context-change findings for one source file. */
function repoFindings(code: string, file: string): Finding[] {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return toFindings(r.messages.filter((m) => m.lintRuleId.startsWith('context-change/')));
}

/** A recorded runtime finding, as engine-states or engine-keyboard reports it. */
const runtime = (
  ruleId: 'states/context-change-on-input' | 'keyboard/context-change-on-focus',
  selector: string,
  extra: Partial<Pick<Finding, 'source' | 'evidence'>> = {},
): Finding =>
  createFinding({
    ruleId,
    wcag: [ruleId.startsWith('states/') ? '3.2.2' : '3.2.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: ruleId.startsWith('states/') ? 'engine-states' : 'engine-keyboard',
    page: { url: 'http://127.0.0.1:5173/', state: 'default', viewport: 'desktop' },
    target: { selector },
    evidence: extra.evidence ?? {},
    ...(extra.source ? { source: extra.source } : {}),
    message: 'Changing this control loaded another page.',
  });

describe('linkHandlerSources: a repo scan with a booted app', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-handlers-'));
    await mkdir(dirname(join(root, FILE)), { recursive: true });
    await writeFile(join(root, FILE), PICKER);
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('puts the handler line on the runtime finding and folds the repo finding in', async () => {
    const repo = repoFindings(PICKER, FILE);
    expect(repo.map((f) => [f.ruleId, f.source?.line, f.evidence.data?.['handlerLine']])).toEqual([
      ['repo/context-change/on-input', 8, 3],
      ['repo/context-change/on-focus', 14, 14],
    ]);
    const mapped = await mapFindingsToSource(
      [
        runtime('states/context-change-on-input', '#country', {
          evidence: { html: '<select id="country">' },
        }),
        runtime('keyboard/context-change-on-focus', '#help-link', {
          evidence: { html: '<a href="/help" id="help-link">Help</a>' },
        }),
      ],
      root,
      { files: [FILE] },
    );
    // The literal search finds the element: the `id="country"` line inside the opening tag.
    expect(mapped.map((f) => f.source?.line)).toEqual([9, 14]);

    const out = linkHandlerSources([...repo, ...mapped]);
    expect(out.map((f) => f.ruleId)).toEqual([
      'states/context-change-on-input',
      'keyboard/context-change-on-focus',
    ]);
    const [onInput, onFocus] = out;
    expect(onInput).toMatchObject({
      id: mapped[0]?.id,
      tier: 'violation',
      engine: 'engine-states',
      wcag: ['3.2.2'],
      source: { file: FILE, line: 3, component: 'CountryPicker' },
    });
    expect(onInput?.evidence.data).toMatchObject({
      alsoReportedBy: ['repo/context-change/on-input'],
      foldedIds: [repo[0]?.id],
      handler: {
        file: FILE,
        line: 3,
        change: 'navigation',
        code: 'router.push()',
        ruleId: 'repo/context-change/on-input',
        element: { file: FILE, line: 8 },
      },
      elementSource: { file: FILE, line: 9 },
      sourceMatch: { strategy: 'handler', match: 'element-span', confidence: 0.9 },
    });
    expect(onFocus).toMatchObject({
      tier: 'violation',
      source: { file: FILE, line: 14 },
      evidence: {
        data: {
          alsoReportedBy: ['repo/context-change/on-focus'],
          handler: { change: 'new-window', code: 'window.open()' },
          sourceMatch: { strategy: 'handler', match: 'element-line' },
        },
      },
    });
    for (const f of out) expect(FindingSchema.safeParse(f).success).toBe(true);
  });

  it('keeps both findings when the runtime element is another element', async () => {
    const repo = repoFindings(PICKER, FILE);
    // A runtime finding on an element with no handler in source (its handler came from props).
    const other = runtime('states/context-change-on-input', '#size', {
      source: { file: FILE, line: 12 },
      evidence: { html: '<select id="size">', data: { sourceMatch: { confidence: 0.9 } } },
    });
    const out = linkHandlerSources([...repo, other]);
    expect(out).toHaveLength(3);
    expect(out[2]).toBe(other);
  });
});

describe('matchHandler', () => {
  const repoAt = (
    rule: 'on-input' | 'on-focus',
    line: number,
    selector: string,
    data: Record<string, unknown> = {},
    file = FILE,
  ): Finding =>
    createFinding({
      id: `${rule}-${file}-${line}`,
      ruleId: `repo/context-change/${rule}`,
      wcag: [rule === 'on-input' ? '3.2.2' : '3.2.1'],
      tier: rule === 'on-input' ? 'needs-review' : 'likely',
      confidence: 0.6,
      engine: 'repo-eslint',
      page: { url: `repo:${file}`, state: 'source', viewport: 'none' },
      target: { selector },
      evidence: { data: { change: 'navigation', code: 'navigate()', ...data } },
      source: { file, line, column: 7 },
      message: 'Changing this control loads another page.',
      ...(rule === 'on-input' ? { question: 'Does text before the control say so?' } : {}),
    });

  it('matches by unique id when the runtime finding has no source', () => {
    const a = repoAt('on-input', 4, '<select id="country" onChange>');
    const b = repoAt('on-input', 9, '<select id="size" onChange>', {}, 'src/Size.tsx');
    const f = runtime('states/context-change-on-input', 'form > #size');
    expect(matchHandler(f, [a, b])).toMatchObject({ repo: b, strategy: 'element-id' });
  });

  it('matches a test id, and a source candidate on the element line', () => {
    const a = repoAt('on-focus', 4, '<a data-testid="help" onFocus>');
    expect(
      matchHandler(runtime('keyboard/context-change-on-focus', '[data-testid="help"]'), [a]),
    ).toMatchObject({ strategy: 'element-id' });
    const viaCandidate = runtime('keyboard/context-change-on-focus', 'a.help', {
      evidence: {
        data: { sourceCandidates: [{ file: FILE, line: 4, strategy: 'class', confidence: 0.6 }] },
      },
    });
    expect(matchHandler(viaCandidate, [a])).toMatchObject({
      strategy: 'element-line',
      confidence: 0.85,
    });
  });

  it('never guesses', () => {
    const a = repoAt('on-input', 4, '<select id="a" onChange>');
    const b = repoAt('on-input', 4, '<select id="b" onChange>');
    // Two repo elements on the runtime element's line.
    const sameLine = runtime('states/context-change-on-input', 'select', {
      source: { file: FILE, line: 4 },
    });
    expect(matchHandler(sameLine, [a, b])).toBeUndefined();
    // Just below a repo element, but nothing says it is the same element.
    const below = runtime('states/context-change-on-input', 'select:nth-of-type(2)', {
      source: { file: FILE, line: 6 },
    });
    expect(matchHandler(below, [a])).toBeUndefined();
    // An id two repo findings share, and the wrong pair of rules.
    const dupA = repoAt('on-input', 4, '<select id="x" onChange>');
    const dupB = repoAt('on-input', 9, '<select id="x" onChange>', {}, 'src/B.tsx');
    expect(matchHandler(runtime('states/context-change-on-input', '#x'), [dupA, dupB])).toBe(
      undefined,
    );
    expect(matchHandler(runtime('keyboard/context-change-on-focus', '#x'), [dupA])).toBeUndefined();
    // Story-file sources point at the story, not the element.
    const story = runtime('states/context-change-on-input', 'select', {
      source: { file: FILE, line: 4 },
      evidence: { data: { sourceMatch: { strategy: 'story-file', confidence: 0.5 } } },
    });
    expect(matchHandler(story, [a])).toBeUndefined();
    // Truncated and bound ids in the repo selector are never compared.
    const bound = repoAt('on-input', 4, '<select id={…} onChange>');
    expect(matchHandler(runtime('states/context-change-on-input', '#country'), [bound])).toBe(
      undefined,
    );
  });

  it("reads the handler's file for an Angular templateUrl", () => {
    const html = repoAt(
      'on-input',
      2,
      '<select id="store" (change)>',
      { handlerFile: 'src/app/picker.component.ts', handlerLine: 13 },
      'src/app/picker.component.html',
    );
    expect(handlerSource(html)).toEqual({ file: 'src/app/picker.component.ts', line: 13 });
    // No handler line (a handler in the template expression): the element's own line.
    const inline = repoAt('on-input', 2, '<select (change)>', {}, 'src/app/picker.component.html');
    expect(handlerSource(inline)).toEqual({
      file: 'src/app/picker.component.html',
      line: 2,
      column: 7,
    });
  });

  it('passes other findings through unchanged', () => {
    const other = createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: 'http://127.0.0.1:5173/' },
      target: { selector: '#country' },
      message: 'Image has no alt text.',
    });
    const a = repoAt('on-input', 4, '<select id="country" onChange>');
    expect(linkHandlerSources([other, a])).toEqual([other, a]);
    expect(linkHandlerSources([other])).toEqual([other]);
  });
});
