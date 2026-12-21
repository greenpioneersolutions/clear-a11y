import type { Candidate } from './classify.js';
import { inputStop, pickStateOpeners } from './input-probes.js';

const candidate = (selector: string, reason: Candidate['reason']): Candidate => ({
  selector,
  reason,
  name: selector,
  tag: 'button',
  role: '',
  id: '',
  inHeading: false,
  clickable: true,
});

describe('pickStateOpeners', () => {
  it('tries controls linked to hidden form controls first, then other openers', () => {
    const list = [
      candidate('#menu', 'toggle'),
      candidate('#filters', 'summary'),
      candidate('#store', 'button'),
      candidate('#tab-2', 'tab'),
    ];
    expect(pickStateOpeners(list, [false, true, false, true], 6).map((c) => c.selector)).toEqual([
      '#filters',
      '#tab-2',
      '#menu',
      '#store',
    ]);
  });

  it('leaves hover and focus tooltips out, and stops at the limit', () => {
    const list = [
      candidate('#tip', 'tooltip'),
      candidate('#a', 'button'),
      candidate('#b', 'button'),
      candidate('#c', 'button'),
    ];
    expect(pickStateOpeners(list, [true, false, false, false], 2).map((c) => c.selector)).toEqual([
      '#a',
      '#b',
    ]);
    expect(pickStateOpeners(list, [], 0)).toEqual([]);
  });
});

describe('inputStop', () => {
  it('goes on while there is time and room', () => {
    expect(inputStop(100, 200, 3, 25)).toBeNull();
  });

  it('reports the time budget before the cap', () => {
    expect(inputStop(300, 200, 25, 25)).toBe('time-budget');
    expect(inputStop(100, 200, 25, 25)).toBe('cap');
  });
});
