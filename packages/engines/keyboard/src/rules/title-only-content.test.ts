import {
  classifyTitleOnly,
  groupTitleOnly,
  TITLE_ONLY_QUESTION,
  titleOnlyContentRule,
  titleOnlyMessage,
  type TitleOnlyFacts,
} from './title-only-content.js';

const note: TitleOnlyFacts = {
  tag: 'span',
  role: '',
  title: 'The fee is waived if you hold a Blue Badge',
  ownText: 'Fee: £30',
  visible: true,
  focusable: false,
  insideControl: false,
  insideLabel: false,
  elsewhere: false,
};

describe('keyboard/title-only-content', () => {
  it('has rule metadata', () => {
    expect(titleOnlyContentRule.id).toBe('keyboard/title-only-content');
    expect(titleOnlyContentRule.wcag).toEqual(['2.1.1']);
    expect(titleOnlyContentRule.tier).toBe('needs-review');
  });

  it('detects the barrier: words only in the title of an element the keyboard cannot reach', () => {
    expect(classifyTitleOnly(note)).toBe('needs-review');
    expect(classifyTitleOnly({ ...note, tag: 'div', ownText: '' })).toBe('needs-review');
    expect(classifyTitleOnly({ ...note, tag: 'td' })).toBe('needs-review');
  });

  it('does not flag the correct pattern: a title that repeats the visible text', () => {
    expect(classifyTitleOnly({ ...note, title: 'Fee', ownText: 'Fee: £30' })).toBeNull();
    expect(classifyTitleOnly({ ...note, title: '  FEE:  £30 ', ownText: 'Fee: £30' })).toBeNull();
  });

  it('leaves out titles already on screen, and hidden elements', () => {
    expect(classifyTitleOnly({ ...note, elsewhere: true })).toBeNull();
    expect(classifyTitleOnly({ ...note, visible: false })).toBeNull();
  });

  it('leaves out elements the keyboard reaches, or that sit in a control or a label', () => {
    expect(classifyTitleOnly({ ...note, focusable: true })).toBeNull();
    expect(classifyTitleOnly({ ...note, insideControl: true })).toBeNull();
    expect(classifyTitleOnly({ ...note, insideLabel: true })).toBeNull();
  });

  it('leaves out elements other rules check, and abbreviations (H28)', () => {
    for (const tag of ['img', 'iframe', 'object', 'input', 'button', 'a', 'abbr', 'acronym', 'svg'])
      expect(classifyTitleOnly({ ...note, tag })).toBeNull();
    for (const role of ['button', 'link', 'img', 'Checkbox switch'])
      expect(classifyTitleOnly({ ...note, role })).toBeNull();
    expect(classifyTitleOnly({ ...note, role: 'note' })).toBe('needs-review');
  });

  it('needs at least two letters or digits in the title', () => {
    expect(classifyTitleOnly({ ...note, title: '→' })).toBeNull();
    expect(classifyTitleOnly({ ...note, title: 'i' })).toBeNull();
    expect(classifyTitleOnly({ ...note, title: '有効' })).toBe('needs-review');
  });

  it('groups elements that share a title text, in document order', () => {
    const items = [
      { selector: '#a', title: 'Payment is late', ownText: '' },
      { selector: '#b', title: 'payment  is LATE', ownText: '' },
      { selector: '#c', title: 'Paid', ownText: '' },
      { selector: '#d', title: 'Payment is late', ownText: '' },
    ];
    const groups = groupTitleOnly(items, 10);
    expect(groups).toEqual([
      { selector: '#a', title: 'Payment is late', ownText: '', others: ['#b', '#d'], count: 3 },
      { selector: '#c', title: 'Paid', ownText: '', others: [], count: 1 },
    ]);
    expect(groupTitleOnly(items, 1)).toHaveLength(1);
  });

  it('writes a message that quotes the title and counts the copies', () => {
    const msg = titleOnlyMessage({
      selector: '#fee',
      title: 'The fee is waived if you hold a Blue Badge',
      ownText: 'Fee: £30',
      others: ['#fee-2'],
      count: 2,
    });
    expect(msg).toContain('"Fee: £30" has the title "The fee is waived if you hold a Blue Badge"');
    expect(msg).toContain('1 more element has the same title.');
    expect(
      titleOnlyMessage({
        selector: '#x',
        title: 'x'.repeat(200),
        ownText: '',
        others: [],
        count: 1,
      }),
    ).toMatch(/^This element has the title "x{119}…"/);
  });

  it('asks a question that ends with the question mark', () => {
    expect(TITLE_ONLY_QUESTION.endsWith('?')).toBe(true);
  });
});
