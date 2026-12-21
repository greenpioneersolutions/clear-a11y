import { FindingSchema } from '@clear-a11y/core';
import { toFindings } from '../to-finding.js';
import { analyzeRouteTitles } from './check.js';
import {
  defaultTitleMessage,
  defaultTitleParts,
  defaultTitleSource,
  findTemplateTitle,
  pascalCase,
} from './template.js';

const doc = (title: string, lang = 'en') =>
  `<!doctype html>\n<html lang="${lang}">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${title}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n`;

describe('findTemplateTitle', () => {
  it('reads the first <title> in the head, collapsing whitespace and decoding entities', () => {
    expect(findTemplateTitle(doc('Vite &#43; React &amp; TS'))).toMatchObject({
      text: 'Vite + React & TS',
      templated: false,
    });
    expect(findTemplateTitle('<html><head><TITLE>\n  React\n  App\n</TITLE>')?.text).toBe(
      'React App',
    );
  });

  it('skips comments and SVG titles, and stops at <body>', () => {
    expect(
      findTemplateTitle(
        '<html><head><!-- <title>Vite App</title> --><svg><title>Logo</title></svg><title>Orders</title>',
      )?.text,
    ).toBe('Orders');
    expect(findTemplateTitle('<html><head></head><body><title>Vite App</title>')).toBeNull();
    expect(findTemplateTitle('<html><head><titlex>Vite App</titlex>')).toBeNull();
  });

  it('marks template code in the title', () => {
    expect(findTemplateTitle(doc('<%= htmlWebpackPlugin.options.title %>'))?.templated).toBe(true);
    expect(findTemplateTitle(doc('%VITE_APP_TITLE%'))?.templated).toBe(true);
    expect(findTemplateTitle(doc('{{ title }}'))?.templated).toBe(true);
  });

  it('stays fast on long adversarial input', () => {
    const long = `<title>${'<'.repeat(100_000)}${'<!--'.repeat(20_000)}`;
    const start = Date.now();
    findTemplateTitle(long);
    findTemplateTitle('<svg '.repeat(50_000));
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('defaultTitleSource', () => {
  it('knows the default titles of templates and editors', () => {
    expect(defaultTitleSource('Vite App')).toBe('the Vite template');
    expect(defaultTitleSource('Vite + React + TS')).toBe('the Vite template');
    expect(defaultTitleSource('vite + vue')).toBe('the Vite template');
    expect(defaultTitleSource('Vite + TS')).toBe('the Vite template');
    expect(defaultTitleSource('React App')).toBe('Create React App');
    expect(defaultTitleSource('Document')).toBe("an editor's HTML boilerplate");
    expect(defaultTitleSource('Webpack App')).toBe('html-webpack-plugin');
  });

  it("leaves people's own titles alone", () => {
    expect(defaultTitleSource('Orders | Shop')).toBeUndefined();
    expect(defaultTitleSource('Vite + React docs')).toBeUndefined();
    expect(defaultTitleSource('Vite + TS + React')).toBeUndefined();
    expect(defaultTitleSource('Documents')).toBeUndefined();
    expect(defaultTitleSource('Vite')).toBeUndefined();
  });

  it("knows the Angular CLI's title from a hyphenated project name only", () => {
    expect(pascalCase('my-app')).toBe('MyApp');
    expect(defaultTitleSource('MyApp', ['my-app'])).toBe('the Angular CLI');
    expect(defaultTitleSource('AdminPortal', ['admin_portal'])).toBe('the Angular CLI');
    expect(defaultTitleSource('Shop', ['shop'])).toBeUndefined();
    expect(defaultTitleSource('My App', ['my-app'])).toBeUndefined();
  });
});

describe('defaultTitleParts', () => {
  it('reads back what defaultTitleMessage wrote', () => {
    const msg = defaultTitleMessage('Vite + "React"', 'the Vite template');
    expect(msg).toBe(
      '<title> is "Vite + React", the default title of the Vite template, and no code in this app sets another title.',
    );
    expect(defaultTitleParts(msg)).toEqual({ title: 'Vite + React', source: 'the Vite template' });
    expect(defaultTitleParts('Route "/" (react-router) has no page title')).toEqual({});
  });
});

describe('page-title/default-title', () => {
  async function run(files: Record<string, string>, deps: Record<string, string[]> = { '.': [] }) {
    const docs = Object.keys(files).filter((f) => f.endsWith('.html'));
    const result = await analyzeRouteTitles({
      files: Object.keys(files).filter((f) => !f.endsWith('.html') && !f.endsWith('.json')),
      documents: docs,
      read: async (f) => files[f],
      packages: Object.entries(deps).map(([dir, d]) => ({ dir, dependencies: new Set(d) })),
    });
    return result;
  }

  const main =
    "import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n";

  it('reports an index.html that keeps a default title when no code sets one', async () => {
    const { messages, files } = await run(
      { 'index.html': doc('Vite + React + TS'), 'src/main.tsx': main },
      { '.': ['react', 'vite'] },
    );
    expect(messages.map((m) => `${m.lintRuleId} ${m.file}:${m.line}`)).toEqual([
      'page-title/default-title index.html:5',
    ]);
    expect(files).toContain('index.html');
    const [finding] = toFindings(messages);
    expect(() => FindingSchema.parse(finding)).not.toThrow();
    expect(finding).toMatchObject({
      ruleId: 'repo/page-title/default-title',
      tier: 'likely',
      wcag: ['2.4.2'],
      evidence: { data: { title: 'Vite + React + TS', template: 'the Vite template' } },
    });
    expect(finding?.fix).toContain('Replace <title>Vite + React + TS</title>');
  });

  it('stays quiet when code in the app sets a title, or the title is its own or templated', async () => {
    const titled = {
      'index.html': doc('Vite App'),
      'src/main.tsx': main,
      'src/App.tsx':
        "import { useEffect } from 'react';\nexport default function App() {\n  useEffect(() => { document.title = 'Orders | Shop'; }, []);\n  return <main />;\n}\n",
    };
    expect((await run(titled, { '.': ['react'] })).messages).toEqual([]);
    expect((await run({ 'index.html': doc('Recipes'), 'src/main.tsx': main })).messages).toEqual(
      [],
    );
    expect(
      (await run({ 'public/index.html': doc('<%= htmlWebpackPlugin.options.title %>') })).messages,
    ).toEqual([]);
    // A fragment (an Angular component template) is not a document.
    expect((await run({ 'src/app/x.html': '<title>Vite App</title>' })).messages).toEqual([]);
  });

  it("reads angular.json's project names for the Angular CLI's default title", async () => {
    const { messages } = await run(
      {
        'src/index.html': doc('NgAdmin'),
        'angular.json': '{ "projects": { "ng-admin": {} } }',
        'src/main.ts': 'bootstrapApplication(AppComponent);\n',
      },
      { '.': ['@angular/core'] },
    );
    expect(messages[0]?.message).toBe(defaultTitleMessage('NgAdmin', 'the Angular CLI'));
  });

  it('judges each package of a monorepo by its own code', async () => {
    const { messages } = await run(
      {
        'apps/a/index.html': doc('Vite App'),
        'apps/a/src/main.tsx': main,
        'apps/b/index.html': doc('Vite App'),
        'apps/b/src/App.tsx': "document.title = 'B';\n",
      },
      { '.': [], 'apps/a': ['react'], 'apps/b': ['react'] },
    );
    expect(messages.map((m) => m.file)).toEqual(['apps/a/index.html']);
  });
});
