import {
  createFinding,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type ScanResult,
} from '@clear-a11y/core';
import { splitByTarget } from './split.js';

const finding = (url: string, selector: string) =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url },
    target: { selector },
    message: 'Image has no text alternative.',
  });

const urlFinding = finding('https://a.test/', '#hero');
const lintFinding = finding('repo:src/App.tsx', 'img');
const storyFinding = finding('repo:storybook-static/iframe.html?id=a--b', '#story');

const base: ScanResult = {
  schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
  tool: { name: 'clear-a11y', version: '0.1.0' },
  startedAt: '2026-12-06T10:00:00.000Z',
  finishedAt: '2026-12-06T10:00:01.000Z',
  targets: [],
  pages: [],
  findings: [],
  errors: [],
  summary: summarize([]),
};

describe('splitByTarget', () => {
  it('splits pages, findings and errors by the repo: prefix with disjoint findings', () => {
    const { url, repo } = splitByTarget({
      ...base,
      pages: [
        { url: 'https://a.test/', viewport: 'desktop', states: ['default'] },
        { url: 'repo:src/App.tsx', viewport: 'none', states: ['source'] },
        {
          url: 'repo:storybook-static/iframe.html?id=a--b',
          viewport: 'desktop',
          states: ['default'],
        },
      ],
      findings: [urlFinding, lintFinding, storyFinding],
      errors: [
        {
          url: 'https://a.test/x',
          state: 'default',
          viewport: 'desktop',
          engine: 'e',
          message: 'm',
        },
        { url: 'repo:src/Bad.tsx', state: 'source', viewport: 'none', engine: 'e', message: 'm' },
      ],
    });
    expect(url?.findings).toEqual([urlFinding]);
    expect(url?.pages.map((p) => p.url)).toEqual(['https://a.test/']);
    expect(url?.errors.map((e) => e.url)).toEqual(['https://a.test/x']);
    expect(repo?.findings).toEqual([lintFinding, storyFinding]);
    expect(repo?.pages).toHaveLength(2);
    expect(repo?.errors.map((e) => e.url)).toEqual(['repo:src/Bad.tsx']);
  });

  it('returns only the kind that has content', () => {
    const urlOnly = splitByTarget({
      ...base,
      pages: [{ url: 'https://a.test/', viewport: 'desktop', states: ['default'] }],
    });
    expect(urlOnly.repo).toBeUndefined();
    expect(urlOnly.url?.pages).toHaveLength(1);
    const repoOnly = splitByTarget({ ...base, findings: [lintFinding] });
    expect(repoOnly.url).toBeUndefined();
    expect(repoOnly.repo?.findings).toEqual([lintFinding]);
  });

  it('keeps a part with pages but no findings, and returns nothing for an empty result', () => {
    const { repo } = splitByTarget({
      ...base,
      pages: [{ url: 'repo:src/App.tsx', viewport: 'none', states: ['source'] }],
    });
    expect(repo).toMatchObject({ pages: [{ url: 'repo:src/App.tsx' }], findings: [] });
    expect(splitByTarget(base)).toEqual({});
  });

  it('copies incompleteFamilies to both parts: the gap could be on either side', () => {
    const { url, repo } = splitByTarget({
      ...base,
      incompleteFamilies: ['pdf'],
      pages: [
        { url: 'https://a.test/', viewport: 'desktop', states: ['default'] },
        { url: 'repo:src/App.tsx', viewport: 'none', states: ['source'] },
      ],
    });
    expect(url?.incompleteFamilies).toEqual(['pdf']);
    expect(repo?.incompleteFamilies).toEqual(['pdf']);
    const plain = splitByTarget({
      ...base,
      pages: [{ url: 'https://a.test/', viewport: 'desktop', states: ['default'] }],
    });
    expect(plain.url).not.toHaveProperty('incompleteFamilies');
  });

  it('sends each incomplete page view with its page, and an unplaceable one to both parts', () => {
    const cut = (url: string) => ({
      url,
      state: 'default',
      viewport: 'desktop',
      engine: 'engine-at',
      reason: 'time-budget' as const,
    });
    const story = 'repo:storybook-static/iframe.html?id=a--b';
    const { url, repo } = splitByTarget({
      ...base,
      pages: [
        { url: 'https://a.test/', viewport: 'desktop', states: ['default'] },
        { url: story, viewport: 'desktop', states: ['default'] },
      ],
      incompletePages: [cut('https://a.test/'), cut(story), cut('https://elsewhere.test/')],
    });
    expect(url?.incompletePages).toEqual([cut('https://a.test/'), cut('https://elsewhere.test/')]);
    expect(repo?.incompletePages).toEqual([cut('https://elsewhere.test/'), cut(story)]);
    const clean = splitByTarget({
      ...base,
      pages: [
        { url: 'https://a.test/', viewport: 'desktop', states: ['default'] },
        { url: story, viewport: 'desktop', states: ['default'] },
      ],
      incompletePages: [cut(story)],
    });
    expect(clean.url).not.toHaveProperty('incompletePages');
    expect(clean.repo?.incompletePages).toEqual([cut(story)]);
  });

  it('puts the retest block in neither part', () => {
    const { url } = splitByTarget({
      ...base,
      retest: { previousFile: 'p.json', items: [] } as unknown as ScanResult['retest'],
      pages: [{ url: 'https://a.test/', viewport: 'desktop', states: ['default'] }],
    });
    expect(url).not.toHaveProperty('retest');
  });
});
