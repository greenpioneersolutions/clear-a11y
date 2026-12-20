import { fixtureHarness } from '@clear-a11y/test-utils';
import { discoverStates, type LanguageTargetOf, type StateDescriptor } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const discover = async (path: string): Promise<StateDescriptor[]> =>
  discoverStates((await harness.open(path)).ctx);

/** Opens the page fresh, replays the state and checks that it verifies. */
const roundTrip = async (path: string, state: StateDescriptor): Promise<boolean> => {
  const fx = await harness.open(path);
  await state.open(fx.page);
  return state.verify(fx.page);
};

describe('discoverStates (integration)', () => {
  describe('time budget (ADR 0026)', () => {
    const reports = async (overrides: { budgetMs?: number; maxStates?: number }) => {
      const fx = await harness.open('states/ok.html');
      const seen: string[] = [];
      const states = await discoverStates(
        { ...fx.ctx, reportIncomplete: (r) => seen.push(r) },
        overrides,
      );
      return { seen, ids: states.map((s) => s.id) };
    };

    it('reports the page once when the deadline ends discovery', async () => {
      expect((await reports({ budgetMs: 1 })).seen).toEqual(['time-budget']);
    });

    it('does not report a discovery ended by maxStates (a count cap)', async () => {
      const { seen, ids } = await reports({ maxStates: 1 });
      expect(ids).toEqual(['dialog:open#settings-dialog']);
      expect(seen).toEqual([]);
    });

    it('does not report a discovery that tried everything', async () => {
      const { seen, ids } = await reports({});
      expect(ids).toEqual(['dialog:open#settings-dialog', 'form-empty#signup']);
      expect(seen).toEqual([]);
    });
  });

  it.each([
    ['states/modal-focus.html', ['dialog:open#settings-dialog']],
    ['states/ok.html', ['dialog:open#settings-dialog', 'form-empty#signup']],
    ['states/menu-hidden-link-no-name.html', ['menu:open#site-menu']],
    [
      'states/expanded-state-mismatch.html',
      ['accordion:open#acc-returns-panel', 'accordion:open#acc-delivery-panel'],
    ],
    ['widgets/tabs-no-arrow-keys.html', ['tab:open#panel-2', 'tab:open#panel-3']],
    ['states/tooltip-contrast.html', ['tooltip:open#ship-tip']],
    // A toggle button inside a heading is the accordion pattern.
    ['at/disclosure-no-state.html', ['accordion:open#faq-shipping-panel']],
    // Email filled with "not-an-email" changes which messages show: a separate state.
    ['states/form-errors.html', ['form-empty#signup', 'form-invalid#signup']],
    ['states/error-not-associated.html', ['form-empty#newsletter', 'form-invalid#newsletter']],
    [
      'states/destructive-button-ok.html',
      ['accordion:open#plan-details', 'disclosure:open#name-help'],
    ],
    ['blank.html', []],
  ] as const)('%s: finds %j, each replayable from a fresh page', async (path, ids) => {
    const states = await discover(path);
    expect(states.map((s) => s.id)).toEqual(ids);
    for (const state of states) {
      expect(await roundTrip(path, state), state.id).toBe(true);
    }
  });

  it('describes how each state was reached', async () => {
    const [dialog] = await discover('states/modal-focus.html');
    expect(dialog).toMatchObject({
      kind: 'dialog',
      trigger: '#open-settings',
      action: { type: 'click', selector: '#open-settings' },
      content: ['#backdrop'],
    });
    expect(dialog?.label).toContain('Open settings');
    const [tooltip] = await discover('states/tooltip-contrast.html');
    expect(tooltip).toMatchObject({ kind: 'tooltip', action: { type: 'hover' } });
    const forms = await discover('states/error-not-associated.html');
    expect(forms[1]?.action).toEqual({
      type: 'submit',
      form: '#newsletter',
      submit: '#newsletter > button',
      fill: { '#news-email': 'not-an-email', '#news-phone': '!' },
    });
  });

  it('verify is false on a page where the state is not open', async () => {
    const [dialog] = await discover('states/modal-focus.html');
    const fx = await harness.open('states/modal-focus.html');
    expect(await (dialog as StateDescriptor).verify(fx.page)).toBe(false);
  });

  it('respects maxStates', async () => {
    const fx = await harness.open('widgets/tabs-no-arrow-keys.html', {
      config: { states: { maxStates: 1 } },
    });
    expect((await discoverStates(fx.ctx)).map((s) => s.id)).toEqual(['tab:open#panel-2']);
  });

  describe('language switchers in menus and selects (#209)', () => {
    // The runner passes engine-at's picker; a stand-in keeps engines apart in this test.
    const NAMES: Record<string, string> = { english: 'en', français: 'fr' };
    const languageTarget: LanguageTargetOf = (c, pageLang) => {
      const target = NAMES[c.name.toLowerCase()] ?? null;
      return target && target !== pageLang ? target : null;
    };
    const withLanguages = async (path: string) =>
      discoverStates((await harness.open(path)).ctx, {}, { languageTarget });

    it('opens the language menu and chooses another language, as one replayable state', async () => {
      const path = 'at/page-language-switcher-menu.html';
      const states = await withLanguages(path);
      expect(states.map((s) => s.id)).toEqual(['disclosure:open#lang-list', 'language#fr']);
      const language = states[1]!;
      expect(language).toMatchObject({
        kind: 'language',
        trigger: '#lang-fr',
        action: {
          type: 'sequence',
          steps: [
            { type: 'click', selector: '#lang-toggle' },
            { type: 'click', selector: '#lang-fr' },
          ],
        },
        language: { target: 'fr', name: 'Français', control: 'menu' },
      });
      expect(await roundTrip(path, language)).toBe(true);
      // Not switched: the French text isn't there.
      const fx = await harness.open(path);
      expect(await language.verify(fx.page)).toBe(false);
    });

    it('chooses a language option in a select that rewrites the text in place', async () => {
      const path = 'at/page-language-switcher-select.html';
      const states = await withLanguages(path);
      expect(states.map((s) => s.id)).toEqual(['language#fr']);
      expect(states[0]).toMatchObject({
        kind: 'language',
        trigger: '#lang-picker',
        action: { type: 'select', selector: '#lang-picker', index: 1 },
        language: { target: 'fr', name: 'Français', control: 'select' },
      });
      expect(await roundTrip(path, states[0]!)).toBe(true);
    });

    it('records the state on the correct pattern too, so every engine sees the switched page', async () => {
      expect(
        (await withLanguages('at/page-language-switcher-select-ok.html')).map((s) => s.id),
      ).toEqual(['language#fr']);
    });

    it('tries nothing without a language picker from the caller, or on a page with no switcher', async () => {
      expect((await discover('at/page-language-switcher-select.html')).map((s) => s.id)).toEqual(
        [],
      );
      expect((await discover('at/page-language-switcher-menu.html')).map((s) => s.id)).toEqual([
        'disclosure:open#lang-list',
      ]);
      expect((await withLanguages('states/ok.html')).map((s) => s.id)).toEqual([
        'dialog:open#settings-dialog',
        'form-empty#signup',
      ]);
    });
  });

  it('only runs on the configured viewports', async () => {
    const fx = await harness.open('states/modal-focus.html', {
      config: { states: { viewports: ['mobile'] } },
    });
    expect(await discoverStates(fx.ctx)).toEqual([]);
  });
});
