import {
  frameNameKey,
  frameSameNameDifferentContentRule,
  groupFramesByName,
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

  it('handles a long adversarial name quickly', () => {
    const long = `${'ad'.repeat(50_000)}!`;
    const start = Date.now();
    isAdvertSlotName(long);
    frameNameKey(` ${' '.repeat(50_000)}x`);
    expect(Date.now() - start).toBeLessThan(1_000);
  });
});
