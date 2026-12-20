import { classifyUnmarked, MAX_PAIRS, type RawPair } from './unmarked.js';

const pair = (o: Partial<RawPair>): RawPair => ({
  trigger: '#t',
  region: '#r',
  relation: 'sibling',
  list: '#list',
  parent: '#parent',
  grandparent: '#grand',
  signature: 'dt',
  regionParent: '#parent',
  regionHidden: true,
  linkList: false,
  focus: null,
  ...o,
});

const tab = (n: number, hidden = true): RawPair =>
  pair({
    trigger: `#tab-${n}`,
    region: `#panel-${n}`,
    relation: 'target',
    list: '#tabs',
    parent: `#li-${n}`,
    regionParent: '#panels',
    regionHidden: hidden,
    signature: 'a',
    focus: null,
  });

describe('classifyUnmarked', () => {
  it('finds tabs: links in one list to sibling panels, one shown', () => {
    const [w, ...rest] = classifyUnmarked([tab(1, false), tab(2), tab(3)]);
    expect(rest).toEqual([]);
    expect(w).toMatchObject({ kind: 'unmarked-tabs', selector: '#tabs' });
    // Only the hidden panels are tried.
    expect(w?.pairs?.map((p) => p.trigger)).toEqual(['#tab-2', '#tab-3']);
  });

  it('does not take a table of contents or skip links for tabs', () => {
    // Every target shown: links to sections of the page.
    expect(classifyUnmarked([tab(1, false), tab(2, false)])).toEqual([]);
    // Targets under different parents.
    expect(classifyUnmarked([tab(1), { ...tab(2), regionParent: '#elsewhere' }])).toEqual([]);
    // A lone link.
    expect(classifyUnmarked([tab(1)])).toEqual([]);
  });

  it('finds an accordion: headings with the same signature, each followed by hidden content', () => {
    const [w] = classifyUnmarked([
      pair({ trigger: '#q1', region: '#a1' }),
      pair({ trigger: '#q2', region: '#a2' }),
      pair({ trigger: '#q3', region: '#a3', signature: 'p.note' }),
    ]);
    expect(w).toMatchObject({ kind: 'unmarked-accordion', selector: '#parent' });
    expect(w?.pairs?.map((p) => p.trigger)).toEqual(['#q1', '#q2']);
  });

  it('groups wrapped accordion items by their grandparent', () => {
    const [w] = classifyUnmarked([
      pair({ trigger: '#q1', region: '#a1', parent: '#item-1' }),
      pair({ trigger: '#q2', region: '#a2', parent: '#item-2' }),
    ]);
    expect(w).toMatchObject({ kind: 'unmarked-accordion', selector: '#grand' });
  });

  it('needs two look-alike headings for an accordion', () => {
    expect(classifyUnmarked([pair({})])).toEqual([]);
    expect(
      classifyUnmarked([
        pair({ trigger: '#a', parent: '#p1', grandparent: '#g1' }),
        pair({ trigger: '#b', parent: '#p2', grandparent: '#g2' }),
      ]),
    ).toEqual([]);
  });

  it('finds a drop-down menu: a control followed by a hidden list of links', () => {
    expect(
      classifyUnmarked([pair({ trigger: '#account', region: '#account-menu', linkList: true })]),
    ).toEqual([
      {
        kind: 'unmarked-menu',
        selector: '#account',
        pairs: [{ trigger: '#account', region: '#account-menu', focus: null }],
      },
    ]);
  });

  it('caps the controls tried per group', () => {
    const many = Array.from({ length: 9 }, (_, i) => pair({ trigger: `#q${i}`, region: `#a${i}` }));
    expect(classifyUnmarked(many)[0]?.pairs).toHaveLength(MAX_PAIRS);
  });

  it('leaves out controls tested as custom controls', () => {
    const pairs = [
      pair({ trigger: '#q1', region: '#a1' }),
      pair({ trigger: '#q2', region: '#a2' }),
    ];
    expect(classifyUnmarked(pairs, new Set(['#q1']))).toEqual([]);
  });

  it('ignores content that is already shown', () => {
    expect(
      classifyUnmarked([
        pair({ trigger: '#q1', regionHidden: false }),
        pair({ trigger: '#q2', regionHidden: false }),
      ]),
    ).toEqual([]);
  });
});
