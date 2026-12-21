import type { Page } from '@clear-a11y/browser';
import { PAGE_LINK_LIMITS, readPageLinks, readRawPageLinks } from './link-text.js';

describe('readPageLinks', () => {
  it('reads the links in the page with the default limits and only reads', async () => {
    const evaluate = vi.fn(async () => [{ href: 'https://a.test/returns', text: 'Returns' }]);
    const page = { evaluate } as unknown as Page;
    await expect(readPageLinks(page)).resolves.toEqual([
      { href: 'https://a.test/returns', text: 'Returns' },
    ]);
    expect(evaluate).toHaveBeenCalledWith(readRawPageLinks, PAGE_LINK_LIMITS);
  });

  it('passes custom limits through', async () => {
    const evaluate = vi.fn(async () => []);
    const page = { evaluate } as unknown as Page;
    await readPageLinks(page, { maxLinks: 3, maxChars: 20 });
    expect(evaluate).toHaveBeenCalledWith(readRawPageLinks, { maxLinks: 3, maxChars: 20 });
  });
});
