import { detectFakeList, fakeListRule } from './fake-list.js';

describe('at/fake-list', () => {
  it('has rule metadata', () => {
    expect(fakeListRule.id).toBe('at/fake-list');
    expect(fakeListRule.wcag).toEqual(['1.3.1']);
    expect(fakeListRule.tier).toBe('likely');
  });

  it('finds lines that start with a bullet glyph', () => {
    expect(detectFakeList(['Bring:', '• gloves', '• a trowel'])).toEqual({
      start: 1,
      count: 2,
      marker: '•',
    });
    expect(detectFakeList(['•gloves', '•trowel'])).toMatchObject({ count: 2 });
  });

  it('needs three lines for asterisks and dashes', () => {
    expect(detectFakeList(['* apple', '* pear', '* plum', '* fig'])).toEqual({
      start: 0,
      count: 4,
      marker: '*',
    });
    expect(detectFakeList(['- one', '- two'])).toBeNull();
    expect(detectFakeList(['- one', '- two', '- three'])).toMatchObject({ marker: '-' });
  });

  it('finds numbered lines in order from 1', () => {
    expect(detectFakeList(['1. Dig', '2. Sow', '3. Water'])).toEqual({
      start: 0,
      count: 3,
      marker: '1.',
    });
    expect(detectFakeList(['1) Dig', '2) Sow'])).toMatchObject({ count: 2 });
    expect(detectFakeList(['2. Sow', '3. Water'])).toBeNull();
    expect(detectFakeList(['1. Dig', '3. Water'])).toBeNull();
  });

  it('ends a run at a break or a different marker', () => {
    expect(detectFakeList(['• a', null, '• b'])).toBeNull();
    expect(detectFakeList(['• a', '* b', '• c'])).toBeNull();
    expect(detectFakeList(['* a', '* b', 'text', '* c'])).toBeNull();
  });

  it('ignores prose, prices and a bare marker', () => {
    expect(detectFakeList(['Open daily.', 'Closed on Mondays.'])).toBeNull();
    expect(detectFakeList(['-5 °C overnight', '-3 °C by day', '-1 °C later'])).toBeNull();
    expect(detectFakeList(['*', '*', '*'])).toBeNull();
    expect(detectFakeList(['•••• 4242 Visa', '•••• 1881 Mastercard'])).toBeNull();
    expect(detectFakeList(['●●●●●●', '●●●●'])).toBeNull();
    expect(detectFakeList(['2024. A year', '2025. Another'])).toBeNull();
  });
});
