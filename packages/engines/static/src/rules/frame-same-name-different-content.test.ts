import {
  frameNameKey,
  frameSameNameDifferentContentRule,
  groupFramesByName,
  isAdvertContent,
  isAdvertSlotName,
  sameContent,
  type FrameInfo,
} from './frame-same-name-different-content.js';

const BASE = 'http://localhost/assets/';

const frame = (over: Partial<FrameInfo> = {}): FrameInfo => ({
  selector: 'iframe',
  name: 'List of Contributors',
  rendered: true,
  readable: true,
  url: `${BASE}page-one.html`,
  title: 'Page One',
  text: 'Root > Page One Home Contact',
  src: `${BASE}page-one.html`,
  ...over,
});

const pageTwo = (over: Partial<FrameInfo> = {}) =>
  frame({
    url: `${BASE}page-two.html`,
    src: `${BASE}page-two.html`,
    title: 'Page Two',
    text: 'Lorem Ipsum...',
    ...over,
  });

describe('static/frame-same-name-different-content', () => {
  it('has rule metadata', () => {
    expect(frameSameNameDifferentContentRule.id).toBe('static/frame-same-name-different-content');
    expect(frameSameNameDifferentContentRule.wcag).toEqual(['4.1.2']);
    expect(frameSameNameDifferentContentRule.tier).toBe('likely');
  });

  describe('sameContent', () => {
    it('treats the same address or the same srcdoc as the same content', () => {
      expect(sameContent(frame(), frame())).toBe(true);
      expect(
        sameContent(
          frame({ readable: false, src: 'srcdoc:12:345' }),
          frame({ readable: false, src: 'srcdoc:12:345' }),
        ),
      ).toBe(true);
    });

    it('treats a copy at another address with the same title or text as the same content', () => {
      expect(
        sameContent(frame(), frame({ url: `${BASE}copy.html`, src: `${BASE}copy.html` })),
      ).toBe(true);
      expect(
        sameContent(
          frame({ title: '' }),
          frame({ title: '', url: `${BASE}copy.html`, src: `${BASE}copy.html` }),
        ),
      ).toBe(true);
    });

    it('treats a redirect to the same document as the same content', () => {
      expect(
        sameContent(
          frame({ src: `${BASE}sub-dir-2`, url: `${BASE}sub-dir-2/`, title: '' }),
          frame({ src: `${BASE}sub-dir-2/`, url: `${BASE}sub-dir-2/`, title: '' }),
        ),
      ).toBe(true);
    });

    it('reports different content when both pages were read', () => {
      expect(sameContent(frame(), pageTwo())).toBe(false);
    });

    it('cannot tell when a page could not be read or has nothing to compare', () => {
      expect(sameContent(frame(), pageTwo({ readable: false, url: '', title: '', text: '' }))).toBe(
        undefined,
      );
      expect(sameContent(frame(), pageTwo({ title: '', text: '' }))).toBe(undefined);
    });
  });

  describe('groupFramesByName', () => {
    it('groups rendered frames by name, ignoring case and spacing', () => {
      const groups = groupFramesByName([
        frame(),
        frame({ name: ' list of  contributors ' }),
        frame({ name: 'Other' }),
      ]);
      expect(groups).toEqual([
        { name: 'List of Contributors', frames: [0, 1], verdict: 'equivalent' },
      ]);
    });

    it('finds a group with different content (ACT 4b1c6c Failed Example 1)', () => {
      expect(groupFramesByName([frame(), pageTwo()])[0]?.verdict).toBe('different');
    });

    it('leaves out unrendered and unnamed frames', () => {
      expect(groupFramesByName([frame(), pageTwo({ rendered: false })])).toEqual([]);
      expect(groupFramesByName([frame({ name: '' }), pageTwo({ name: '' })])).toEqual([]);
    });

    it('treats different adverts under an advertising name as one purpose (ACT 4b1c6c Passed Example 8)', () => {
      const adOne = frame({
        name: 'advertising',
        url: `${BASE}advertising-one.html`,
        src: `${BASE}advertising-one.html`,
        title: 'Advertising One',
        text: 'This is my random advertising Please, buy things!',
      });
      const adTwo = frame({
        name: 'advertising',
        url: `${BASE}advertising-two.html`,
        src: `${BASE}advertising-two.html`,
        title: 'Advertising Two',
        text: 'This is an other random advertising',
      });
      expect(groupFramesByName([adOne, adTwo])[0]?.verdict).toBe('equivalent');
      // An advert slot over a page that doesn't say it is an advert stays different.
      expect(groupFramesByName([adOne, pageTwo({ name: 'advertising' })])[0]?.verdict).toBe(
        'different',
      );
      // Advert pages under a name that isn't an advert slot stay different.
      expect(
        groupFramesByName([
          { ...adOne, name: 'News' },
          { ...adTwo, name: 'News' },
        ])[0]?.verdict,
      ).toBe('different');
      // A frame that couldn't be read can't say it is an advert.
      expect(
        groupFramesByName([adOne, { ...adTwo, readable: false, url: '', title: '', text: '' }])[0]
          ?.verdict,
      ).toBe('unknown');
    });

    it('is unknown when a frame from another origin shares the name', () => {
      expect(
        groupFramesByName([frame(), pageTwo({ readable: false, url: '', title: '', text: '' })])[0]
          ?.verdict,
      ).toBe('unknown');
    });
  });

  it('normalizes names', () => {
    expect(frameNameKey('  Map\n of  Town ')).toBe('map of town');
  });

  it('recognizes advertising slot names', () => {
    expect(isAdvertSlotName('advertising')).toBe(true);
    expect(isAdvertSlotName('Sponsored content')).toBe(true);
    expect(isAdvertSlotName('Ad')).toBe(true);
    expect(isAdvertSlotName('Address map')).toBe(false);
    expect(isAdvertSlotName('Map')).toBe(false);
  });

  it('reads whether the page in a frame says it is an advert', () => {
    expect(isAdvertContent(frame({ title: 'Advertisement: spring bike service' }))).toBe(true);
    expect(isAdvertContent(frame({ title: '', heading: 'Sponsored' }))).toBe(true);
    expect(isAdvertContent(frame({ title: '', text: 'Advertising: buy things' }))).toBe(true);
    expect(isAdvertContent(frame())).toBe(false);
    expect(isAdvertContent(frame({ title: 'Advert', readable: false }))).toBe(false);
  });

  it('handles a long adversarial name quickly', () => {
    const long = `${'ad'.repeat(50_000)}!`;
    const start = Date.now();
    isAdvertSlotName(long);
    isAdvertContent(frame({ title: long, text: long, heading: long }));
    frameNameKey(` ${' '.repeat(50_000)}x`);
    expect(Date.now() - start).toBeLessThan(1_000);
  });
});
