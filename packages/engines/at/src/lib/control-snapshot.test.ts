import type { LabelPiece } from '@clear-a11y/browser';
import { controlChanged, stateText, toSnapshot, type RawControlRead } from './control-snapshot.js';

type TextPiece = Extract<LabelPiece, { kind: 'text' }>;
const text = (t: string, over: Partial<TextPiece> = {}): LabelPiece => ({
  kind: 'text',
  text: t,
  from: 'node',
  ...over,
});

const read = (over: Partial<RawControlRead> = {}): RawControlRead => ({
  look: 'look-a',
  icon: '',
  pieces: [text('Play')],
  state: {
    'aria-pressed': null,
    'aria-checked': null,
    'aria-expanded': null,
    'aria-selected': null,
    'aria-current': null,
  },
  page: 'light',
  ...over,
});

describe('control snapshots', () => {
  it('lists only the state attributes that are present', () => {
    expect(
      stateText({ 'aria-pressed': 'TRUE ', 'aria-checked': null, 'aria-expanded': 'false' }),
    ).toBe('aria-pressed=true aria-expanded=false');
    expect(stateText({ 'aria-pressed': null })).toBe('');
  });

  it('builds a stable snapshot from two equal reads, with the states the browser exposes', () => {
    const s = toSnapshot(read(), read(), { name: 'Menu', states: { expanded: 'false' } });
    expect(s).toMatchObject({
      stable: true,
      text: 'Play',
      name: 'Menu',
      stateText: 'ax:expanded=false',
      page: 'light',
    });
  });

  it('marks a control whose look moved between the two reads as unstable', () => {
    expect(toSnapshot(read(), read({ look: 'look-b' }), { name: 'Play' }).stable).toBe(false);
    expect(toSnapshot(read(), read({ icon: 'svg:x' }), { name: 'Play' }).stable).toBe(false);
  });

  it('counts icon-font words as icons, not text', () => {
    const s = toSnapshot(
      read({ pieces: [text('play_arrow', { fontFamily: 'Material Icons' })] }),
      read({ pieces: [text('play_arrow', { fontFamily: 'Material Icons' })] }),
      { name: 'Play' },
    );
    expect(s.text).toBe('');
    expect(s.icon).toContain('font:play_arrow');
  });

  it('sees a change in look, text, name or state', () => {
    const a = toSnapshot(read(), read(), { name: 'Play' });
    expect(controlChanged(a, a)).toBe(false);
    expect(controlChanged(a, { ...a, look: 'other' })).toBe(true);
    expect(controlChanged(a, { ...a, text: 'Pause' })).toBe(true);
    expect(controlChanged(a, { ...a, name: 'Pause' })).toBe(true);
    expect(controlChanged(a, { ...a, stateText: 'aria-pressed=true' })).toBe(true);
    // The page around it changing is not the control changing.
    expect(controlChanged(a, { ...a, page: 'dark' })).toBe(false);
  });
});
