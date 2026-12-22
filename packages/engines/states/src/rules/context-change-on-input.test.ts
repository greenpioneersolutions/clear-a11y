import {
  contextChangeOnInputRule,
  describeInputChange,
  detectContextChangeOnInput,
  findWarning,
  mayAnnounceChange,
  sentenceAround,
  type InputChangeObservation,
} from './context-change-on-input.js';

const obs = (over: Partial<InputChangeObservation> = {}): InputChangeObservation => ({
  submitted: [],
  navigations: [],
  windowsOpened: [],
  modalsOpened: [],
  focusMovedTo: null,
  visibleBefore: 40,
  visibleRemoved: 0,
  warned: false,
  ...over,
});

describe('states/context-change-on-input', () => {
  it('has rule metadata', () => {
    expect(contextChangeOnInputRule.id).toBe('states/context-change-on-input');
    expect(contextChangeOnInputRule.wcag).toEqual(['3.2.2']);
  });

  it('detects the barrier: choosing an option loads another page', () => {
    expect(detectContextChangeOnInput(obs({ navigations: ['http://x/?country=be'] }))).toEqual({
      kind: 'navigation',
      tier: 'likely',
      detail: 'http://x/?country=be',
    });
  });

  it('ranks a form submission first, then navigation, window, modal and focus', () => {
    expect(
      detectContextChangeOnInput(obs({ submitted: ['#f'], navigations: ['http://x/?a'] })),
    ).toMatchObject({ kind: 'form-submit', detail: '#f' });
    expect(detectContextChangeOnInput(obs({ windowsOpened: ['help.html'] }))).toMatchObject({
      kind: 'new-window',
    });
    expect(detectContextChangeOnInput(obs({ modalsOpened: ['#confirm'] }))).toMatchObject({
      kind: 'modal-opened',
    });
    expect(detectContextChangeOnInput(obs({ focusMovedTo: '#zip-2' }))).toMatchObject({
      kind: 'focus-moved',
      tier: 'likely',
    });
  });

  it('asks for review when nearby text may announce the behaviour', () => {
    expect(
      detectContextChangeOnInput(obs({ navigations: ['http://x/?a'], warned: true })),
    ).toMatchObject({ kind: 'navigation', tier: 'needs-review' });
  });

  it('asks for review when Enter on a suggestion in an editable combobox loads a page or submits', () => {
    expect(
      detectContextChangeOnInput(obs({ navigations: ['http://x/?q=a'], acceptedSuggestion: true })),
    ).toMatchObject({ kind: 'navigation', tier: 'needs-review' });
    expect(
      detectContextChangeOnInput(obs({ submitted: ['#search'], acceptedSuggestion: true })),
    ).toMatchObject({ kind: 'form-submit', tier: 'needs-review' });
    // Other changes after a suggestion stay likely: Enter doesn't explain a window or moved focus.
    expect(
      detectContextChangeOnInput(obs({ focusMovedTo: '#next', acceptedSuggestion: true })),
    ).toMatchObject({ kind: 'focus-moved', tier: 'likely' });
    // ...unless the combobox closed with it: Enter opened a result (a search or command palette),
    // like a link, and no setting persists in a control that is gone.
    expect(
      detectContextChangeOnInput(
        obs({ focusMovedTo: '#result-h', acceptedSuggestion: true, controlHidden: true }),
      ),
    ).toBeNull();
    expect(
      detectContextChangeOnInput(
        obs({
          visibleBefore: 50,
          visibleRemoved: 40,
          acceptedSuggestion: true,
          controlHidden: true,
        }),
      ),
    ).toBeNull();
    // A closed control doesn't excuse moved focus without Enter on a suggestion, or a page load.
    expect(
      detectContextChangeOnInput(obs({ focusMovedTo: '#next', controlHidden: true })),
    ).toMatchObject({ kind: 'focus-moved', tier: 'likely' });
    expect(
      detectContextChangeOnInput(
        obs({ navigations: ['http://x/?q=a'], acceptedSuggestion: true, controlHidden: true }),
      ),
    ).toMatchObject({ kind: 'navigation', tier: 'needs-review' });
    // A select-only combobox (no suggestion) that loads a page is likely, as a native select is.
    expect(detectContextChangeOnInput(obs({ navigations: ['http://x/?lang=nl'] }))).toMatchObject({
      tier: 'likely',
    });
  });

  it('asks for review when most of the page is replaced', () => {
    expect(detectContextChangeOnInput(obs({ visibleBefore: 50, visibleRemoved: 40 }))).toEqual({
      kind: 'content-replaced',
      tier: 'needs-review',
    });
    // Small pages and partial changes (a revealed or hidden section) are not reported.
    expect(detectContextChangeOnInput(obs({ visibleBefore: 10, visibleRemoved: 9 }))).toBeNull();
    expect(detectContextChangeOnInput(obs({ visibleBefore: 50, visibleRemoved: 12 }))).toBeNull();
  });

  it('does not flag the correct pattern: the value changes and nothing else happens', () => {
    expect(detectContextChangeOnInput(obs())).toBeNull();
  });

  it('recognises warning text', () => {
    expect(mayAnnounceChange('The page reloads when you choose a country.')).toBe(true);
    expect(mayAnnounceChange('Results update automatically')).toBe(true);
    expect(mayAnnounceChange('Opens in a new window')).toBe(true);
    expect(mayAnnounceChange('Country')).toBe(false);
    expect(mayAnnounceChange('Choose a country, then press Go to see its stores.')).toBe(false);
  });

  it('describes each kind', () => {
    expect(describeInputChange({ kind: 'navigation', tier: 'likely', detail: 'u' })).toBe(
      'loads another page (u)',
    );
    expect(describeInputChange({ kind: 'content-replaced', tier: 'needs-review' })).toBe(
      'replaces most of the page',
    );
  });

  describe('findWarning (G13: advance notice)', () => {
    it('counts text before the control in reading order, and quotes the sentence', () => {
      expect(
        findWarning([
          { source: 'label', text: 'Sort by' },
          {
            source: 'before',
            text: 'Find a store. The page reloads when you choose a country. Country',
          },
          { source: 'after', text: 'Stores in Belgium' },
        ]),
      ).toEqual({
        warned: true,
        text: 'The page reloads when you choose a country.',
        source: 'before',
        after: null,
      });
    });

    it('counts the label, description and legend wherever they sit', () => {
      expect(
        findWarning([
          { source: 'label', text: 'Language (opens the page in that language right away)' },
        ]),
      ).toMatchObject({ warned: true, source: 'label' });
      expect(
        findWarning([{ source: 'description', text: 'Results update automatically.' }]),
      ).toMatchObject({
        warned: true,
        source: 'description',
        text: 'Results update automatically.',
      });
      expect(
        findWarning([{ source: 'legend', text: 'Delivery (choosing one opens a new window)' }]),
      ).toMatchObject({ warned: true, source: 'legend' });
    });

    it('prefers the label over text before the control', () => {
      expect(
        findWarning([
          { source: 'before', text: 'Prices update automatically.' },
          { source: 'label', text: 'Currency: changes reload the page' },
        ]),
      ).toMatchObject({ source: 'label' });
    });

    it('does not count text after the control as advance notice', () => {
      expect(
        findWarning([
          { source: 'label', text: 'Sort order' },
          { source: 'after', text: 'Sort order. The page reloads when you choose an order.' },
        ]),
      ).toEqual({
        warned: false,
        text: null,
        source: null,
        after: 'The page reloads when you choose an order.',
      });
    });

    it('finds no warning in ordinary text', () => {
      expect(
        findWarning([
          { source: 'label', text: 'Country' },
          { source: 'before', text: 'Choose a country, then press Go to see its stores.' },
        ]),
      ).toEqual({ warned: false, text: null, source: null, after: null });
      expect(findWarning([])).toEqual({ warned: false, text: null, source: null, after: null });
    });

    it('stays fast and bounded on long adversarial text', () => {
      const long = `${'a '.repeat(50_000)}${'when you '.repeat(5_000)}`;
      const started = Date.now();
      const result = findWarning([{ source: 'before', text: long }]);
      expect(Date.now() - started).toBeLessThan(500);
      expect(result.warned).toBe(false);
      const hit = findWarning([
        {
          source: 'before',
          text: `${'x'.repeat(1_000)} opens in a new window ${'y'.repeat(1_000)}`,
        },
      ]);
      expect(hit.warned).toBe(true);
      expect((hit.text ?? '').length).toBeLessThanOrEqual(230);
    });
  });

  describe('sentenceAround', () => {
    it('cuts at sentence ends and keeps the full stop', () => {
      const text = 'One. Two loads a page. Three.';
      const at = text.indexOf('loads');
      expect(sentenceAround(text, at, at + 5)).toBe('Two loads a page.');
    });

    it('cuts at a part separator and at most 100 characters each side', () => {
      expect(sentenceAround('Label | refreshes the list | more', 8, 17)).toBe('refreshes the list');
      const long = `${'b'.repeat(300)} reloads ${'c'.repeat(300)}`;
      const at = long.indexOf('reloads');
      const out = sentenceAround(long, at, at + 7);
      expect(out.length).toBeLessThanOrEqual(208);
      expect(out).toContain('reloads');
    });
  });
});
