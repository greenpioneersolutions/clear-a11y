import { detectMultipleTitles, pageTitleMultipleRule } from './page-title-multiple.js';

const CLEMENTINES = 'Clementines will be ready to harvest from late October through February.';

describe('at/page-title-multiple', () => {
  it('has rule metadata', () => {
    expect(pageTitleMultipleRule.id).toBe('at/page-title-multiple');
    expect(pageTitleMultipleRule.wcag).toEqual(['2.4.2']);
    expect(pageTitleMultipleRule.tier).toBe('needs-review');
  });

  it('reports a later title that fits the page better than the first (ACT c4a8a4 failed 2)', () => {
    expect(
      detectMultipleTitles({
        titles: ['First title is incorrect', 'Clementine harvesting season'],
        pageText: CLEMENTINES,
      }),
    ).toEqual({
      used: 'First title is incorrect',
      better: 'Clementine harvesting season',
      usedFit: 0,
      betterFit: 2,
      compared: true,
    });
  });

  it('picks the later title that fits best', () => {
    expect(
      detectMultipleTitles({
        titles: ['Shop', 'Clementines', 'Clementine harvesting season'],
        pageText: CLEMENTINES,
      })?.better,
    ).toBe('Clementine harvesting season');
  });

  it('passes when the first title fits at least as well (ACT c4a8a4 passed 2)', () => {
    expect(
      detectMultipleTitles({
        titles: ['Clementine harvesting season', 'Second title is ignored'],
        pageText: CLEMENTINES,
      }),
    ).toBeUndefined();
    expect(
      detectMultipleTitles({
        titles: ['Fern care guide – Northwind Gardens', 'Northwind Gardens'],
        pageText: 'Northwind Gardens Fern care guide Ferns like steady moisture.',
      }),
    ).toBeUndefined();
  });

  it('ignores empty and repeated titles (ACT 2779a5 passed 2 and 3)', () => {
    expect(
      detectMultipleTitles({ titles: ['Title of the page.', ''], pageText: '' }),
    ).toBeUndefined();
    expect(
      detectMultipleTitles({ titles: ['Title of the page.', 'title of the page. '], pageText: '' }),
    ).toBeUndefined();
    expect(detectMultipleTitles({ titles: ['Only one'], pageText: '' })).toBeUndefined();
    expect(detectMultipleTitles({ titles: [], pageText: '' })).toBeUndefined();
  });

  it('leaves an empty first title to static/document-title', () => {
    expect(
      detectMultipleTitles({ titles: ['', 'Title of the page.'], pageText: '' }),
    ).toBeUndefined();
  });

  it('reports different titles when the page has no text to compare with', () => {
    expect(detectMultipleTitles({ titles: ['Orders', 'Basket'], pageText: '' })).toMatchObject({
      used: 'Orders',
      better: 'Basket',
      compared: false,
    });
  });
});
