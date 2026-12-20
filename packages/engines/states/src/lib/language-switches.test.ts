import {
  MIN_NEW_LETTERS,
  planSwitches,
  switchAction,
  switchedText,
  switchLabel,
  type LanguageTargetOf,
  type MenuControls,
} from './language-switches.js';
import type { SelectSwitchControl, SwitchControl } from './language-in-page.js';

/** A stand-in for engine-at's picker: a few language names, never the page's own language. */
const NAMES: Record<string, string> = {
  english: 'en',
  français: 'fr',
  deutsch: 'de',
  español: 'es',
};
const targetOf: LanguageTargetOf = (c, pageLang) => {
  const target = NAMES[c.name.toLowerCase()] ?? null;
  return target && target !== pageLang ? target : null;
};

const ctl = (selector: string, name: string): SwitchControl => ({
  selector,
  name,
  lang: '',
  hreflang: '',
});
const opt = (selector: string, index: number, name: string): SelectSwitchControl => ({
  ...ctl(selector, name),
  index,
});
const menu = (trigger: string, controls: SwitchControl[]): MenuControls => ({
  open: { type: 'click', selector: trigger },
  via: 'Language',
  controls,
});

describe('planSwitches', () => {
  it('tries language items in opened menus first, then select options', () => {
    const plans = planSwitches(
      [menu('#lang-toggle', [ctl('#lang-en', 'English'), ctl('#lang-fr', 'Français')])],
      [opt('#picker', 2, 'Deutsch')],
      'en',
      targetOf,
    );
    expect(plans).toEqual([
      {
        control: 'menu',
        open: { type: 'click', selector: '#lang-toggle' },
        choose: { type: 'click', selector: '#lang-fr' },
        selector: '#lang-fr',
        name: 'Français',
        target: 'fr',
        via: 'Language',
      },
      {
        control: 'select',
        choose: { type: 'select', selector: '#picker', index: 2 },
        selector: '#picker',
        name: 'Deutsch',
        target: 'de',
      },
    ]);
  });

  it('skips controls that name no other language, tries each language once, and stops at max', () => {
    const plans = planSwitches(
      [
        menu('#m1', [ctl('#a', 'Opening hours'), ctl('#b', 'Français')]),
        menu('#m2', [ctl('#c', 'Français')]),
      ],
      [
        opt('#s', 1, 'Français'),
        opt('#s', 2, 'Deutsch'),
        opt('#s', 3, 'Español'),
        opt('#s', 4, 'English'),
      ],
      'en',
      targetOf,
      2,
    );
    expect(plans.map((p) => `${p.selector}>${p.target}`)).toEqual(['#b>fr', '#s>de']);
  });

  it('returns nothing on a page with no language switcher', () => {
    expect(
      planSwitches([menu('#m', [ctl('#a', 'Account')])], [opt('#s', 1, 'Small')], 'en', targetOf),
    ).toEqual([]);
  });
});

describe('switchedText', () => {
  const FR = 'Notre boulangerie au bord de la rivière est ouverte tous les jours sauf le lundi.';

  it('returns the longest new text when enough text changed', () => {
    const before = [
      [1, 'Riverside Bakery'],
      [2, 'Our bakery by the river is open every day except Monday.'],
    ] as const;
    const after = [
      [1, 'La boulangerie'],
      [2, FR],
    ] as const;
    expect(switchedText(before, after)).toBe(FR);
  });

  it('counts text in new elements too (content replaced, not rewritten)', () => {
    expect(switchedText([[1, 'Riverside Bakery']], [[7, FR]])).toBe(FR);
  });

  it('returns null when the switch changed too little or nothing', () => {
    const before = [[1, 'Riverside Bakery']] as const;
    expect(switchedText(before, before)).toBeNull();
    expect(
      switchedText(before, [
        [1, 'Riverside Bakery'],
        [2, 'Saved'],
      ]),
    ).toBeNull();
    expect(MIN_NEW_LETTERS).toBe(20);
  });

  it('stays fast on a long adversarial text', () => {
    const start = performance.now();
    const long = `${'é!'.repeat(50_000)}a`;
    expect(switchedText([], [[1, long]])).toBe(long);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('switchAction and switchLabel', () => {
  const [inMenu, inSelect] = planSwitches(
    [menu('#lang-toggle', [ctl('#lang-fr', 'Français')])],
    [opt('#picker', 1, 'Deutsch')],
    'en',
    targetOf,
  );

  it('opens the menu, then chooses; or chooses the option', () => {
    expect(switchAction(inMenu!)).toEqual({
      type: 'sequence',
      steps: [
        { type: 'click', selector: '#lang-toggle' },
        { type: 'click', selector: '#lang-fr' },
      ],
    });
    expect(switchAction(inSelect!)).toEqual({ type: 'select', selector: '#picker', index: 1 });
  });

  it('describes the state for reports', () => {
    expect(switchLabel(inMenu!)).toBe(
      'Language switched by choosing "Français" in the menu opened by "Language"',
    );
    expect(switchLabel(inSelect!)).toBe(
      'Language switched by choosing "Deutsch" in a language picker',
    );
  });
});
