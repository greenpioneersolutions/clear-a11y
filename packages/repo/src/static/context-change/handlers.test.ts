import tseslint from 'typescript-eslint';
import type { AstNode } from '../element.js';
import {
  exportedFunctions,
  handlerActions,
  importBindings,
  indexFunctions,
  memberPath,
  reExports,
  type ImportResolver,
} from './handlers.js';

type Parse = (code: string, options: object) => { ast: AstNode };
const parse = (code: string): AstNode =>
  (tseslint.parser as unknown as { parseForESLint: Parse }).parseForESLint(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  }).ast;

/** The handler expression of `const handler = <code>;`, with the program's functions. */
function actionsOf(handler: string, rest = ''): Array<[string, string]> {
  const program = parse(`${rest}\nconst __handler = ${handler};\n`);
  const decl = (program.body as AstNode[]).find(
    (s) => s.type === 'VariableDeclaration' && s.declarations[0].id.name === '__handler',
  );
  return handlerActions(decl?.declarations[0].init as AstNode, indexFunctions(program)).map((a) => [
    a.kind,
    a.code,
  ]);
}

describe('memberPath', () => {
  it('reads member chains as written', () => {
    const expr = (code: string) =>
      (parse(`(${code});`).body as AstNode[])[0]?.expression as AstNode;
    expect(memberPath(expr('this.$router.push'))).toEqual(['this', '$router', 'push']);
    expect(memberPath(expr('formRef.current?.submit'))).toEqual(['formRef', 'current', 'submit']);
    expect(memberPath(expr('useRouter().push'))).toEqual(['useRouter()', 'push']);
    expect(memberPath(expr('a[b].c'))).toEqual(['a', '[]', 'c']);
  });
});

