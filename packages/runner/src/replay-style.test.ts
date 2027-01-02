import { installReplayStyle, REPLAY_STYLE_ID } from './replay-style.js';

/** A minimal document: enough for the init script, with a page element that takes our id. */
function fakeDocument() {
  interface FakeElement {
    localName: string;
    id: string;
    textContent: string | null;
  }
  const hostile: FakeElement = { localName: 'iframe', id: REPLAY_STYLE_ID, textContent: null };
  const head: FakeElement[] = [];
  let onReady: (() => void) | undefined;
  const doc = {
    head: {
      appendChild(el: FakeElement) {
        const at = head.indexOf(el);
        if (at >= 0) head.splice(at, 1);
        head.push(el);
        return el;
      },
    },
    documentElement: {},
    getElementById: (id: string) => (id === REPLAY_STYLE_ID ? hostile : null),
    createElement: (localName: string): FakeElement => ({ localName, id: '', textContent: null }),
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'DOMContentLoaded') onReady = listener;
    },
  };
  return { doc, head, hostile, ready: () => onReady?.() };
}

describe('installReplayStyle', () => {
  const CSS = '*{letter-spacing:0.12em!important}';

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds its own style element, never a page element that uses the same id', () => {
    const page = fakeDocument();
    vi.stubGlobal('document', page.doc);
    installReplayStyle({ id: REPLAY_STYLE_ID, css: CSS });
    page.ready();
    expect(page.head).toHaveLength(1);
    expect(page.head[0]).not.toBe(page.hostile);
    expect(page.head[0]).toMatchObject({ localName: 'style', textContent: CSS });
  });

  it('makes a fresh style element when the page changed its text', () => {
    const page = fakeDocument();
    vi.stubGlobal('document', page.doc);
    installReplayStyle({ id: REPLAY_STYLE_ID, css: CSS });
    const first = page.head[0];
    if (first) first.textContent = '';
    page.ready();
    expect(page.head.at(-1)).not.toBe(first);
    expect(page.head.at(-1)).toMatchObject({ localName: 'style', textContent: CSS });
  });
});
