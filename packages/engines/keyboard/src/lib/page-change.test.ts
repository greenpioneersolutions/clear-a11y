import {
  describeChange,
  pageChange,
  sameResult,
  textHash,
  type PageSignature,
} from './page-change.js';

const sig: PageSignature = {
  url: 'http://x/list.html',
  text: textHash('Buy milk'),
  shown: 20,
  target: 'class=todo',
  opened: 0,
};

describe('pageChange', () => {
  it('is null when nothing changed', () => {
    expect(pageChange(sig, { ...sig })).toBeNull();
  });
  it('sees new content, new text, a state change, a window and a stopped navigation', () => {
    expect(pageChange(sig, { ...sig, shown: 21 })?.shown).toBe(1);
    expect(pageChange(sig, { ...sig, text: textHash('Buy oat milk') })?.text).toBe(true);
    expect(pageChange(sig, { ...sig, target: 'class=todo editing' })?.target).toBe(true);
    expect(pageChange(sig, { ...sig, opened: 1 })?.opened).toBe(true);
    expect(pageChange(sig, { ...sig }, 1)?.navigations).toBe(1);
    expect(pageChange(sig, { ...sig, url: 'http://x/list.html#done' })?.url).toBe(true);
  });
  it('sees an element that went away', () => {
    expect(pageChange(sig, { ...sig, target: null })?.target).toBe(true);
  });
});

describe('sameResult', () => {
  it('compares address, text and rendered elements, not the element state', () => {
    expect(sameResult(sig, { ...sig, target: 'other', opened: 3 })).toBe(true);
    expect(sameResult(sig, { ...sig, shown: 21 })).toBe(false);
    expect(sameResult(sig, { ...sig, text: 'ffffffff' })).toBe(false);
  });
});

describe('describeChange', () => {
  const none = { url: false, text: false, shown: 0, target: false, opened: false, navigations: 0 };
  it('names the most telling change', () => {
    expect(describeChange({ ...none, navigations: 1 })).toBe('goes to another address');
    expect(describeChange({ ...none, opened: true })).toBe('opens a new window');
    expect(describeChange({ ...none, shown: 2, text: true })).toBe('shows new content');
    expect(describeChange({ ...none, shown: -1 })).toBe('hides content');
    expect(describeChange({ ...none, text: true })).toBe('changes the text on the page');
    expect(describeChange({ ...none, target: true })).toBe('changes its state');
  });
});

describe('textHash', () => {
  it('is stable and tells texts apart', () => {
    expect(textHash('abc')).toBe(textHash('abc'));
    expect(textHash('abc')).not.toBe(textHash('abd'));
    expect(textHash('')).toMatch(/^[0-9a-f]{8}$/);
  });
});
