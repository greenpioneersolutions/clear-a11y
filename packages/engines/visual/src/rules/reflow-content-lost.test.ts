import {
  classifyLost,
  contentLostQuestion,
  groupByRegion,
  linkTarget,
  lostItems,
  newItems,
  reflowContentLostRule,
  sameFunction,
  stillLost,
  withLinkTarget,
  type ContentItem,
} from './reflow-content-lost.js';

let next = 1;
const item = (over: Partial<ContentItem> = {}): ContentItem => {
  const id = over.id ?? next++;
  const label = over.label ?? `Item ${id}`;
  return {
    id,
    selector: `#i${id}`,
    kind: 'link',
    name: label.toLowerCase(),
    label,
    region: 'header',
    ...over,
  };
};

describe('visual/reflow-content-lost', () => {
  it('has rule metadata', () => {
    expect(reflowContentLostRule.id).toBe('visual/reflow-content-lost');
    expect(reflowContentLostRule.wcag).toEqual(['1.4.10']);
    expect(reflowContentLostRule.tier).toBe('needs-review');
  });

  describe('lostItems', () => {
    it('lists what the wide layout shows and the narrow one does not', () => {
      const pricing = item({ label: 'Pricing', href: 'https://shop.test/pricing', nav: true });
      const help = item({ label: 'Help', href: 'https://shop.test/help', nav: true });
      expect(lostItems([pricing, help], [help])).toEqual([pricing]);
    });

    it('accepts the same link target or the same named function elsewhere', () => {
      const wide = item({ label: 'GitHub', href: 'https://github.com/x' });
      const narrowCopy = item({ label: 'Source on GitHub', href: 'https://github.com/x' });
      expect(lostItems([wide], [narrowCopy])).toEqual([]);
      const signIn = item({ label: 'Sign in', kind: 'link', href: 'https://shop.test/login' });
      const signInButton = item({ label: 'Sign in', kind: 'button', region: 'nav' });
      expect(lostItems([signIn], [signInButton])).toEqual([]);
      const theme = item({ label: 'Select theme', kind: 'control' });
      expect(lostItems([theme], [item({ label: 'Select theme', kind: 'control' })])).toEqual([]);
    });

    it('does not take a link or button for a form field with the same name', () => {
      const search = item({ label: 'Search', kind: 'control' });
      expect(sameFunction(search, item({ label: 'Search', kind: 'button' }))).toBe(false);
      expect(lostItems([search], [item({ label: 'Search', kind: 'button' })])).toEqual([search]);
    });

    it('does not match two unnamed items', () => {
      const a = item({ label: '', name: '' });
      const b = item({ label: '', name: '' });
      expect(sameFunction(a, b)).toBe(false);
    });
  });

  it('newItems lists what only the narrow layout shows', () => {
    const shared = item();
    const menu = item({ kind: 'button', label: 'Menu', toggle: true });
    expect(newItems([shared], [shared, menu])).toEqual([menu]);
  });

  it('stillLost drops items a toggle brought back, by id or by function', () => {
    const a = item({ label: 'Docs', href: 'https://x.test/docs' });
    const b = item({ label: 'Blog', href: 'https://x.test/blog' });
    expect(stillLost([a, b], [a])).toEqual([b]);
    expect(stillLost([a, b], [item({ label: 'Blog' })])).toEqual([a]);
  });

  describe('classifyLost', () => {
    it('reports nothing when nothing is lost', () => {
      expect(classifyLost([], [], [])).toBeUndefined();
    });

    it('is likely when navigation links or form fields vanish and nothing new appears', () => {
      expect(classifyLost([item({ nav: true })], [], [])).toEqual({
        tier: 'likely',
        reason: 'nothing-new',
      });
      expect(classifyLost([item({ kind: 'control' })], [], [])?.tier).toBe('likely');
    });

    it('asks when other links or buttons vanish and nothing new appears', () => {
      expect(classifyLost([item({ kind: 'button' })], [], [])).toEqual({
        tier: 'needs-review',
        reason: 'nothing-new',
      });
    });

    it('asks when the menu button opened and the items are still missing', () => {
      const menu = item({ kind: 'button', toggle: true });
      expect(classifyLost([item({ nav: true })], [menu], [menu])).toEqual({
        tier: 'needs-review',
        reason: 'toggles-did-not-show',
      });
    });

    it('stays quiet when a new control it could not open may lead to the content', () => {
      const back = item({ kind: 'button', label: 'Back to the list' });
      expect(classifyLost([item({ nav: true })], [back], [])).toBeUndefined();
      const menu = item({ kind: 'button', toggle: true });
      expect(classifyLost([item()], [menu, back], [menu])).toBeUndefined();
    });
  });

  it('groups by region, largest first', () => {
    const groups = groupByRegion([
      item({ region: 'footer' }),
      item({ region: 'nav' }),
      item({ region: 'nav' }),
    ]);
    expect(groups.map((g) => [g.region, g.items.length])).toEqual([
      ['nav', 2],
      ['footer', 1],
    ]);
  });

  it('asks a yes/no question naming the missing items', () => {
    expect(contentLostQuestion(['Pricing', 'Help'])).toBe(
      'At 320 CSS px wide, can people still reach "Pricing", "Help" some other way (a menu, another page, or the same function elsewhere on the page)?',
    );
    expect(contentLostQuestion(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toMatch(/and 2 more/);
    expect(contentLostQuestion([])).toMatch(/these links and controls/);
  });

  describe('linkTarget', () => {
    it('keeps http, https, file, mailto and tel URLs', () => {
      expect(linkTarget('mailto:help@example.test')).toBe('mailto:help@example.test');
      expect(linkTarget('tel:+15550100')).toBe('tel:+15550100');
      expect(linkTarget('https://example.test/a')).toBe('https://example.test/a');
      expect(linkTarget('http://example.test/b')).toBe('http://example.test/b');
      expect(linkTarget('file:///site/c.html')).toBe('file:///site/c.html');
    });

    it('drops script and inline schemes, whatever their case or leading space', () => {
      for (const href of [
        'javascript:void(0)',
        '  JavaScript:alert(1)',
        'data:text/html,<p>hi</p>',
        'DATA:text/plain,x',
        'vbscript:msgbox(1)',
        ' VBScript:msgbox(1)',
        'blob:https://example.test/1',
      ])
        expect(linkTarget(href), href).toBeUndefined();
    });

    it('drops empty and unparsable hrefs', () => {
      expect(linkTarget(undefined)).toBeUndefined();
      expect(linkTarget('')).toBeUndefined();
      expect(linkTarget('not a url')).toBeUndefined();
    });

    it('keeps an item href only when it is a link target', () => {
      expect(withLinkTarget(item({ id: 900, href: 'https://example.test/x' })).href).toBe(
        'https://example.test/x',
      );
      const dropped = withLinkTarget(item({ id: 901, href: 'data:text/html,x' }));
      expect('href' in dropped).toBe(false);
      const noHref = item({ id: 902 });
      expect(withLinkTarget(noHref)).toBe(noHref);
    });
  });
});
