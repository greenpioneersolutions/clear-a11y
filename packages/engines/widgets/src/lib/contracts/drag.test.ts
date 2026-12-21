import { KEYBOARD_CONTRACTS } from './index.js';
import { compareDragSnapshots, DRAG_SEQUENCES, type DragSnapshot } from './drag.js';

const snap = (over: Partial<DragSnapshot> = {}): DragSnapshot => ({
  connected: true,
  parent: '#list',
  index: 0,
  order: 'Book the venue|Send invitations|Order catering',
  item: [16, 200],
  handle: [16, 200],
  live: '',
  state: '|||||||',
  ...over,
});

describe('compareDragSnapshots', () => {
  it('sees nothing when nothing changed', () => {
    expect(compareDragSnapshots(snap(), snap())).toEqual({ moved: false, reacted: false });
  });

  it('counts a new place in the list, a new list or a new order as a move', () => {
    expect(compareDragSnapshots(snap(), snap({ index: 1 })).moved).toBe(true);
    expect(compareDragSnapshots(snap(), snap({ parent: '#done' })).moved).toBe(true);
    expect(
      compareDragSnapshots(
        snap(),
        snap({ order: 'Send invitations|Book the venue|Order catering' }),
      ).moved,
    ).toBe(true);
    expect(compareDragSnapshots(snap(), snap({ connected: false })).moved).toBe(true);
  });

  it('counts a handle that moved on screen (a slider thumb), but not by a pixel or two', () => {
    expect(compareDragSnapshots(snap(), snap({ handle: [40, 200] })).moved).toBe(true);
    expect(compareDragSnapshots(snap(), snap({ item: [16, 202] })).moved).toBe(false);
  });

  it('counts an announcement or a changed state without a move as a reaction', () => {
    expect(compareDragSnapshots(snap(), snap({ live: 'You have lifted an item.' }))).toEqual({
      moved: false,
      reacted: true,
    });
    expect(compareDragSnapshots(snap(), snap({ state: 'true|||||||' }))).toEqual({
      moved: false,
      reacted: true,
    });
  });
});

describe('DRAG_CONTRACT', () => {
  it('is listed with the keys the engine presses', () => {
    const contract = KEYBOARD_CONTRACTS.drag;
    expect(contract.ruleIds).toEqual(['widgets/drag-keyboard']);
    const keys = contract.checks.flatMap((c) => c.keys);
    for (const key of DRAG_SEQUENCES.flat()) expect(keys).toContain(key);
    expect(contract.apg).toMatch(/^https:\/\/www\.w3\.org\/WAI\/ARIA\/apg\/patterns\//);
  });
});
