import { axePageCatalogDrift, markdownSection } from './axe-pages.js';

const rule = {
  id: 'image-alt',
  wcag: ['1.1.1'],
  helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt',
};

const page = (wcag: string | string[] | undefined, reading: string) => ({
  path: 'docs/rules/static/image-alt.md',
  wcag,
  markdown: `# Image\n\n## How to fix\n\n\`\`\`md\n## Further reading\n\nnot a heading\n\`\`\`\n\n## Further reading\n\n${reading}\n`,
});

describe('markdownSection', () => {
  it('returns a section body, ignoring headings inside code fences', () => {
    const md = page('1.1.1', '- [link](https://example.com)').markdown;
    expect(markdownSection(md, 'further reading')).toBe('- [link](https://example.com)');
    expect(markdownSection(md, 'How to fix')).toContain('not a heading');
    expect(markdownSection(md, 'Retest')).toBe('');
  });
});

describe('axePageCatalogDrift', () => {
  const deque = '- [Deque](https://dequeuniversity.com/rules/axe/4.14/image-alt?application=x)';

  it('accepts a page in step with the catalog, in any order and with a query string', () => {
    expect(axePageCatalogDrift(page(['1.1.1'], deque), rule, '4.14.0')).toEqual([]);
    expect(
      axePageCatalogDrift(
        page(['4.1.2', '1.1.1'], deque),
        { ...rule, wcag: ['1.1.1', '4.1.2'] },
        '4.14.0',
      ),
    ).toEqual([]);
  });

  it('names the page when the WCAG criteria differ', () => {
    expect(
      axePageCatalogDrift(page('1.1.1', deque), { ...rule, wcag: ['1.1.1', '4.1.2'] }, '4.15.0'),
    ).toEqual([
      expect.stringMatching(
        /^docs\/rules\/static\/image-alt\.md: the frontmatter lists WCAG 1\.1\.1, but axe-core 4\.15\.0 tags "image-alt" with 1\.1\.1, 4\.1\.2\./,
      ),
    ]);
  });

  it('checks only links to this rule, and needs one', () => {
    const related = '- [Related](https://dequeuniversity.com/rules/axe/4.10/role-img-alt)';
    expect(axePageCatalogDrift(page('1.1.1', `${deque}\n${related}`), rule, '4.14.0')).toEqual([]);
    expect(axePageCatalogDrift(page('1.1.1', related), rule, '4.14.0')).toEqual([
      expect.stringMatching(/has no link to the axe-core rule on Deque University/),
    ]);
    expect(
      axePageCatalogDrift(
        page('1.1.1', deque),
        { ...rule, helpUrl: 'https://dequeuniversity.com/rules/axe/4.15/image-alt' },
        '4.15.0',
      ),
    ).toEqual([
      expect.stringMatching(
        /links https:\/\/dequeuniversity\.com\/rules\/axe\/4\.14\/image-alt, but axe-core 4\.15\.0 documents "image-alt" at https:\/\/dequeuniversity\.com\/rules\/axe\/4\.15\/image-alt/,
      ),
    ]);
  });

  it('leaves a missing wcag or Further reading section to the format checks', () => {
    const bare = { path: 'docs/rules/static/image-alt.md', wcag: undefined, markdown: '# Image\n' };
    expect(axePageCatalogDrift(bare, rule, '4.14.0')).toEqual([]);
  });
});
