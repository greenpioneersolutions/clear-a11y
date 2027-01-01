import {
  evaluateNavMenu,
  navMenuKeyboardRule,
  type NavMenuObservation,
  type NavWalk,
} from './nav-menu-keyboard.js';

const links = [
  { selector: '#a', tabbable: true },
  { selector: '#b', tabbable: true },
  { selector: '#c', tabbable: true },
];

const walk = (reached: string[], extra: Partial<NavWalk> = {}): NavWalk => ({
  key: 'Tab',
  steps: [{ key: 'start', focused: '#t' }, ...reached.map((s) => ({ key: 'Tab', focused: s }))],
  reached,
  closedEarly: false,
  ...extra,
});

const obs = (over: Partial<NavMenuObservation> = {}): NavMenuObservation => ({
  trigger: '#t',
  submenu: '#sub',
  opened: 'Enter',
  links,
  walks: [walk(['#a', '#b', '#c'])],
  escape: { closed: true, focus: 'trigger' },
  ...over,
});

describe('widgets/nav-menu-keyboard', () => {
  it('has rule metadata', () => {
    expect(navMenuKeyboardRule.id).toBe('widgets/nav-menu-keyboard');
    expect(navMenuKeyboardRule.wcag).toEqual(['2.1.1', '2.4.3']);
  });

  it('accepts the APG disclosure navigation menu', () => {
    expect(evaluateNavMenu(obs())).toEqual([]);
  });

  it('accepts links reached with Down Arrow when Tab skips them', () => {
    const arrow = walk(['#a', '#b', '#c'], { key: 'ArrowDown' });
    expect(evaluateNavMenu(obs({ walks: [walk([]), arrow] }))).toEqual([]);
  });

  it('leaves submenus only the mouse opens to other rules', () => {
    expect(evaluateNavMenu(obs({ opened: null, walks: [], escape: null }))).toEqual([]);
  });

  it('reports links out of the Tab sequence that no key reaches', () => {
    const untabbable = links.map((l) => ({ ...l, tabbable: false }));
    const [p] = evaluateNavMenu(obs({ links: untabbable, walks: [walk([])], escape: null }));
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#t' });
    expect(p!.message).toContain('none of its links');
  });

  it('reports a submenu that closes before focus reaches its links', () => {
    const [p] = evaluateNavMenu(
      obs({
        walks: [walk(['#a'], { closedEarly: true })],
        escape: { closed: true, focus: 'trigger' },
      }),
    );
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
    expect(p!.message).toContain('closes again');
    expect(p!.data?.['missing']).toEqual(['#b', '#c']);
  });

  it('does not count a submenu that closes on Down Arrow as blocking Tab', () => {
    const arrow = walk([], { key: 'ArrowDown', closedEarly: true });
    const [p] = evaluateNavMenu(obs({ walks: [walk(['#a', '#b']), arrow] }));
    expect(p).toMatchObject({ tier: 'likely' });
  });

  it('is only likely when tabbable links stay open but come later than the walk', () => {
    const [p] = evaluateNavMenu(obs({ walks: [walk(['#a', '#b'])] }));
    expect(p).toMatchObject({ tier: 'likely', wcag: ['2.1.1'] });
  });

  it('says how a menu that opens on focus was opened', () => {
    const untabbable = links.map((l) => ({ ...l, tabbable: false }));
    const [p] = evaluateNavMenu(
      obs({ opened: 'focus', links: untabbable, walks: [walk([])], escape: null }),
    );
    expect(p!.message).toContain('when it takes focus');
  });

  it('leaves Escape that does nothing to keyboard/escape-does-not-close', () => {
    expect(evaluateNavMenu(obs({ escape: { closed: false, focus: 'other' } }))).toEqual([]);
  });

  it('reports focus dropped on the page or a hidden link after Escape', () => {
    for (const focus of ['body', 'hidden'] as const) {
      const [p] = evaluateNavMenu(obs({ escape: { closed: true, focus } }));
      expect(p).toMatchObject({ tier: 'likely', wcag: ['2.4.3'] });
    }
  });

  it('accepts Escape that moves focus to another visible control', () => {
    expect(evaluateNavMenu(obs({ escape: { closed: true, focus: 'other' } }))).toEqual([]);
  });
});
