import {
  composedParent,
  inShadowRoot,
  openShadowElements,
  SHADOW_WALK_SCRIPT,
  type ShadowWalk,
  type WalkNode,
} from './shadow-walk.js';

interface Fake extends WalkNode {
  name: string;
  tag: string;
  children: Fake[];
  shadowRoot?: { children: Fake[] } | null;
  matches(selector: string): boolean;
}

const node = (name: string, tag: string, children: Fake[] = [], shadow?: Fake[] | null): Fake => ({
  name,
  tag,
  children,
  ...(shadow === undefined ? {} : { shadowRoot: shadow === null ? null : { children: shadow } }),
  matches(selector: string) {
    if (selector === '!!') throw new SyntaxError('bad selector');
    return selector
      .split(',')
      .map((s) => s.trim())
      .includes(tag);
  },
});

/** body > [p, x-toolbar (shadow: [button#close, span > button#more]) > a, closed-host] */
const tree = (): Fake =>
  node('body', 'body', [
    node('p', 'p'),
    node(
      'x-toolbar',
      'x-toolbar',
      [node('light-a', 'a')],
      [node('close', 'button'), node('span', 'span', [node('more', 'button')])],
    ),
    node('closed-host', 'x-closed', [], null),
  ]);

describe('openShadowElements', () => {
  it('lists every element in tree order, with shadow content right after its host', () => {
    expect(openShadowElements<Fake>(tree()).map((n) => n.name)).toEqual([
      'p',
      'x-toolbar',
      'close',
      'span',
      'more',
      'light-a',
      'closed-host',
    ]);
  });

  it('keeps only the elements that match a selector, inside shadow roots too', () => {
    expect(openShadowElements<Fake>(tree(), 'a, button').map((n) => n.name)).toEqual([
      'close',
      'more',
      'light-a',
    ]);
  });

  it('matches nothing for an invalid selector instead of throwing', () => {
    expect(openShadowElements<Fake>(tree(), '!!')).toEqual([]);
  });

  it('walks a deep tree without missing elements', () => {
    let leaf = node('leaf', 'button');
    for (let i = 0; i < 500; i++) leaf = node(`n${i}`, 'div', [], [leaf]);
    const found = openShadowElements<Fake>(node('body', 'body', [leaf]), 'button');
    expect(found.map((n) => n.name)).toEqual(['leaf']);
  });
});

describe('composedParent and inShadowRoot', () => {
  const host = { parentElement: null, getRootNode: () => ({}) };
  const shadowRoot = { host };
  const inside = { parentElement: null, getRootNode: () => shadowRoot };
  const child = { parentElement: inside, getRootNode: () => shadowRoot };
  const top = { parentElement: null, getRootNode: () => ({ body: {} }) };

  it('returns the parent element when there is one', () => {
    expect(composedParent(child)).toBe(inside);
  });

  it('returns the shadow host for the top of a shadow root', () => {
    expect(composedParent(inside)).toBe(host);
  });

  it('returns null at the top of a document', () => {
    expect(composedParent(top)).toBeNull();
  });

  it('says whether an element is inside a shadow root', () => {
    expect(inShadowRoot(child)).toBe(true);
    expect(inShadowRoot(top)).toBe(false);
  });
});

describe('SHADOW_WALK_SCRIPT', () => {
  it('installs a working walk once, from the functions above', () => {
    const win: { __ca11yShadowWalk?: ShadowWalk } = {};
    // The script reads `window`; give it a plain object instead of a browser.
    const run = new Function('window', `return ${SHADOW_WALK_SCRIPT};`) as (w: object) => void;
    run(win);
    const walk = win.__ca11yShadowWalk;
    expect(walk).toBeDefined();
    const body = tree();
    const names = (walk?.elements({ body } as unknown as Document, 'button') ?? []).map(
      (n) => (n as unknown as Fake).name,
    );
    expect(names).toEqual(['close', 'more']);
    run(win);
    expect(win.__ca11yShadowWalk).toBe(walk);
  });
});
