import { Linter } from 'eslint';
import { jsxConfig } from '../eslint-config.js';
import { lintSource } from '../lint.js';
import { enabledRules, LINT_PLUGINS, RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import { pageLanguagePlugin } from './plugin.js';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });

/** Lang-related lint hits for one file: [rule id, line]. */
const hits = (code: string, options: { nextI18n?: boolean; file?: string } = {}) => {
  const r = lintSource(
    linter,
    jsxConfig({ nextI18n: options.nextI18n ?? false }),
    code,
    options.file ?? 'app/layout.tsx',
  );
  expect(r.error).toBeUndefined();
  return r.messages
    .filter(
      (m) => m.lintRuleId.startsWith('page-language/') || m.lintRuleId === 'jsx-a11y/html-has-lang',
    )
    .map((m) => [m.lintRuleId, m.line] as const);
};

const layout = (htmlTag: string) =>
  `export default function RootLayout({ children, lang, props }) {\n  return (\n    ${htmlTag}\n      <body>{children}</body>\n    </html>\n  );\n}\n`;

const nextDocument = (htmlTag: string) =>
  `import { Html, Head, Main, NextScript } from 'next/document';\n\nexport default function Document() {\n  return (\n    ${htmlTag}\n      <Head />\n      <body><Main /><NextScript /></body>\n    </Html>\n  );\n}\n`;

describe('page-language plugin', () => {
  it('registers three rules, all mapped to 3.1.1', () => {
    expect(LINT_PLUGINS).toContain('page-language');
    expect(Object.keys(pageLanguagePlugin.rules ?? {}).sort()).toEqual([
      'html-lang-empty',
      'html-lang-invalid',
      'html-lang-missing',
    ]);
    for (const id of enabledRules('page-language')) expect(RULE_MAP[id]?.wcag).toEqual(['3.1.1']);
  });

  it('enables only the rules the plugin defines (html-lang-hard-coded is a repo-wide pass)', () => {
    const config = jsxConfig({ nextI18n: false }).find(
      (c) => c.name === 'clear-a11y/page-language-jsx',
    );
    expect(Object.keys(config?.rules ?? {}).sort()).toEqual([
      'page-language/html-lang-empty',
      'page-language/html-lang-invalid',
      'page-language/html-lang-missing',
    ]);
    expect(enabledRules('page-language')).toContain('page-language/html-lang-hard-coded');
  });

  it('reports an invalid literal lang on <html>', () => {
    expect(hits(layout('<html lang="en_US">'))).toEqual([['page-language/html-lang-invalid', 3]]);
    expect(hits(layout("<html lang={'english'}>"))).toEqual([
      ['page-language/html-lang-invalid', 3],
    ]);
  });

  it('leaves <html> with no lang or lang="" to jsx-a11y/html-has-lang', () => {
    expect(hits(layout('<html>'))).toEqual([['jsx-a11y/html-has-lang', 3]]);
    expect(hits(layout('<html lang="">'))).toEqual([['jsx-a11y/html-has-lang', 3]]);
  });

  it('leaves valid and computed values alone', () => {
    for (const tag of [
      '<html lang="en">',
      '<html lang="pt-BR">',
      '<html lang={lang}>',
      '<html {...props} lang="fr">',
    ])
      expect(hits(layout(tag)), tag).toEqual([]);
  });

  it('reports Next.js <Html> with no lang, an empty lang or an invalid one', () => {
    const file = 'pages/_document.tsx';
    expect(hits(nextDocument('<Html>'), { file })).toEqual([
      ['page-language/html-lang-missing', 5],
    ]);
    expect(hits(nextDocument('<Html lang="">'), { file })).toEqual([
      ['page-language/html-lang-empty', 5],
    ]);
    expect(hits(nextDocument('<Html lang="en_GB">'), { file })).toEqual([
      ['page-language/html-lang-invalid', 5],
    ]);
    expect(hits(nextDocument('<Html lang="en">'), { file })).toEqual([]);
    expect(hits(nextDocument('<Html {...props}>'), { file })).toEqual([]);
  });

  it('trusts i18n in next.config to set lang on <Html>', () => {
    expect(hits(nextDocument('<Html>'), { file: 'pages/_document.tsx', nextI18n: true })).toEqual(
      [],
    );
  });

  it('only treats Html from next/document as the document element', () => {
    const own = `import { Html } from './ui';\nexport const A = () => <Html>hi</Html>;\n`;
    expect(hits(own)).toEqual([]);
    const renamed = nextDocument('<Root>')
      .replace('import { Html,', 'import { Html as Root,')
      .replace('</Html>', '</Root>');
    expect(hits(renamed, { file: 'pages/_document.tsx' })).toEqual([
      ['page-language/html-lang-missing', 5],
    ]);
  });

  it('turns hits into findings whose fix names the exact attribute', () => {
    const r = lintSource(linter, jsxConfig(), nextDocument('<Html>'), 'pages/_document.tsx');
    const [missing] = toFindings(
      r.messages.filter((m) => m.lintRuleId.startsWith('page-language/')),
    );
    expect(missing).toMatchObject({
      ruleId: 'repo/page-language/html-lang-missing',
      tier: 'likely',
      source: { file: 'pages/_document.tsx', line: 5, component: 'Document' },
    });
    expect(missing!.fix).toContain('<Html lang="en">');
    const invalid = toFindings(
      lintSource(linter, jsxConfig(), layout('<html lang="en_US">'), 'app/layout.tsx').messages,
    ).find((f) => f.ruleId === 'repo/page-language/html-lang-invalid');
    expect(invalid).toMatchObject({
      ruleId: 'repo/page-language/html-lang-invalid',
      tier: 'violation',
    });
    expect(invalid!.fix).toBe('Replace lang="en_US" on <html> with lang="en-US".');
  });
});
