import type { ItemStyle } from '../lib/color-cues.js';
import { detectSelectedColorOnly, selectedColorOnlyRule } from './selected-color-only.js';

function look(over: Partial<ItemStyle> = {}): ItemStyle {
  return {
    color: 'rgb(26, 26, 26)',
    background: 'rgb(255, 255, 255)',
    fontWeight: 400,
    fontStyle: 'normal',
    fontSize: 16,
    fontFamily: 'system-ui, sans-serif',
    textTransform: 'none',
    decorated: false,
    borders: [0, 0, 0, 0],
    borderColors: ['', '', '', ''],
    outline: 0,
    shadow: '',
    backgroundImage: false,
    marker: '',
    icons: 0,
    opacity: 1,
    height: 0,
    ...over,
  };
}

const blueText = look({ color: 'rgb(0, 84, 166)' }); // about 2.3:1 against the dark grey text
const peer = look();

describe('states/selected-color-only', () => {
  it('has rule metadata', () => {
    expect(selectedColorOnlyRule.id).toBe('states/selected-color-only');
    expect(selectedColorOnlyRule.wcag).toEqual(['1.4.1']);
  });

  it('reports a current item marked only by a class and a text colour as likely', () => {
    const hit = detectSelectedColorOnly({ mark: 'class', selected: blueText, peers: [peer, peer] });
    expect(hit?.tier).toBe('likely');
    expect(hit?.channels).toEqual(['text']);
    expect(hit?.ratio).toBeLessThan(3);
    expect(hit?.peersAlike).toBe(true);
  });

  it('asks a person when the item has an ARIA state', () => {
    for (const mark of ['aria-current', 'aria-selected', 'aria-pressed'] as const) {
      expect(detectSelectedColorOnly({ mark, selected: blueText, peers: [peer] })?.tier).toBe(
        'needs-review',
      );
    }
  });

  it('asks a person when the peers do not share one look', () => {
    const hit = detectSelectedColorOnly({
      mark: 'class',
      selected: blueText,
      peers: [peer, look({ color: 'rgb(60, 60, 60)' })],
    });
    expect(hit?.tier).toBe('needs-review');
  });

  it('reports a pressed toggle that only changes its pale background', () => {
    const hit = detectSelectedColorOnly({
      mark: 'aria-pressed',
      selected: look({ background: 'rgb(219, 234, 254)' }),
      peers: [look({ background: 'rgb(243, 244, 246)' })],
    });
    expect(hit?.channels).toEqual(['background']);
  });

  it('does not report an item with an underline, a border, a weight change or an icon', () => {
    for (const over of [
      { decorated: true },
      { borders: [0, 0, 3, 0] as [number, number, number, number] },
      { fontWeight: 700 },
      { icons: 1 },
      { marker: '::after:box' },
    ]) {
      expect(
        detectSelectedColorOnly({
          mark: 'class',
          selected: { ...blueText, ...over },
          peers: [peer],
        }),
      ).toBeUndefined();
    }
  });

  it('does not report a filled background that stands out by 3:1 or more (Understanding 1.4.1)', () => {
    // Starlight's current page: accent fill with inverted text.
    expect(
      detectSelectedColorOnly({
        mark: 'aria-current',
        selected: look({ color: 'rgb(255, 255, 255)', background: 'rgb(56, 79, 240)' }),
        peers: [peer, peer],
      }),
    ).toBeUndefined();
  });

  it('does not report a border that changes from transparent to a colour (it appears)', () => {
    // The report's side nav and command palette: border-left: 4px solid transparent -> link colour.
    expect(
      detectSelectedColorOnly({
        mark: 'aria-selected',
        selected: look({ borders: [2, 2, 2, 2], borderColors: ['blue', 'blue', 'blue', 'blue'] }),
        peers: [peer],
      }),
    ).toBeUndefined();
  });

  it('does not report an item that looks the same as its peers, or has no peers', () => {
    expect(
      detectSelectedColorOnly({ mark: 'class', selected: peer, peers: [peer] }),
    ).toBeUndefined();
    expect(
      detectSelectedColorOnly({ mark: 'class', selected: blueText, peers: [] }),
    ).toBeUndefined();
  });
});
