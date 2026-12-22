import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FindingSchema } from '@clear-a11y/core';
import { resolveRepoConfig } from '../../config.js';
import type { RepoDetection } from '../../detect/detect-repo.js';
import { lintRepo } from '../lint.js';
import { toFindings } from '../to-finding.js';
import {
  astroTemplate,
  checkAstroTemplate,
  checkHtmlTemplate,
  checkHtmlTemplates,
  findDocumentShell,
  langInputOf,
  nextSetsLang,
  readSmall,
} from './templates.js';

const doc = (htmlTag: string, before = '<!doctype html>\n') =>
  `${before}${htmlTag}\n  <head><title>Shop</title></head>\n  <body><div id="app"></div></body>\n</html>\n`;

const rule = (code: string) => checkHtmlTemplate(code, 'index.html')?.lintRuleId ?? null;

describe('findDocumentShell', () => {
  it('reads the <html> start tag and its attributes, in any case and quoting', () => {
    const shell = findDocumentShell(doc(`<HTML Lang='fr' class=no-js data-theme="dark">`));
    expect(shell).toMatchObject({
      hasTag: true,
      attributes: { Lang: 'fr', class: 'no-js', 'data-theme': 'dark' },
      dynamic: false,
    });
    expect(shell?.snippet).toBe(`<HTML Lang='fr' class=no-js data-theme="dark">`);
  });

  it('skips comments and ignores elements that only start with "html"', () => {
    const shell = findDocumentShell(
      '<!-- <html lang="xx"> -->\n<!doctype html>\n<htmlx></htmlx>\n<html lang="en">',
    );
    expect(shell?.attributes).toEqual({ lang: 'en' });
    expect(shell?.offset).toBe(
      '<!-- <html lang="xx"> -->\n<!doctype html>\n<htmlx></htmlx>\n'.length,
    );
  });

  it('marks template code in the tag as dynamic and templated values as computed', () => {
    expect(findDocumentShell('<html {{ htmlAttrs }}>')?.dynamic).toBe(true);
    expect(findDocumentShell('<html <%= attrs %>>')?.dynamic).toBe(true);
    expect(findDocumentShell('<html lang="{{ locale }}">')?.attributes['lang']).toBe('{…}');
    expect(findDocumentShell('<html lang="<%= lang %>">')?.attributes['lang']).toBe('{…}');
  });

  it('finds a doctype with no <html> tag, and nothing in a fragment', () => {
    expect(findDocumentShell('<!DOCTYPE html>\n<title>Shop</title>')).toMatchObject({
      hasTag: false,
      offset: 0,
    });
    expect(findDocumentShell('<div class="card"><p>{{ title }}</p></div>')).toBeNull();
    expect(findDocumentShell('')).toBeNull();
  });

  it('stays fast on long adversarial input', () => {
    const started = Date.now();
    findDocumentShell(`<html ${'a="'.repeat(20_000)}`);
    findDocumentShell('<'.repeat(100_000));
    findDocumentShell(`<html ${'{{'.repeat(50_000)}`);
    findDocumentShell(`<!--${'<html'.repeat(20_000)}`);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('langInputOf', () => {
  it('treats Angular, Vue and other bindings of lang as computed', () => {
    for (const tag of [
      '<html [lang]="locale">',
      '<html [attr.lang]="locale">',
      '<html :lang="locale">',
      '<html v-bind:lang="locale">',
      '<html th:lang="${lang}">',
    ])
      expect(langInputOf(findDocumentShell(tag)!), tag).toMatchObject({ lang: null });
  });

  it('reads a bare lang as empty', () => {
    expect(langInputOf(findDocumentShell('<html lang>')!)).toEqual({ lang: '', dynamic: false });
  });
});

describe('checkHtmlTemplate', () => {
  it('reports <html> with no lang, with its position and snippet', () => {
    const m = checkHtmlTemplate(doc('<html class="no-js">'), 'public/index.html');
    expect(m).toMatchObject({
      file: 'public/index.html',
      lintRuleId: 'page-language/html-lang-missing',
      line: 2,
      column: 1,
      snippet: '<html class="no-js">',
      element: { tag: 'html', isDomElement: true, hasSpread: false, syntax: 'html' },
    });
  });

  it('reports an empty or invalid lang, and a page with no <html> tag', () => {
    expect(rule(doc('<html lang="">'))).toBe('page-language/html-lang-empty');
    expect(rule(doc('<html lang>'))).toBe('page-language/html-lang-empty');
    expect(rule(doc('<html lang="en_US">'))).toBe('page-language/html-lang-invalid');
    expect(checkHtmlTemplate(doc('<html lang="english">'), 'index.html')?.message).toContain(
      'Suggested: lang="en"',
    );
    const implied = checkHtmlTemplate('<!doctype html>\n<title>Shop</title>\n', 'index.html');
    expect(implied).toMatchObject({ lintRuleId: 'page-language/html-lang-missing', line: 1 });
    expect(implied?.message).toContain('no <html> start tag');
  });

  it('leaves valid, bound and templated lang values and fragments alone', () => {
    for (const tag of [
      '<html lang="en">',
      '<html lang="pt-BR" dir="ltr">',
      '<html lang="%VITE_LANG%">',
      '<html lang="<%= htmlWebpackPlugin.options.lang %>">',
      '<html :lang="locale">',
      '<html {{ htmlAttrs }}>',
    ])
      expect(rule(doc(tag)), tag).toBeNull();
    expect(rule('<p i18n>Hello</p>')).toBeNull();
  });

  it('becomes findings whose fix names the exact attribute', () => {
    const messages = [
      checkHtmlTemplate(doc('<html>'), 'index.html')!,
      checkHtmlTemplate(doc('<html lang="">'), 'a/index.html')!,
      checkHtmlTemplate(doc('<html lang="en_GB">'), 'b/index.html')!,
      checkHtmlTemplate(doc('<html lang="zz">'), 'c/index.html')!,
    ];
    const findings = toFindings(messages);
    for (const f of findings) expect(() => FindingSchema.parse(f)).not.toThrow();
    const inFile = (file: string) => findings.find((f) => f.source?.file === file);
    const [missing, empty, invalid, unknown] = [
      inFile('index.html'),
      inFile('a/index.html'),
      inFile('b/index.html'),
      inFile('c/index.html'),
    ];
    expect(missing).toMatchObject({
      ruleId: 'repo/page-language/html-lang-missing',
      wcag: ['3.1.1'],
      tier: 'likely',
      source: { file: 'index.html', line: 2 },
    });
    expect(missing!.fix).toContain('<html lang="en">');
    expect(empty).toMatchObject({ tier: 'violation' });
    expect(empty!.fix).toContain('Replace lang="" on <html>');
    expect(invalid).toMatchObject({
      tier: 'violation',
      target: { selector: '<html lang="en_GB">' },
    });
    expect(invalid!.fix).toBe('Replace lang="en_GB" on <html> with lang="en-GB".');
    expect(invalid!.evidence.data).toMatchObject({ lang: 'en_GB', suggested: 'en-GB' });
    expect(unknown!.fix).toContain('Replace lang="zz" on <html> with a valid language tag');
  });

  it('keeps an invalid value likely when template code could set more attributes', () => {
    const m = checkHtmlTemplate(doc('<html lang="en_US" {{ attrs }}>'), 'index.html')!;
    expect(toFindings([m])[0]?.tier).toBe('likely');
  });
});

const detection = (over: Partial<RepoDetection> = {}): RepoDetection => ({
  packageManager: 'npm',
  frameworks: [],
  storybook: { present: false } as RepoDetection['storybook'],
  typescript: false,
  javascript: true,
  packages: ['.'],
  sourceDirs: ['src'],
  sourceGlobs: [],
  linters: [],
  unsupported: [],
  ...over,
});

describe('checkHtmlTemplates', () => {
  let root: string;
  const put = async (rel: string, text: string) => {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), text);
  };
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-lang-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('checks entry documents and whole documents in the source folders, not fragments', async () => {
    await put('index.html', doc('<html>'));
    await put('public/index.html', doc('<html lang="en">'));
    await put('src/app/card.component.html', '<div class="card"></div>');
    await put('src/emails/receipt.html', doc('<html lang="english">'));
    await put('src/emails/receipt.test.html', doc('<html>'));
    const r = await checkHtmlTemplates(root, detection(), resolveRepoConfig({}));
    expect(r.documents).toEqual(['index.html', 'public/index.html', 'src/emails/receipt.html']);
    expect(r.messages.map((m) => [m.file, m.lintRuleId])).toEqual([
      ['index.html', 'page-language/html-lang-missing'],
      ['src/emails/receipt.html', 'page-language/html-lang-invalid'],
    ]);
  });

  it('respects repo.include and repo.exclude', async () => {
    await put('index.html', doc('<html>'));
    await put('src/page.html', doc('<html>'));
    const included = await checkHtmlTemplates(
      root,
      detection(),
      resolveRepoConfig({ include: ['src'] }),
    );
    expect(included.documents).toEqual(['src/page.html']);
    const excluded = await checkHtmlTemplates(
      root,
      detection(),
      resolveRepoConfig({ exclude: ['index.html', 'src/**'] }),
    );
    expect(excluded.documents).toEqual([]);
  });

  it('skips Angular apps built with localize, which write lang into index.html', async () => {
    await put(
      'angular.json',
      '{ "projects": { "shop": { "i18n": {}, "architect": { "build": { "options": { "localize": true } } } } } }',
    );
    await put('src/index.html', doc('<html>'));
    const r = await checkHtmlTemplates(
      root,
      detection({ frameworks: ['angular'] }),
      resolveRepoConfig({}),
    );
    expect(r.documents).toEqual(['src/index.html']);
    expect(r.messages).toEqual([]);
  });

  it('is part of lintRepo in every repo', async () => {
    await put('index.html', doc('<html lang="">'));
    await put('src/main.ts', 'export {};\n');
    const r = await lintRepo(root, detection({ linters: ['vue'] }), resolveRepoConfig({}));
    expect(r.files).toContain('index.html');
    expect(r.messages.map((m) => m.lintRuleId)).toEqual(['page-language/html-lang-empty']);
  });

  it('reads small files through one handle, never following links or leaving the repo', async () => {
    await put('index.html', doc('<html lang="en">'));
    await put('big.html', 'x'.repeat(2_000));
    await mkdir(join(root, 'folder.html'));
    await symlink(join(root, 'index.html'), join(root, 'link.html'));
    expect(await readSmall(root, 'index.html', 1e6)).toContain('<html lang="en">');
    expect(await readSmall(root, 'big.html', 1_000)).toBeUndefined();
    expect(await readSmall(root, 'folder.html', 1e6)).toBeUndefined();
    expect(await readSmall(root, 'link.html', 1e6)).toBeUndefined();
    expect(await readSmall(root, 'missing.html', 1e6)).toBeUndefined();
    expect(await readSmall(root, '../index.html', 1e6)).toBeUndefined();
  });

  it('reads whether next.config sets i18n', async () => {
    expect(await nextSetsLang(root, detection({ frameworks: ['next'] }), 1e6)).toBe(false);
    await put(
      'next.config.js',
      "module.exports = { i18n: { locales: ['en', 'fr'], defaultLocale: 'en' } };\n",
    );
    expect(await nextSetsLang(root, detection({ frameworks: ['next'] }), 1e6)).toBe(true);
    expect(await nextSetsLang(root, detection({ frameworks: ['react'] }), 1e6)).toBe(false);
  });
});

describe('Astro layouts and SvelteKit app.html', () => {
  const layout = (htmlTag: string) =>
    `---\nimport '../styles/global.css';\nconst html = '<html>';\n---\n${htmlTag}\n  <head><title>Shop</title></head>\n  <body><slot /></body>\n</html>\n`;

  it('blanks the frontmatter but keeps lines', () => {
    const code = layout('<html lang="en">');
    const template = astroTemplate(code);
    expect(template.length).toBe(code.length);
    expect(template.split('\n').length).toBe(code.split('\n').length);
    expect(template).not.toContain("'<html>'");
    expect(astroTemplate('<div />')).toBe('<div />');
  });

  it('reports an Astro layout with no lang, and stays quiet for a computed one or a component', () => {
    expect(checkAstroTemplate(layout('<html>'), 'src/layouts/Base.astro')).toMatchObject({
      lintRuleId: 'page-language/html-lang-missing',
      line: 5,
    });
    expect(checkAstroTemplate(layout('<html lang="">'), 'src/layouts/Base.astro')?.lintRuleId).toBe(
      'page-language/html-lang-empty',
    );
    expect(checkAstroTemplate(layout('<html lang={Astro.currentLocale}>'), 'x.astro')).toBeNull();
    expect(checkAstroTemplate(layout('<html {...attrs}>'), 'x.astro')).toBeNull();
    expect(checkAstroTemplate(layout('<html lang="en">'), 'x.astro')).toBeNull();
    expect(checkAstroTemplate('---\nconst a = 1;\n---\n<Card />\n', 'Card.astro')).toBeNull();
  });

  it("reports SvelteKit's src/app.html with no lang", () => {
    const appHtml =
      '<!doctype html>\n<html>\n  <head>%sveltekit.head%</head>\n  <body>%sveltekit.body%</body>\n</html>\n';
    expect(checkHtmlTemplate(appHtml, 'src/app.html')).toMatchObject({
      lintRuleId: 'page-language/html-lang-missing',
      line: 2,
    });
  });

  it('reads a long adversarial frontmatter quickly', () => {
    const long = `---\n${'-'.repeat(100_000)}\n${'<html '.repeat(10_000)}`;
    const started = Date.now();
    checkAstroTemplate(long, 'x.astro');
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
