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

    it.each([
      ['fr', 'Les champignons verts sont comestibles. Les champignons rouges sont mortels.'],
      ['de', 'Die grünen Pilze kann man essen. Die roten Pilze sind giftig.'],
      ['nl', 'De groene paddenstoelen zijn eetbaar. De rode zijn giftig.'],
      ['es', 'Las setas verdes se pueden comer. Las setas rojas son venenosas.'],
      ['pt', 'Os cogumelos verdes são comestíveis. Os vermelhos são venenosos.'],
      ['it', 'I funghi verdi sono commestibili. I funghi rossi sono velenosi.'],
    ])('reads the colour words of a list in %s', (lang, text) => {
      const hit = detectColorCodedList({ items: mushrooms, nearbyText: text, lang });
      expect(hit?.named.sort()).toEqual(['green', 'red']);
    });

    it('does not take a Spanish "red" (a network) for the colour', () => {
      const text = 'Compre en cualquier tienda de nuestra red.';
      expect(detectColorCodedList({ items: mushrooms, nearbyText: text, lang: 'es' })).toBe(
        undefined,
      );
      // Read as English, the same word names the colour.
      expect(
        detectColorCodedList({ items: mushrooms, nearbyText: 'The red ones', lang: 'en' }),
      ).toBeDefined();
    });

    it('does not report when the items say the colour in their language', () => {
      expect(
        detectColorCodedList({
          items: [item('Amanite (rouge)', RED), item('Cèpe (vert)', GREEN)],
          nearbyText: 'Les champignons verts sont comestibles, les rouges sont mortels.',
          lang: 'fr-CA',
        }),
      ).toBeUndefined();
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

    it.each([
      [
        'fr',
        'Quand votre panier est prêt, cliquez sur le bouton vert.',
        'cliquez sur le bouton vert',
      ],
      [
        'de',
        'Klicken Sie dann auf die grüne Schaltfläche.',
        'klicken sie dann auf die grüne schaltfläche',
      ],
      ['nl', 'Klik op de groene knop om te betalen.', 'klik op de groene knop'],
      ['es', 'Cuando esté listo, haga clic en el botón verde.', 'haga clic en el botón verde'],
      ['pt', 'Quando estiver pronto, clique no botão verde.', 'clique no botão verde'],
      ['it', 'Quando sei pronto, premi il pulsante verde.', 'premi il pulsante verde'],
    ])('finds instructions that name a button by colour in %s', (lang, text, phrase) => {
      expect(findColorInstructions(text, lang)).toEqual([
        { kind: 'button', hues: ['green'], phrase },
      ]);
    });

    it('reads links, tabs and options in other languages', () => {
      expect(findColorInstructions('Suivez les liens rouges.', 'fr')[0]?.kind).toBe('link');
      expect(findColorInstructions('Wählen Sie den blauen Reiter.', 'de')[0]?.kind).toBe('tab');
      expect(findColorInstructions('Elija la opción azul.', 'es')[0]?.kind).toBe('option');
    });

    it('reads decomposed accents as one word', () => {
      const decomposed = 'Drücken Sie die grüne Taste.'.normalize('NFD');
      expect(findColorInstructions(decomposed, 'de')[0]?.hues).toEqual(['green']);
    });

    it('reads the noun before the colour only in languages that put it there', () => {
      // In English "the button. Red..." is two sentences, not an instruction.
      expect(findColorInstructions('Press the button. Red means stop.', 'en')).toEqual([]);
      expect(findColorInstructions('Press the button. Red means stop.')).toEqual([]);
      expect(findColorInstructions('Pulsa el botón rojo.')[0]?.hues).toEqual(['red']);
    });

    it('matches a control named in another language only when the text does not name it', () => {
      const text = 'Appuyez sur le bouton vert « Continue ».';
      const [instr] = findColorInstructions(text, 'fr');
      expect(instr?.phrase).toBe('appuyez sur le bouton vert');
      expect(matchColorInstruction(instr!, text, controls)).toEqual([]);
      const plain = 'Appuyez sur le bouton vert.';
      const [bare] = findColorInstructions(plain, 'fr');
      expect(matchColorInstruction(bare!, plain, controls).map((c) => c.selector)).toEqual(['#go']);
    });

    it('reads long adversarial text quickly', () => {
      const text = `${'press the '.repeat(20_000)}green button`;
      const start = Date.now();
      findColorInstructions(text);
      findColorInstructions(`${'cliquez sur le '.repeat(20_000)}bouton vert`, 'fr');
      findColorInstructions(`${'klicken '.repeat(40_000)}`);
      expect(Date.now() - start).toBeLessThan(1000);
    });
  });
});
