import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FindingSchema } from '@clear-a11y/core';
import { Linter } from 'eslint';
import { jsxConfig, vueConfig } from '../eslint-config.js';
import { lintSource } from '../lint.js';
import { enabledRules, LINT_PLUGINS, RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import { contextChangeParts, contextChangePlugin } from './plugin.js';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const configs = [...jsxConfig(), ...vueConfig()];
const lint = (code: string, file = 'src/Menu.tsx') => {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return r.messages.filter((m) => m.lintRuleId.startsWith('context-change/'));
};
/** [rule, change, code] for one JSX snippet in a component, with helper code before it. */
const hits = (jsx: string, before = '') =>
  lint(
    `export function Menu({ router, navigate, props }) {\n${before}\n  return (\n    ${jsx}\n  );\n}\n`,
  ).map((m) => {
    const { kind, code } = contextChangeParts(m.message);
    return [m.lintRuleId.slice('context-change/'.length), kind, code];
  });

describe('context-change plugin', () => {
  it('registers two rules, for 3.2.2 and 3.2.1', () => {
    expect(LINT_PLUGINS).toContain('context-change');
    expect(Object.keys(contextChangePlugin.rules ?? {}).sort()).toEqual(['on-focus', 'on-input']);
    expect(enabledRules('context-change').map((id) => RULE_MAP[id]?.wcag)).toEqual([
      ['3.2.2'],
      ['3.2.1'],
    ]);
    expect(RULE_MAP['context-change/on-input']?.tier).toBe('needs-review');
    expect(RULE_MAP['context-change/on-focus']?.tier).toBe('likely');
  });

  it.each([
    [
      '<select onChange={(e) => router.push(`/shop/${e.target.value}`)}><option>UK</option></select>',
      'navigation',
      'router.push()',
    ],
    [
      '<input type="checkbox" onChange={(e) => e.target.form.submit()} />',
      'submit',
      'e.target.form.submit()',
    ],
    [
      '<input type="radio" name="v" onChange={() => window.open("/compare")} />',
      'new-window',
      'window.open()',
    ],
    ['<select onInput={pick}><option>A</option></select>', 'navigation', 'navigate()'],
  ])('asks about a control that changes the context on input: %s', (jsx, kind, code) => {
    const before = '  const pick = (e) => navigate(e.target.value);';
    expect(hits(jsx, before)).toEqual([['on-input', kind, code]]);
  });

  it('reports a focus handler that loads a page or opens a window, on any element', () => {
    expect(hits('<a href="/help" onFocus={() => window.open("/help")}>Help</a>')).toEqual([
      ['on-focus', 'new-window', 'window.open()'],
    ]);
    expect(
      hits(
        '<select onFocus={() => { window.location.href = "/countries"; }}><option>A</option></select>',
      ),
    ).toEqual([['on-focus', 'navigation', 'window.location.href =']]);
  });

  it.each([
    // Only updates state, or a handler from outside that we can't read.
    '<select onChange={(e) => setCountry(e.target.value)}><option>UK</option></select>',
    '<select onChange={props.onChange}><option>UK</option></select>',
    // A filter that keeps the URL in step: content changes, not the context.
    '<select onChange={(e) => router.replace({ query: { sort: e.target.value } })}><option>A</option></select>',
    // A text field and a button: not value-changing controls under 3.2.2.
    '<input type="text" onChange={(e) => router.push(e.target.value)} />',
    '<button onClick={() => router.push("/x")}>Go</button>',
    // A focus trap's sentinel moves focus, which is not a change of context.
    '<div tabIndex={0} onFocus={() => first.current.focus()} />',
    // A computed type: we can't tell what the input is.
    '<input type={kind} onChange={() => router.push("/x")} />',
  ])('does not report %s', (jsx) => {
    expect(hits(jsx)).toEqual([]);
  });

  it('reads Vue templates and follows handlers into script setup and methods', () => {
    const setup = [
      '<template>',
      '  <label for="country">Country</label>',
      '  <select id="country" @change="pickCountry">',
      '    <option>UK</option>',
      '  </select>',
      '  <input type="checkbox" @change="$event.target.form.submit()">',
      '  <select @change="setSort($event.target.value)"><option>A</option></select>',
      '</template>',
      '<script setup>',
      "import { useRouter } from 'vue-router';",
      'const router = useRouter();',
      'function pickCountry(e) { router.push(`/shop/${e.target.value}`); }',
      'function setSort(v) { sort.value = v; }',
      '</script>',
    ].join('\n');
    expect(
      lint(setup, 'src/Country.vue').map((m) => [
        m.lintRuleId,
        m.line,
        contextChangeParts(m.message).code,
      ]),
    ).toEqual([
      ['context-change/on-input', 3, 'router.push()'],
      ['context-change/on-input', 6, '$event.target.form.submit()'],
    ]);
    const options = [
      '<template>',
      '  <a href="/help" @focus="openHelp">Help</a>',
      '</template>',
      '<script>',
      'export default { methods: { openHelp() { window.open("/help"); } } };',
      '</script>',
    ].join('\n');
    expect(lint(options, 'src/Help.vue').map((m) => [m.lintRuleId, m.line])).toEqual([
      ['context-change/on-focus', 2],
    ]);
  });

  it('turns hits into findings with the code to move', () => {
    const code = [
      'export function Jump({ router }) {',
      '  return (',
      '    <select aria-label="Go to" onChange={(e) => router.push(e.target.value)}>',
      '      <option value="/a">A</option>',
      '    </select>',
      '  );',
      '}',
    ].join('\n');
    const [f] = toFindings(lint(code, 'src/Jump.tsx'));
    expect(() => FindingSchema.parse(f)).not.toThrow();
    expect(f).toMatchObject({
      ruleId: 'repo/context-change/on-input',
      wcag: ['3.2.2'],
      tier: 'needs-review',
      source: { file: 'src/Jump.tsx', line: 3, component: 'Jump' },
      evidence: { data: { change: 'navigation', code: 'router.push()', handlerLine: 3 } },
    });
    expect(f?.fix).toContain('Move router.push() out of the change handler');
    expect(f?.question).toMatch(/\?$/);
  });

  it('reads the change from a lint message in linear time', () => {
    expect(contextChangeParts('… Change: new-window, `window.open()`.')).toEqual({
      kind: 'new-window',
      code: 'window.open()',
    });
    expect(contextChangeParts('nothing')).toEqual({});
    const start = Date.now();
    contextChangeParts(`Change: navigation, \`${'a'.repeat(100_000)}`);
    contextChangeParts(`Change: navigation, \`go()\` at ${'a'.repeat(100_000)}`);
    contextChangeParts(`Change: navigation, \`go()\` at line ${'1'.repeat(100_000)}`);
    contextChangeParts('Change: submit, `f.submit()` at '.repeat(20_000));
    expect(Date.now() - start).toBeLessThan(500);
  });

  it("names the handler's line, also in a followed function, and reads it back", () => {
    const code = [
      'export function Jump({ router }) {',
      '  function go(e) {',
      '    router.push(e.target.value);',
      '  }',
      '  return <select aria-label="Go to" onChange={go}><option>A</option></select>;',
      '}',
    ].join('\n');
    const [m] = lint(code, 'src/Jump.tsx');
    expect(m?.message).toBe(
      'Changing this select runs onChange code that loads another page. Change: navigation, `router.push()` at line 3.',
    );
    expect(contextChangeParts(m?.message ?? '')).toEqual({
      kind: 'navigation',
      code: 'router.push()',
      handlerLine: 3,
    });
    expect(
      contextChangeParts('Change: new-window, `window.open()` at src/app/a.component.ts:21.'),
    ).toEqual({
      kind: 'new-window',
      code: 'window.open()',
      handlerFile: 'src/app/a.component.ts',
      handlerLine: 21,
    });
  });

  describe('handlers imported from the repo (#397)', () => {
    let root: string;

    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), 'clear-a11y-imports-plugin-'));
      await mkdir(join(root, 'src', 'lib', 'region'), { recursive: true });
      await writeFile(
        join(root, 'src', 'lib', 'region', 'index.ts'),
        "export { goToRegion } from './go-to-region';\n",
      );
      await writeFile(
        join(root, 'src', 'lib', 'region', 'go-to-region.ts'),
        '// Loads the region.\nexport function goToRegion(event) {\n  window.location.assign(`/regions/${event.target.value}`);\n}\n',
      );
      await writeFile(
        join(root, 'src', 'lib', 'remember-region.ts'),
        "export default function rememberRegion(event) {\n  localStorage.setItem('region', event.target.value);\n}\n",
      );
    });

    afterAll(async () => {
      await rm(root, { recursive: true, force: true });
    });

    const lintIn = (code: string) => {
      const r = lintSource(
        new Linter({ configType: 'flat', cwd: root }),
        configs,
        code,
        'src/RegionJump.tsx',
        root,
      );
      expect(r.error).toBeUndefined();
      return r.messages.filter((m) => m.lintRuleId.startsWith('context-change/'));
    };

    it('follows an imported handler through a barrel and names its file and line', () => {
      const [m, ...rest] = lintIn(
        'import { goToRegion } from \'./lib/region\';\nexport const RegionJump = () => (\n  <select aria-label="Region" onChange={goToRegion}><option>EU</option></select>\n);\n',
      );
      expect(rest).toEqual([]);
      expect(m?.line).toBe(3);
      expect(contextChangeParts(m?.message ?? '')).toEqual({
        kind: 'navigation',
        code: 'window.location.assign()',
        handlerFile: 'src/lib/region/go-to-region.ts',
        handlerLine: 3,
      });
    });

    it('stays quiet when the imported handler only stores the choice', () => {
      expect(
        lintIn(
          'import rememberRegion from \'./lib/remember-region\';\nexport const RegionJumpOk = () => (\n  <select aria-label="Region" onChange={rememberRegion}><option>EU</option></select>\n);\n',
        ),
      ).toEqual([]);
    });
  });
});
