import type { LabelPiece } from '@clear-a11y/browser';
import {
  pickVisibleLabel,
  readControls,
  toControlFacts,
  type AxEntry,
  type ControlFacts,
} from './collect.js';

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

  it("keeps the size of a control's only picture, for voice/no-visible-label", async () => {
    const { controls } = await readControls(ax(2), 3, async (id) =>
      id === 0
        ? { ...facts(id), visibleLabel: '', picture: { width: 131, height: 41 } }
        : facts(id),
    );
    expect(controls[0]!.picture).toEqual({ width: 131, height: 41 });
    expect(controls[1]!.picture).toBeUndefined();
  });

  it('keeps the container a control with no words shares with its siblings', async () => {
    const { controls } = await readControls(ax(2), 3, async (id) =>
      id === 0 ? { ...facts(id), visibleLabel: '', set: '.dots' } : facts(id),
    );
    expect(controls[0]!.set).toBe('.dots');
    expect(controls[1]!.set).toBeUndefined();
  });
});

const drawn = (text: string, extra: Partial<Extract<LabelPiece, { kind: 'text' }>> = {}) =>
  [
    {
      kind: 'text',
      from: 'node',
      text,
      width: text.length * 8,
      height: 20,
      fontSize: 16,
      fontFamily: 'system-ui',
      clips: [],
      ...extra,
    },
  ] as LabelPiece[];

describe('pickVisibleLabel', () => {
  it('takes the first candidate with rendered text', () => {
    expect(
      pickVisibleLabel([
        { source: 'label', pieces: [] },
        { source: 'adjacent', pieces: drawn('Email me offers') },
        { source: 'placeholder', pieces: drawn('you@example.com', { from: 'value' }) },
      ]),
    ).toEqual({ visibleLabel: 'Email me offers', labelSource: 'adjacent' });
  });

  it('leaves out text clipped away and icon-font words (ACT 2ee8b8, Passed Examples 6 and 12)', () => {
    const sr = { width: 1, height: 1, clipPath: 'inset(50%)', clip: 'auto', overflow: 'hidden' };
    expect(
      pickVisibleLabel([
        {
          source: 'content',
          pieces: [
            ...drawn('Download '),
            ...drawn('gizmo', { clips: [sr] }),
            ...drawn(' specification'),
          ],
        },
      ]),
    ).toEqual({ visibleLabel: 'Download specification', labelSource: 'content' });
    expect(
      pickVisibleLabel([
        { source: 'content', pieces: drawn('search', { fontFamily: 'Material Icons' }) },
      ]),
    ).toEqual({ visibleLabel: '', labelSource: 'none' });
  });

  it('skips text beside a field that is too long to be its label', () => {
    const long = 'We will only use your email address to send the newsletter you asked for';
    expect(
      pickVisibleLabel([
        { source: 'adjacent', pieces: drawn(long) },
        { source: 'placeholder', pieces: drawn('Email', { from: 'value' }) },
      ]),
    ).toEqual({ visibleLabel: 'Email', labelSource: 'placeholder' });
  });

  it('resolves the facts read in the page', () => {
    expect(
      toControlFacts({
        selector: '#subscribe',
        visible: true,
        href: '',
        tag: 'button',
        candidates: [
          { source: 'content', pieces: [{ kind: 'text', from: 'pseudo', text: 'Subscribe' }] },
        ],
      }),
    ).toEqual({
      selector: '#subscribe',
      visible: true,
      href: '',
      tag: 'button',
      visibleLabel: 'Subscribe',
      labelSource: 'content',
    });
  });

  describe('labels that are not wired up (#205)', () => {
    const field = { x: 200, y: 100, width: 240, height: 36 };
    const raw = (texts: { text: string; x: number; y: number }[], placeholder?: string) => ({
      selector: '#gift',
      visible: true,
      href: '',
      tag: 'input',
      lang: 'en',
      candidates: placeholder
        ? [{ source: 'placeholder' as const, pieces: drawn(placeholder, { from: 'value' }) }]
        : [],
      nearby: {
        field,
        rtl: false,
        choice: false,
        texts: texts.map((t) => ({
          pieces: drawn(t.text),
          box: { x: t.x, y: t.y, width: t.text.length * 8, height: 20 },
        })),
        controls: [],
      },
    });

    it('takes the text beside the field before its placeholder', () => {
      expect(toControlFacts(raw([{ text: 'Gift message', x: 92, y: 108 }], 'Add a note'))).toEqual({
        selector: '#gift',
        visible: true,
        href: '',
        tag: 'input',
        lang: 'en',
        visibleLabel: 'Gift message',
        labelSource: 'nearby',
        labelAmbiguous: false,
        otherLabels: ['Add a note'],
      });
    });

    it('marks the label ambiguous when another text is about as close', () => {
      const facts = toControlFacts(
        raw([
          { text: 'Gift message', x: 92, y: 108 },
          { text: 'Extras', x: 200, y: 70 },
        ]),
      );
      expect(facts).toMatchObject({ labelSource: 'nearby', labelAmbiguous: true });
    });

    it('falls back to the placeholder when no text is where a label sits', () => {
      expect(toControlFacts(raw([], 'Add a note'))).toMatchObject({
        visibleLabel: 'Add a note',
        labelSource: 'placeholder',
      });
      expect(toControlFacts(raw([], 'Add a note'))).not.toHaveProperty('labelAmbiguous');
    });
  });
});
