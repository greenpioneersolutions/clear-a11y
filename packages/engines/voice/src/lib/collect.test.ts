import { readControls, type AxEntry, type ControlFacts } from './collect.js';

const button = (name: string): AxEntry => ({ role: 'button', name, ignored: false });
const facts = (id: number): ControlFacts => ({
  selector: `#c${id}`,
  visible: true,
  visibleLabel: `C${id}`,
  labelSource: 'content',
  href: '',
  tag: 'button',
});
const ax = (n: number) =>
  new Map<number, AxEntry>(Array.from({ length: n }, (_, i) => [i, button(`C${i}`)]));
const read = async (id: number) => facts(id);

describe('readControls', () => {
  it('stops at maxControls and marks the read truncated', async () => {
    const { controls, truncated } = await readControls(ax(5), 3, read);
    expect(controls.map((c) => c.selector)).toEqual(['#c0', '#c1', '#c2']);
    expect(truncated).toBe(true);
  });

  it('does not count a read that exactly fills the limit as truncated', async () => {
    expect((await readControls(ax(3), 3, read)).truncated).toBe(false);
  });

  it('is not truncated when only non-actionable or ignored entries follow a full read', async () => {
    const map = ax(3);
    map.set(3, { role: 'StaticText', name: 'x', ignored: false });
    map.set(4, { ...button('hidden'), ignored: true });
    expect((await readControls(map, 3, read)).truncated).toBe(false);
  });

  it('is truncated when an actionable entry follows a full read, without reading its facts', async () => {
    const read4 = vi.fn(read);
    const { truncated } = await readControls(ax(4), 3, read4);
    expect(truncated).toBe(true);
    expect(read4).toHaveBeenCalledTimes(3);
  });

  it('is not truncated under the limit', async () => {
    const { controls, truncated } = await readControls(ax(2), 3, read);
    expect(controls).toHaveLength(2);
    expect(truncated).toBe(false);
  });

  it('counts only visible actionable controls towards the limit', async () => {
    const map = new Map<number, AxEntry>([
      [0, { role: 'StaticText', name: 'x', ignored: false }],
      [1, { ...button('hidden'), ignored: true }],
      [2, button('B')],
      [3, button('invisible')],
    ]);
    const { controls, truncated } = await readControls(map, 2, async (id) =>
      id === 3 ? { ...facts(id), visible: false } : facts(id),
    );
    expect(controls.map((c) => c.selector)).toEqual(['#c2']);
    expect(truncated).toBe(false);
  });
});
