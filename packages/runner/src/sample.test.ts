import { resolveConfig } from '@clear-a11y/core';
import type { PageVisit, SkeletonNode, TextSource } from '@clear-a11y/crawler';
import { sampleSite } from './sample.js';

const n = (tag: string, ...children: SkeletonNode[]): SkeletonNode => ({ tag, children });
const layout = (...main: SkeletonNode[]) =>
  n('body', n('header', n('nav')), n('main', ...main), n('footer'));
const product = layout(n('img'), n('h1'), n('form', n('button')));

const site: Record<string, { links: string[]; skeleton: SkeletonNode }> = {
  'https://a.test/': {
    links: ['/products/1', '/products/2', '/contact', 'https://other.test/'],
    skeleton: layout(n('h1'), n('ul', n('li', n('a')))),
  },
  'https://a.test/products/1': { links: ['/products/3'], skeleton: product },
  'https://a.test/products/2': { links: [], skeleton: product },
  'https://a.test/products/3': { links: [], skeleton: product },
  'https://a.test/contact': { links: [], skeleton: layout(n('h1'), n('form', n('input'))) },
  'https://a.test/checkout': { links: [], skeleton: layout(n('h1'), n('table')) },
};

function fakes(broken: string[] = []) {
  const visited: string[] = [];
  const visit: PageVisit = async (url) => {
    visited.push(url);
    const page = site[url];
    if (!page || broken.includes(url)) throw new Error('failed to load');
    return { links: page.links, shape: { url, title: 'A', skeleton: page.skeleton } };
  };
  const text: TextSource = async () => undefined;
  return { visit, text, visited };
}

const config = resolveConfig({});

describe('sampleSite', () => {
  it('discovers the pages, reads each once and proposes a sample by template', async () => {
    const deps = fakes();
    const s = await sampleSite('https://a.test/', config, { seed: 's', randomShare: 0 }, deps);
    expect(s.discovery).toEqual({ method: 'crawl', capped: false });
    expect(s.pages).toBe(5);
    expect(s.templates.map((t) => t.members.map((m) => m.url))).toEqual([
      ['https://a.test/'],
      ['https://a.test/products/1', 'https://a.test/products/2', 'https://a.test/products/3'],
      ['https://a.test/contact'],
    ]);
    expect(s.sample.map((p) => p.url)).toEqual([
      'https://a.test/',
      'https://a.test/contact',
      'https://a.test/products/1',
    ]);
    expect(s.coveredBy).toEqual({
      'https://a.test/products/2': 'https://a.test/products/1',
      'https://a.test/products/3': 'https://a.test/products/1',
    });
    // Each page is loaded once: its links and its shape come from the same visit.
    expect([...deps.visited].sort()).toEqual([...new Set(deps.visited)].sort());
    expect(deps.visited.every((u) => u.startsWith('https://a.test/'))).toBe(true);
    expect(s.unreadable).toEqual([]);
  });

  it('adds essential pages given as paths, and loads them for their shape', async () => {
    const deps = fakes();
    const s = await sampleSite(
      'https://a.test/',
      config,
      { seed: 's', randomShare: 0, essential: ['/checkout'] },
      deps,
    );
    expect(s.sample.find((p) => p.url === 'https://a.test/checkout')?.reasons).toEqual([
      'essential',
    ]);
    expect(deps.visited).toContain('https://a.test/checkout');
  });

  it('samples a given list of URLs without crawling', async () => {
    const deps = fakes();
    const s = await sampleSite(
      'https://a.test/',
      config,
      {
        seed: 's',
        randomShare: 0,
        urls: ['https://a.test/products/2', 'https://a.test/products/3'],
      },
      { visit: deps.visit },
    );
    expect(s.discovery).toEqual({ method: 'urls', capped: false });
    expect(s.sample.map((p) => p.url)).toEqual(['https://a.test/products/2']);
    expect(deps.visited).toEqual(['https://a.test/products/2', 'https://a.test/products/3']);
  });

  it('lists pages that did not load, and groups them by URL only', async () => {
    const deps = fakes(['https://a.test/contact']);
    const s = await sampleSite('https://a.test/', config, { seed: 's' }, deps);
    expect(s.unreadable).toEqual(['https://a.test/contact']);
    // Tried once during discovery, not again.
    expect(deps.visited.filter((u) => u === 'https://a.test/contact')).toHaveLength(1);
  });

  it('rejects pages on another origin and sites that are not http(s)', async () => {
    await expect(
      sampleSite(
        'https://a.test/',
        config,
        { seed: 's', essential: ['https://b.test/x'] },
        fakes(),
      ),
    ).rejects.toThrow(/not on https:\/\/a\.test/);
    await expect(sampleSite('file:///etc/passwd', config, { seed: 's' }, fakes())).rejects.toThrow(
      /Not an http\(s\) URL/,
    );
  });
});