describe('handlerActions', () => {
  it('records the line of the code and whether it was in a followed function', () => {
    const program = parse(
      'function go(v) {\n  router.push(v);\n}\nconst a = (e) => go(e.target.value);\nconst b = () => window.open("/x");\n',
    );
    const init = (name: string) =>
      (program.body as AstNode[]).find(
        (s) => s.type === 'VariableDeclaration' && s.declarations[0].id.name === name,
      )?.declarations[0].init as AstNode;
    const index = indexFunctions(program);
    expect(handlerActions(init('a'), index)).toEqual([
      { kind: 'navigation', code: 'router.push()', line: 2, followed: true },
    ]);
    expect(handlerActions(init('b'), index)).toEqual([
      { kind: 'new-window', code: 'window.open()', line: 5, followed: false },
    ]);
  });

  it.each([
    ['(e) => router.push(`/shop/${e.target.value}`)', 'navigation', 'router.push()'],
    ['(e) => navigate(e.target.value)', 'navigation', 'navigate()'],
    ['(e) => { window.location.href = e.target.value; }', 'navigation', 'window.location.href ='],
    ['(e) => { location.href = e.target.value; }', 'navigation', 'location.href ='],
    ['(e) => { window.location = e.target.value; }', 'navigation', 'window.location ='],
    ['(e) => window.location.assign(e.target.value)', 'navigation', 'window.location.assign()'],
    ['() => window.open("/help", "_blank")', 'new-window', 'window.open()'],
    ['(e) => e.target.form.submit()', 'submit', 'e.target.form.submit()'],
    ['() => formRef.current?.requestSubmit()', 'submit', 'formRef.current.requestSubmit()'],
    ['() => this.$router.push({ path: "/x" })', 'navigation', 'this.$router.push()'],
    ['() => history.push("/x")', 'navigation', 'history.push()'],
    ['() => Router.push("/x")', 'navigation', 'Router.push()'],
    ['() => useRouter().replace("/x")', 'navigation', 'useRouter().replace()'],
    ['() => navigateTo("/x")', 'navigation', 'navigateTo()'],
  ])('finds the change of context in %s', (handler, kind, code) => {
    expect(actionsOf(handler)).toEqual([[kind, code]]);
  });

  it('follows the handler into the functions of the file, three deep', () => {
    const rest = [
      'function go(path) { leave(path); }',
      'const leave = (path) => { router.push(path); };',
      'const onPick = useCallback((e) => go(e.target.value), []);',
    ].join('\n');
    expect(actionsOf('onPick', rest)).toEqual([['navigation', 'router.push()']]);
    expect(actionsOf('(e) => go(e.target.value)', rest)).toEqual([['navigation', 'router.push()']]);
    // Four functions deep is not followed.
    const deep = [
      'function a() { b(); }',
      'function b() { c(); }',
      'function c() { d(); }',
      'function d() { window.open("/x"); }',
    ].join('\n');
    expect(actionsOf('() => a()', deep)).toEqual([]);
    expect(actionsOf('() => b()', deep)).toEqual([['new-window', 'window.open()']]);
  });

  it('reads object methods (Vue) and class methods', () => {
    const vue = 'export default { methods: { pick(e) { this.$router.push(e.target.value); } } };';
    const program = parse(vue);
    const index = indexFunctions(program);
    const handler = parse('this.pick;').body[0].expression as AstNode;
    expect(handlerActions(handler, index)).toEqual([
      { kind: 'navigation', code: 'this.$router.push()', line: 1, followed: true },
    ]);
    const cls = 'class Menu { onPick = () => { window.open("/x"); }; }';
    expect(actionsOf('this.onPick', cls)).toEqual([['new-window', 'window.open()']]);
  });

  it('keeps the first action of each kind in source order', () => {
    expect(
      actionsOf('(e) => { e.target.form.submit(); router.push("/x"); router.push("/y"); }'),
    ).toEqual([
      ['submit', 'e.target.form.submit()'],
      ['navigation', 'router.push()'],
    ]);
  });

  it.each([
    '(e) => setCountry(e.target.value)',
    '(e) => items.push(e.target.value)',
    '(e) => searchHistory.push(e.target.value)',
    '(e) => router.replace({ query: { sort: e.target.value } })',
    '(e) => router.push({ query: { page: 2 } })',
    '(e) => history.pushState({}, "", `?sort=${e.target.value}`)',
    '(e) => { location.hash = e.target.value; }',
    '(e) => api.submit(order)',
    '(e) => props.onChange(e)',
    'props.onChange',
    '() => open(true)',
    '() => document.getElementById("next").focus()',
  ])('finds nothing in %s', (handler) => {
    expect(actionsOf(handler)).toEqual([]);
  });

  it('stays fast on a very long handler', () => {
    const body = Array.from({ length: 5000 }, (_, i) => `x${i}.y${i}(z);`).join(' ');
    const start = Date.now();
    expect(actionsOf(`() => { ${body} }`)).toEqual([]);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('importBindings', () => {
  it('lists default and named value imports by local name', () => {
    const program = parse(
      [
        "import goHome from './home';",
        "import { goTo, openHelp as help } from '../lib/nav';",
        "import type { Route } from './types';",
        "import { type Other, pick } from './pick';",
        "import * as all from './all';",
        "import './side-effect';",
      ].join('\n'),
    );
    expect(Object.fromEntries(importBindings(program))).toEqual({
      goHome: { source: './home', imported: 'default' },
      goTo: { source: '../lib/nav', imported: 'goTo' },
      help: { source: '../lib/nav', imported: 'openHelp' },
      pick: { source: './pick', imported: 'pick' },
    });
  });
});

describe('exportedFunctions and reExports', () => {
  it('lists the functions a module exports, by exported name', () => {
    const program = parse(
      [
        'export function goTo() {}',
        'export const openHelp = () => {};',
        'function inner() {}',
        'export { inner as renamed };',
        'export const count = 3;',
        'export default function () {}',
      ].join('\n'),
    );
    const exports = exportedFunctions(program, indexFunctions(program));
    expect([...exports.keys()].sort()).toEqual(['default', 'goTo', 'openHelp', 'renamed']);
  });

  it('lists what a barrel passes on from other modules', () => {
    const program = parse(
      [
        "export { goTo } from './go';",
        "export { default as remember, help as openHelp } from './remember';",
        "export type { Route } from './types';",
        "export * from './more';",
        "export * as ns from './ns';",
      ].join('\n'),
    );
    const r = reExports(program);
    expect(Object.fromEntries(r.named)).toEqual({
      goTo: { source: './go', imported: 'goTo' },
      remember: { source: './remember', imported: 'default' },
      openHelp: { source: './remember', imported: 'help' },
    });
    expect(r.star).toEqual(['./more']);
  });
});

describe('handlerActions with imports', () => {
  const nav = parse(
    'import { far } from "./far";\nfunction helper(u) {\n  location.assign(u);\n}\nexport function goTo(e) {\n  helper(e.target.value);\n}\nexport function goFar() {\n  far();\n}\n',
  );
  const navIndex = indexFunctions(nav);
  const imports: ImportResolver = (name) =>
    name === 'goTo' || name === 'goFar'
      ? { functions: navIndex.get(name) ?? [], index: navIndex, file: 'src/lib/nav.ts' }
      : undefined;
  const handler = (code: string) => {
    const program = parse(`import { goTo, goFar } from "./lib/nav";\nconst __handler = ${code};\n`);
    const decl = (program.body as AstNode[]).find((s) => s.type === 'VariableDeclaration');
    return handlerActions(decl?.declarations[0].init as AstNode, indexFunctions(program), imports);
  };

  it("follows an imported function and its module's helpers, with the module's file and line", () => {
    expect(handler('goTo')).toEqual([
      {
        kind: 'navigation',
        code: 'location.assign()',
        line: 3,
        followed: true,
        file: 'src/lib/nav.ts',
      },
    ]);
    expect(handler('(e) => goTo(e)')).toEqual([
      expect.objectContaining({ code: 'location.assign()', file: 'src/lib/nav.ts' }),
    ]);
  });

  it("doesn't follow the imported module's own imports", () => {
    expect(handler('goFar')).toEqual([]);
  });

  it('finds nothing for a name that is neither local nor resolved', () => {
    expect(handler('(e) => unknown(e)')).toEqual([]);
  });
});
