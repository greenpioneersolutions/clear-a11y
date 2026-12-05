import {
  absolutizeLinks,
  codeBlocks,
  docKey,
  fixtureLinks,
  headingKey,
  parseFrontmatter,
  splitSections,
} from './markdown.ts';

const links = {
  file: (p: string) => `https://repo/blob/main/${p}`,
  ruleDoc: (p: string) =>
    p.startsWith('docs/rules/') ? `https://docs/reference/rules/${docKey(p)}/` : undefined,
};

describe('markdown helpers', () => {
  it('parses frontmatter scalars and lists', () => {
    const { data, body } = parseFrontmatter(
      '---\nid: a/b\nwcag: [2.4.7, "1.4.11"]\ntier: violation\n---\n# T\n',
    );
    expect(data).toEqual({ id: 'a/b', wcag: ['2.4.7', '1.4.11'], tier: 'violation' });
    expect(body).toBe('# T\n');
  });

  it('splits H2 sections and ignores headings inside code fences', () => {
    const md =
      '# Title\n\nIntro text.\n\n## What it catches\n\nA.\n\n## How to fix\n\n```md\n## not a heading\n```\n';
    const s = splitSections(md);
    expect(s.title).toBe('Title');
    expect(s.intro).toBe('Intro text.');
    expect(s.sections.map((x) => x.heading)).toEqual(['What it catches', 'How to fix']);
    expect(s.sections[1]?.body).toContain('## not a heading');
  });

  it('extracts fenced code blocks with their language', () => {
    expect(codeBlocks('x\n\n```css\na { b: c; }\n```\n\n~~~\nplain\n~~~')).toEqual([
      { lang: 'css', code: 'a { b: c; }' },
      { lang: '', code: 'plain' },
    ]);
  });

  it('makes relative links absolute: rule docs to the site, other files to the repo', () => {
    const from = 'docs/rules/keyboard/focus-obscured.md';
    const out = absolutizeLinks(
      'See [trap](../keyboard/keyboard-trap.md#x), [fx](../../../fixtures/site/a.html), [w](https://w3.org/) and `[code](x.md)`.',
      from,
      links,
    );
    expect(out).toContain('[trap](https://docs/reference/rules/keyboard/keyboard-trap/#x)');
    expect(out).toContain('[fx](https://repo/blob/main/fixtures/site/a.html)');
    expect(out).toContain('[w](https://w3.org/)');
    expect(out).toContain('`[code](x.md)`');
  });

  it('classifies barrier and correct-pattern fixture links', () => {
    const md = [
      '- Barrier: [`a.html`](../../../fixtures/site/k/a.html), faint: [`b.html`](../../../fixtures/site/k/b.html)',
      '- Correct pattern (variant): [`a-ok.html`](../../../fixtures/site/k/a-ok.html)',
      '- Tasks: [`personas.json`](../../../fixtures/personas.json), [docs](../../providers.md)',
    ].join('\n');
    expect(fixtureLinks(md, 'docs/rules/k/a.md', links.file)).toEqual([
      {
        path: 'fixtures/site/k/a.html',
        url: 'https://repo/blob/main/fixtures/site/k/a.html',
        kind: 'barrier',
      },
      {
        path: 'fixtures/site/k/b.html',
        url: 'https://repo/blob/main/fixtures/site/k/b.html',
        kind: 'barrier',
      },
      {
        path: 'fixtures/site/k/a-ok.html',
        url: 'https://repo/blob/main/fixtures/site/k/a-ok.html',
        kind: 'ok',
      },
      {
        path: 'fixtures/personas.json',
        url: 'https://repo/blob/main/fixtures/personas.json',
        kind: 'other',
      },
    ]);
  });

  it('normalizes headings and doc keys', () => {
    expect(headingKey('How it’s `detected`')).toBe("how it's detected");
    expect(docKey('docs/rules/static/index.md')).toBe('static');
    expect(docKey('docs/rules/at/role-missing.md')).toBe('at/role-missing');
  });
});
