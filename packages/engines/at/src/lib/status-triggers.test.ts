import { fieldPhrase } from './status-triggers.js';

describe('fieldPhrase', () => {
  it('names the value actually typed', () => {
    expect(fieldPhrase({ selector: '#q', kind: 'type', name: 'Search walks' })).toBe(
      'Typing "abc" into "Search walks"',
    );
    expect(fieldPhrase({ selector: '#port', kind: 'type', name: 'Port', number: true })).toBe(
      'Typing "2" into "Port"',
    );
  });

  it('names the option chosen and the box ticked', () => {
    expect(
      fieldPhrase({
        selector: '#sort',
        kind: 'select',
        name: 'Sort by',
        option: { index: 1, label: 'Distance' },
      }),
    ).toBe('Choosing "Distance" in "Sort by"');
    expect(fieldPhrase({ selector: '#dogs', kind: 'check', name: 'Dog-friendly only' })).toBe(
      'Ticking "Dog-friendly only"',
    );
  });
});
