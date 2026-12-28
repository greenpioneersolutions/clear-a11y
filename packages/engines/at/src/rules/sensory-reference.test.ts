import { isEnglish } from '../lib/sensory-checks.js';
import {
  cueWords,
  detectSensoryReferences,
  findSensoryReferences,
  MAX_TEXT,
  namedInText,
  SENSORY_HINTS,
  sensoryReferenceRule,
  splitSentences,
  tokenize,
  type SensoryPage,
} from './sensory-reference.js';

const empty: SensoryPage = { names: [], landmarks: {} };
const first = (text: string) => findSensoryReferences(text)[0];
const pick = (text: string) => {
  const r = first(text);
  return r && { kind: r.kind, cue: r.cue, phrase: r.phrase, noun: r.noun, place: r.place };
};

describe('at/sensory-reference', () => {
  it('has rule metadata', () => {
    expect(sensoryReferenceRule.id).toBe('at/sensory-reference');
    expect(sensoryReferenceRule.wcag).toEqual(['1.3.3']);
    expect(sensoryReferenceRule.tier).toBe('needs-review');
  });

  describe('findSensoryReferences', () => {
    it('finds instructions that point at something by its position', () => {
      expect(pick('Use the green arrow on the right to continue.')).toEqual({
        kind: 'location',
        cue: 'right',
        phrase: 'on the right',
        noun: 'arrow',
      });
      expect(pick('Find the menu on the right, to navigate')).toMatchObject({ noun: 'menu' });
      expect(pick('Choose a topic from the list in the left column.')).toMatchObject({
        phrase: 'in the left column',
        noun: 'list',
        place: 'column',
      });
      expect(pick('Press Save in the top right corner.')).toMatchObject({
        cue: 'right',
        phrase: 'in the top right corner',
      });
      expect(pick('Open the menu at the bottom-left.')).toMatchObject({
        phrase: 'at the bottom left',
      });
      expect(pick('Find your basket in the sidebar.')).toMatchObject({
        cue: 'sidebar',
        place: 'sidebar',
      });
      expect(pick('Pick a topic from the sidebar.')).toMatchObject({ phrase: 'from the sidebar' });
      expect(pick('Click the link on the right-hand side.')).toMatchObject({
        phrase: 'on the right hand side',
      });
      expect(pick('Enter the code in the box to the left of the button.')).toMatchObject({
        phrase: 'to the left of',
      });
      expect(pick('Look on the far left for the filters.')).toMatchObject({
        phrase: 'on the far left',
      });
    });

    it('finds a statement that names what it points at by position (GDS)', () => {
      expect(pick('The artist on the right won the Album of the year')).toMatchObject({
        kind: 'location',
        noun: 'artist',
      });
    });

    it('finds shape and size references in instructions', () => {
      expect(pick('Click the round button, for a surprise')).toEqual({
        kind: 'shape',
        cue: 'round',
        phrase: 'the round button',
        noun: 'button',
      });
      expect(pick('Press the large green button to start.')).toMatchObject({
        kind: 'size',
        phrase: 'the large green button',
      });
      expect(pick('Tap the arrow icon to go back.')).toMatchObject({ kind: 'shape', cue: 'arrow' });
      expect(
        pick('On the information page you can find more examples within the triangle menu'),
      ).toMatchObject({ kind: 'shape', cue: 'triangle', noun: 'menu' });
      expect(pick('More examples can be found when you look underneath the star')).toMatchObject({
        kind: 'shape',
        phrase: 'underneath the star',
      });
    });

    it('finds instructions that rely on a sound', () => {
      expect(pick('When you hear the beep, start speaking.')).toMatchObject({
        kind: 'sound',
        cue: 'beep',
      });
      expect(pick('Listen for a short chime, then press the key.')).toMatchObject({
        kind: 'sound',
        cue: 'chime',
      });
      expect(pick('Record your message after the tone.')).toMatchObject({ cue: 'tone' });
    });

    it('leaves out above and below, which also describe reading order', () => {
      expect(
        first('Interact with the button below this paragraph, for a surprise'),
      ).toBeUndefined();
      expect(first('See the table below for opening times.')).toBeUndefined();
      expect(first('As described above, use the form to apply.')).toBeUndefined();
    });

    it('leaves out idioms, directions and descriptions that are not references', () => {
      for (const text of [
        'You are on the right track.',
        'He stood on the right side of history.',
        'Click on the right answer.',
        'Swipe to the left to delete.',
        'The lift is on your left.',
        'Use the arrow keys to move between tabs.',
        'Use a larger font if you need to.',
        'A square is a regular quadrilateral with four equal sides and four right angles.',
        'The wide image is awesome.',
        'Screenshot in colour on the left and in grayscale on the right, as people who see no colour see it.',
        'After the click, the page loads the next step.',
        'Turn left at the second junction.',
        'Your rights at work are listed here.',
        'Use square brackets for optional arguments.',
        'Background images on the page carry no text alternative.',
        // Descriptions, not instructions (from our own docs).
        'A finding on the right element counts as a match.',
        'Any finding with the right success criterion on the right page counts.',
        'The crop shows the element in colour on the left and a grayscale copy on the right.',
        'Blind users hear half a sentence, then a heading from the sidebar.',
        'Each header should head the cells to the right of a row header.',
        'Sighted users see the stars, so the information exists for some people only.',
        'A multi-select listbox gets the arrow key a single-select listbox gets.',
        'A target such as a small link, or a large link to the same page, is measured.',
        'Then, in the side panel, choose Scan.',
        'Instructions that rely on shape ("click the round button on the right") are checked.',
        'Your basket is in the sidebar.',
        "Someone who can't hear the sound can't follow it.",
        "People who have the sound off don't hear the beep.",
      ])
        expect(first(text), text).toBeUndefined();
    });

    it('reads one reference per sentence', () => {
      const refs = findSensoryReferences(
        'Press the round button on the right. Then listen for the beep. The map is ready.',
      );
      expect(refs.map((r) => r.kind)).toEqual(['shape', 'sound']);
      expect(refs[0]!.sentence).toBe('Press the round button on the right.');
    });

    it('stays fast and bounded on long adversarial text', () => {
      const hostile = [
        'on the '.repeat(40_000),
        'the round round round round '.repeat(20_000),
        'in the top top top top '.repeat(20_000),
        'hear the the the the '.repeat(20_000),
        `${'a'.repeat(200_000)} on the right`,
        '.'.repeat(100_000),
      ];
      for (const text of hostile) {
        const refs = findSensoryReferences(text);
        for (const r of refs) expect(r.sentence.length).toBeLessThanOrEqual(200);
      }
      expect(splitSentences('x '.repeat(10_000)).join(' ').length).toBeLessThanOrEqual(MAX_TEXT);
      expect(tokenize('w '.repeat(10_000)).length).toBeLessThanOrEqual(MAX_TEXT / 2);
    });

    it('splits sentences and words without patterns', () => {
      expect(splitSentences('One. Two!\nThree? four')).toEqual(['One.', 'Two!', 'Three?', 'four']);
      expect(splitSentences('Version 2.5 is out.')).toEqual(['Version 2.5 is out.']);
      expect(tokenize('top-right, Café’s').map((t) => [t.word, t.punctBefore])).toEqual([
        ['top', false],
        ['right', false],
        ['café’s', true],
      ]);
    });

    it('reads a block for every cue word the matcher knows', () => {
      const samples = [
        'Use the menu on the right.',
        'Use the menu on the left.',
        'Look in the top corner.',
        'Look in the sidebar.',
        'Click the round button.',
        'Click the circular button.',
        'Click the square button.',
        'Click the rectangular button.',
        'Click the triangular button.',
        'Click the oval button.',
        'Click the diamond icon.',
        'Click the star icon.',
        'Click the arrow icon.',
        'Tap the chevron.',
        'Click the hexagonal button.',
        'Click the large button.',
        'Click the big button.',
        'Click the small button.',
        'Click the little icon.',
        'Click the tiny icon.',
        'Click the huge button.',
        'Click the wide button.',
        'Click the narrow button.',
        'Click the tall button.',
        'When you hear a ping, go.',
        'Listen for a signal.',
        'Speak after the beep.',
        'Speak after the tone.',
        'Speak after the chime.',
        'Speak after the bell.',
        'Speak after the buzzer.',
        'Speak after the ding.',
        'Speak after the alarm.',
      ];
      for (const text of samples) {
        expect(first(text), text).toBeDefined();
        expect(
          SENSORY_HINTS.some((w) => text.toLowerCase().includes(w)),
          text,
        ).toBe(true);
      }
    });
  });

  describe('namedInText', () => {
    const ref = (text: string) => first(text)!;

    it('drops the reference when the sentence names something the page names', () => {
      const page = { names: ['Continue'], landmarks: {} };
      expect(
        namedInText(ref('Use the Continue button (the green arrow on the right) to go on.'), page),
      ).toBe(true);
      expect(namedInText(ref('Use the green arrow on the right to go on.'), page)).toBe(false);
      expect(
        namedInText(ref('Click the button labelled "howdy", on the right, for a surprise'), {
          names: ['Howdy'],
          landmarks: {},
        }),
      ).toBe(true);
    });

    it('counts a generic name only as the thing the phrase points at (ACT 9bd38c)', () => {
      // Passed example 3: a "Menu" heading; failed example 1: no heading, only the links.
      const text = 'Find the menu on the right, to navigate';
      expect(namedInText(ref(text), { names: ['Menu', 'Contact'], landmarks: {} })).toBe(true);
      expect(namedInText(ref(text), { names: ['Contact', 'Help and FAQ'], landmarks: {} })).toBe(
        false,
      );
      // "Right" and "Link" name nothing on their own.
      expect(
        namedInText(ref('Use the form on the right.'), { names: ['Right'], landmarks: {} }),
      ).toBe(false);
    });

    it('drops shape and size references whose cue is in a name', () => {
      expect(
        namedInText(ref('Click the round button, for a surprise'), {
          names: ['Round button'],
          landmarks: {},
        }),
      ).toBe(true);
      expect(
        namedInText(ref('Click the wide image to see more.'), {
          names: ['Wide photo of an awesome landscape.'],
          landmarks: {},
        }),
      ).toBe(true);
      expect(
        namedInText(ref('More examples can be found when you look underneath the star'), {
          names: ['star'],
          landmarks: {},
        }),
      ).toBe(true);
      // ACT 9bd38c passed example 10: the frame is titled "star", and the sentence also names the
      // "Examples" heading.
      expect(
        detectSensoryReferences(
          'More examples can be found when you look underneath the star or you can search for the "Examples" heading',
          { names: ['star'], landmarks: {} },
        ),
      ).toEqual([]);
    });

    it('drops a reference to a landmark there is only one of', () => {
      const text = 'Find the navigation on the right, for the non-essential links';
      expect(namedInText(ref(text), { names: [], landmarks: { navigation: 1 } })).toBe(true);
      expect(namedInText(ref(text), { names: [], landmarks: { navigation: 2 } })).toBe(false);
      expect(
        namedInText(ref('Find your basket in the sidebar.'), {
          names: [],
          landmarks: { complementary: 1 },
        }),
      ).toBe(true);
    });

    it('keeps the GDS reference: no name on the page says which artist', () => {
      expect(
        detectSensoryReferences('The artist on the right won the Album of the year', {
          names: ['Content identified by location', 'Taylor Swift', 'Ed Sheeran'],
          landmarks: {},
        }),
      ).toHaveLength(1);
    });
  });

  it('describes the cue for the message and question', () => {
    expect(cueWords(first('When you hear the beep, go.')!)).toEqual({
      what: 'a sound',
      sense: 'hear',
    });
    expect(cueWords(first('Use the menu on the left.')!).sense).toBe('see');
  });

  it('does not flag the correct pattern', () => {
    expect(
      detectSensoryReferences('Use the Continue button (the green arrow on the right) to go on.', {
        names: ['Continue'],
        landmarks: {},
      }),
    ).toEqual([]);
    expect(detectSensoryReferences('See the opening times below.', empty)).toEqual([]);
  });

  it('reads English text only', () => {
    expect(isEnglish('')).toBe(true);
    expect(isEnglish('en')).toBe(true);
    expect(isEnglish('en-GB')).toBe(true);
    expect(isEnglish('fr')).toBe(false);
    expect(isEnglish('eng')).toBe(false);
  });
});
