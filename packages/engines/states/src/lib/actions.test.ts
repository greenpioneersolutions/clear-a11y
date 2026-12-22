import { reloadStep } from './actions.js';

describe('reloadStep', () => {
  const page = 'http://127.0.0.1:4173/states/modal.html';

  it('goes to a URL without a fragment: that always loads a new document', () => {
    expect(reloadStep(page, page)).toBe('goto');
    expect(reloadStep(`${page}#details`, page)).toBe('goto');
    expect(reloadStep('about:blank', page)).toBe('goto');
  });

  it('reloads when the page is already at the target URL with its fragment', () => {
    // page.goto to the same URL with a #fragment only scrolls: a dialog a probe opened stays open.
    expect(reloadStep(`${page}#details`, `${page}#details`)).toBe('reload');
    expect(reloadStep(`${page}#`, `${page}#`)).toBe('reload');
  });

  it("goes to the target's fragment first, then reloads, when only the fragment differs", () => {
    expect(reloadStep(`${page}#other`, `${page}#details`)).toBe('goto-then-reload');
    expect(reloadStep(page, `${page}#/settings`)).toBe('goto-then-reload');
  });

  it('goes to a target with a fragment on another document', () => {
    expect(reloadStep('http://127.0.0.1:4173/other.html#details', `${page}#details`)).toBe('goto');
    expect(reloadStep(`${page}?step=2#details`, `${page}#details`)).toBe('goto');
  });
});
