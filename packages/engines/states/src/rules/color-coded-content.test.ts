import type { ItemStyle } from '../lib/color-cues.js';
import {
  colorCodedContentRule,
  detectColorCodedList,
  findColorInstructions,
  matchColorInstruction,
  type CodedItem,
  type ColoredControl,
} from './color-coded-content.js';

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

const RED = look({ color: 'rgb(161, 21, 11)' });
const GREEN = look({ color: 'rgb(10, 103, 3)' });
const item = (text: string, style: ItemStyle): CodedItem => ({
  selector: `li.${text.toLowerCase()}`,
  text,
  style,
});

// The GDS "colour alone is used to convey content" page.
const mushrooms = [
  item('Amanita', RED),
  item('Chanterelle', GREEN),
  item('Porcini', GREEN),
  item('Shitake', GREEN),
  item('Tylopilus', RED),
];
const sentence = 'The green mushrooms listed here are OK to eat. The red mushrooms will kill you.';

describe('states/color-coded-content', () => {
  it('has rule metadata', () => {
    expect(colorCodedContentRule.id).toBe('states/color-coded-content');
    expect(colorCodedContentRule.wcag).toEqual(['1.4.1', '1.3.3']);
    expect(colorCodedContentRule.tier).toBe('needs-review');
  });

  describe('detectColorCodedList', () => {
    it('reports a list told apart only by colour that the text refers to by colour', () => {
      const hit = detectColorCodedList({ items: mushrooms, nearbyText: sentence });
      expect(hit?.named.sort()).toEqual(['green', 'red']);
      expect(hit?.groups.find((g) => g.hue === 'red')?.count).toBe(2);
      expect(hit?.groups.find((g) => g.hue === 'red')?.samples).toEqual(['Amanita', 'Tylopilus']);
    });

    it('reports a list where only some items are highlighted in a named colour', () => {
      const hit = detectColorCodedList({
        items: [
          item('Monday', look()),
          item('Tuesday', look({ background: 'rgb(254, 240, 138)' })),
        ],
        nearbyText: 'Days highlighted in yellow are bank holidays.',
      });
      expect(hit?.named).toEqual(['yellow']);
    });

    it('does not report without colour words near the list', () => {
      expect(
        detectColorCodedList({ items: mushrooms, nearbyText: 'Some mushrooms we found.' }),
      ).toBeUndefined();
    });

    it('does not report when the items carry another cue or say it in text', () => {
      const iconRed = look({ ...RED, icons: 1 });
      expect(
        detectColorCodedList({
          items: [item('Amanita', iconRed), item('Porcini', GREEN), item('Tylopilus', iconRed)],
          nearbyText: sentence,
        }),
      ).toBeUndefined();
      expect(
        detectColorCodedList({
          items: [item('Amanita (red: poisonous)', RED), item('Porcini (green: safe)', GREEN)],
          nearbyText: sentence,
        }),
      ).toBeUndefined();
    });

    it('does not report a list whose items all look the same, or with too many colours', () => {
      expect(
        detectColorCodedList({
          items: [item('One', look()), item('Two', look())],
          nearbyText: 'Red and green apples.',
        }),
      ).toBeUndefined();
      const rainbow = Array.from({ length: 8 }, (_, i) =>
        item(`Item ${i}`, look({ color: `rgb(${i * 30}, 20, 200)` })),
      );
      expect(detectColorCodedList({ items: rainbow, nearbyText: 'blue' })).toBeUndefined();
    });

    it('does not report when the named colour is not a colour of the list', () => {
      expect(
        detectColorCodedList({
          items: [item('One', look()), item('Two', look({ color: 'rgb(29, 78, 216)' }))],
          nearbyText: 'Red items are new.',
        }),
      ).toBeUndefined();
    });
  });

  describe('instructions', () => {
    const controls: ColoredControl[] = [
      {
        selector: '#go',
        kind: 'button',
        name: 'Continue',
        color: 'rgb(255, 255, 255)',
        background: 'rgb(0, 112, 60)',
      },
      {
        selector: '#stop',
        kind: 'button',
        name: 'Cancel',
        color: 'rgb(255, 255, 255)',
        background: 'rgb(179, 38, 30)',
      },
    ];

    it('finds instructions that name a control by colour', () => {
      expect(findColorInstructions('When you are ready, press the green button.')).toEqual([
        { kind: 'button', hues: ['green'], phrase: 'press the green button' },
      ]);
      expect(findColorInstructions('Click the red link to cancel')[0]?.kind).toBe('link');
      expect(findColorInstructions('The green button is on the right')).toEqual([]);
      expect(findColorInstructions('Press the button')).toEqual([]);
    });

    it('matches the control the instruction means, unless the text also names it', () => {
      const text = 'Press the green button when you are ready.';
      const [instr] = findColorInstructions(text);
      expect(matchColorInstruction(instr!, text, controls).map((c) => c.selector)).toEqual(['#go']);
      const [named] = findColorInstructions('Press the green Continue button.');
      expect(named).toBeUndefined(); // "Continue" sits between the colour and the noun
      const [twice] = findColorInstructions('Press the green button (Continue).');
      expect(matchColorInstruction(twice!, 'Press the green button (Continue).', controls)).toEqual(
        [],
      );
    });

    it('reads long adversarial text quickly', () => {
      const text = `${'press the '.repeat(20_000)}green button`;
      const start = Date.now();
      findColorInstructions(text);
      expect(Date.now() - start).toBeLessThan(1000);
    });
  });
});
