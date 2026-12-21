import type { ContentItem } from './reflow-content-lost.js';
import {
  detectResizeContentLost,
  resizeContentLostQuestion,
  resizeContentLostRule,
} from './resize-content-lost.js';

const item = (id: number, name: string, over: Partial<ContentItem> = {}): ContentItem => ({
  id,
  selector: `#i${id}`,
  kind: 'link',
  name: name.toLowerCase(),
  label: name,
  region: '#sidebar',
  ...over,
});

describe('visual/resize-content-lost', () => {
  it('has rule metadata', () => {
    expect(resizeContentLostRule.id).toBe('visual/resize-content-lost');
    expect(resizeContentLostRule.wcag).toEqual(['1.4.4']);
    expect(resizeContentLostRule.tier).toBe('needs-review');
  });

  it('reports links that disappear at 200% zoom when nothing new appears', () => {
    const full = [item(1, 'Home'), item(2, 'Orders'), item(3, 'Help', { region: '#footer' })];
    const zoomed = [item(1, 'Home')];
    const r = detectResizeContentLost(full, zoomed);
    expect(r?.groups.map((g) => [g.region, g.items.map((i) => i.label)])).toEqual([
      ['#sidebar', ['Orders']],
      ['#footer', ['Help']],
    ]);
  });

  it('does not report when a menu button or any other new control appears', () => {
    const full = [item(1, 'Home'), item(2, 'Orders')];
    const zoomed = [item(1, 'Home'), item(9, 'Menu', { kind: 'button', toggle: true })];
    expect(detectResizeContentLost(full, zoomed)).toBeUndefined();
  });

  it('does not report items whose function is still shown elsewhere', () => {
    const full = [item(1, 'Sign in', { href: 'https://shop.test/login' })];
    const zoomed = [item(1, 'Sign in', { href: 'https://shop.test/login' })];
    expect(detectResizeContentLost(full, zoomed)).toBeUndefined();
    const moved = [item(1, 'Sign in', { href: 'https://shop.test/login' })];
    const replaced = [item(5, 'Account', { href: 'https://shop.test/login' })];
    // The same destination under another element: not lost, but new, so not reported anyway.
    expect(detectResizeContentLost(moved, replaced)).toBeUndefined();
  });

  it('reports nothing when nothing is lost', () => {
    expect(detectResizeContentLost([item(1, 'Home')], [item(1, 'Home')])).toBeUndefined();
  });

  it('asks a yes/no question that ends with a question mark', () => {
    const q = resizeContentLostQuestion([
      'Orders',
      'Returns',
      'Help',
      'Account',
      'Gift cards',
      'Blog',
    ]);
    expect(q).toContain('"Orders"');
    expect(q).toContain('and 1 more');
    expect(q.endsWith('?')).toBe(true);
  });
});
