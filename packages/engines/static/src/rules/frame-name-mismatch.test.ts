import {
  detectFrameNameMismatch,
  frameNameMismatchRule,
  sameWord,
  significantNameWords,
  type FrameNameMismatchInput,
} from './frame-name-mismatch.js';

const frame = (o: Partial<FrameNameMismatchInput> = {}): FrameNameMismatchInput => ({
  name: 'Map of our shop',
  rendered: true,
  readable: true,
  title: 'Map: our shop at 12 Market Street',
  heading: '',
  text: '12 Market Street, next to the station.',
  ...o,
});

describe('static/frame-name-mismatch', () => {
  it('has rule metadata', () => {
    expect(frameNameMismatchRule.id).toBe('static/frame-name-mismatch');
    expect(frameNameMismatchRule.wcag).toEqual(['4.1.2']);
    expect(frameNameMismatchRule.tier).toBe('needs-review');
  });

  it('asks when the name shares no word with the framed page (GDS: "Facebook" on a demo page)', () => {
    expect(
      detectFrameNameMismatch(
        frame({
          name: 'Facebook',
          title: 'Sandbox for testing fails',
          heading: 'Demo page',
          text: 'Demo page This is a basic page to use as a demo page for iframes and webchat etc',
        }),
      ),
    ).toBe(true);
    expect(detectFrameNameMismatch(frame({ name: 'Newsletter sign-up' }))).toBe(true);
  });

  it('does not ask when a word of the name is in the title, heading or text', () => {
    expect(detectFrameNameMismatch(frame())).toBe(false);
    expect(detectFrameNameMismatch(frame({ name: 'Shop location' }))).toBe(false);
    // ACT cae760: the heading carries the name.
    expect(
      detectFrameNameMismatch(frame({ name: 'Grocery List', title: '', heading: '~Grocery List' })),
    ).toBe(false);
    // ACT 4b1c6c: "Contact us" on a page whose text has "Contact".
    expect(
      detectFrameNameMismatch(
        frame({ name: 'Contact us', title: 'Page One', text: 'Root > Page One Home Contact' }),
      ),
    ).toBe(false);
    // Plurals and longer forms of a word.
    expect(detectFrameNameMismatch(frame({ name: 'Maps', title: 'Map of the area' }))).toBe(false);
    expect(
      detectFrameNameMismatch(frame({ name: 'Contributors', title: 'Contributor list' })),
    ).toBe(false);
    // Case and punctuation don't matter.
    expect(
      detectFrameNameMismatch(frame({ name: 'BOOKING (closed today)', title: 'Booking' })),
    ).toBe(false);
  });

  it('matches words in scripts written without spaces', () => {
    expect(detectFrameNameMismatch(frame({ name: '店舗地図', title: '私たちの店舗地図' }))).toBe(
      false,
    );
  });

  it('leaves frames it cannot compare alone', () => {
    expect(detectFrameNameMismatch(frame({ name: 'Facebook', readable: false }))).toBe(false);
    expect(detectFrameNameMismatch(frame({ name: 'Facebook', rendered: false }))).toBe(false);
    // Nothing in the document to compare the name with.
    expect(detectFrameNameMismatch(frame({ name: 'Facebook', title: '', heading: '' }))).toBe(
      false,
    );
    // No name (static/frame-title reports that), or only words that say nothing.
    expect(detectFrameNameMismatch(frame({ name: '' }))).toBe(false);
    expect(detectFrameNameMismatch(frame({ name: 'Embedded content' }))).toBe(false);
    expect(detectFrameNameMismatch(frame({ name: '123' }))).toBe(false);
  });

  it('keeps the words of a name that say what the frame holds', () => {
    expect(significantNameWords('Map of the pickup point at 4 Dock Road')).toEqual([
      'map',
      'pickup',
      'point',
      'dock',
      'road',
    ]);
    expect(significantNameWords('The iframe')).toEqual([]);
    expect(significantNameWords('EU')).toEqual(['eu']);
    expect(significantNameWords('UK map')).toEqual(['map']);
  });

  it('compares words as a whole, a plural or a longer form', () => {
    expect(sameWord('map', 'maps')).toBe(true);
    expect(sameWord('box', 'boxes')).toBe(true);
    expect(sameWord('contact', 'contacts')).toBe(true);
    expect(sameWord('contributor', 'contributors')).toBe(true);
    expect(sameWord('book', 'booking')).toBe(true);
    expect(sameWord('map', 'mapping')).toBe(false);
    expect(sameWord('facebook', 'sandbox')).toBe(false);
  });

  it('stays fast on long adversarial names and text', () => {
    const long = `${'a-'.repeat(50_000)}!`;
    const started = Date.now();
    expect(
      detectFrameNameMismatch(frame({ name: long, title: long, heading: long, text: long })),
    ).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
