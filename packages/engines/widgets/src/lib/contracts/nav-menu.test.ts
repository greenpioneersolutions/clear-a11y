import type { Detection } from '../detect.js';
import { withNavMenus } from '../detect.js';
import { classifyNavMenus, NAV_MENU_CONTRACT, type RawNavMenu } from './nav-menu.js';

const raw = (over: Partial<RawNavMenu> = {}): RawNavMenu => ({
  trigger: '#products',
  submenu: '#products-menu',
  triggerVisible: true,
  submenuHidden: true,
  links: 3,
  ...over,
});

describe('classifyNavMenus', () => {
  it('keeps a shown trigger whose hidden submenu holds links', () => {
    expect(classifyNavMenus([raw()])).toEqual([
      { kind: 'nav-menu', selector: '#products', related: '#products-menu' },
    ]);
  });

  it('skips hidden triggers, submenus shown at load, single links and repeats', () => {
    expect(
      classifyNavMenus([
        raw({ triggerVisible: false }),
        raw({ trigger: '#a', submenuHidden: false }),
        raw({ trigger: '#b', links: 1 }),
        raw({ trigger: '#c' }),
        raw({ trigger: '#c' }),
      ]),
    ).toEqual([{ kind: 'nav-menu', selector: '#c', related: '#products-menu' }]);
  });
});

describe('withNavMenus', () => {
  const detection: Detection = {
    widgets: [
      { kind: 'disclosure', selector: '#products' },
      { kind: 'menu-button', selector: '#services' },
      { kind: 'disclosure', selector: '#faq' },
      { kind: 'tabs', selector: '#tabs' },
    ],
    orphanDialogs: [],
    probeButtons: [],
  };

  it('replaces the disclosure and menu-button entries of navigation triggers', () => {
    const nav = classifyNavMenus([raw(), raw({ trigger: '#services', submenu: '#s' })]);
    expect(withNavMenus(detection, nav).widgets.map((w) => `${w.kind} ${w.selector}`)).toEqual([
      'disclosure #faq',
      'tabs #tabs',
      'nav-menu #products',
      'nav-menu #services',
    ]);
  });

  it('leaves the detection alone without navigation menus', () => {
    expect(withNavMenus(detection, [])).toBe(detection);
  });
});

describe('NAV_MENU_CONTRACT', () => {
  it('names the rules it reports and links the APG disclosure pattern', () => {
    expect(NAV_MENU_CONTRACT.ruleIds).toEqual([
      'widgets/nav-menu-keyboard',
      'widgets/disclosure-keyboard',
    ]);
    expect(NAV_MENU_CONTRACT.apg).toBe('https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/');
  });
});
