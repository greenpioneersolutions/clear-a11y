import type { HoverTrigger } from '@clear-a11y/browser';
import { hoverMenuOf, uniqueMenus, type HoverMenu, type HoverMenuLink } from './hover-menus.js';

const trigger: HoverTrigger = { selector: '#nav-services', source: 'css', name: 'Services' };
const link = (id: string): HoverMenuLink => ({
  selector: `#${id}`,
  name: id,
  href: `https://example.test/${id}`,
});

describe('hoverMenuOf', () => {
  it('records the links a trigger revealed, once each', () => {
    expect(hoverMenuOf(trigger, [link('a'), link('b'), link('a')])).toEqual({
      trigger: '#nav-services',
      triggerName: 'Services',
      source: 'css',
      links: [link('a'), link('b')],
    });
  });

  it('is undefined when hovering showed no links (a tooltip, a colour change)', () => {
    expect(hoverMenuOf(trigger, [])).toBeUndefined();
  });

  it('keeps at most maxLinks links', () => {
    expect(hoverMenuOf(trigger, [link('a'), link('b'), link('c')], 2)?.links).toEqual([
      link('a'),
      link('b'),
    ]);
  });
});

describe('uniqueMenus', () => {
  it('keeps the first trigger of menus that show the same links', () => {
    const menu = (selector: string, links: HoverMenuLink[]): HoverMenu => ({
      trigger: selector,
      triggerName: '',
      source: 'css',
      links,
    });
    const li = menu('#nav-services', [link('a'), link('b')]);
    const anchor = menu('#nav-services > a', [link('b'), link('a')]);
    const other = menu('#nav-about', [link('c')]);
    expect(uniqueMenus([li, anchor, other])).toEqual([li, other]);
  });
});
