import {
  contextChangeOnInputRule,
  describeInputChange,
  detectContextChangeOnInput,
  findWarning,
  isWarningSentence,
  mayAnnounceChange,
  sentenceAround,
  warningIn,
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
    expect(mayAnnounceChange('Exchange rates update automatically every hour.')).toBe(false);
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

    it('stays bounded on long adversarial text (no ReDoS)', () => {
      const long = `${'a '.repeat(50_000)}${'when you '.repeat(5_000)}`;
      expect(findWarning([{ source: 'before', text: long }]).warned).toBe(false);
      // Near-misses for every pattern, repeated with no sentence end: each regex must stay linear.
      const nearMiss = 'not every 1 you choosing reload open new '.repeat(5_000);
      expect(isWarningSentence(nearMiss, true)).toBe(false);
      expect(warningIn(nearMiss, true)).toBeNull();
      expect(warningIn(`${nearMiss}. The page reloads when you choose.`, false)).not.toBeNull();
      expect(findWarning([{ source: 'description', text: nearMiss }]).warned).toBe(false);
      const hit = findWarning([
        {
          source: 'description',
          text: `${'x'.repeat(1_000)} opens in a new window ${'y'.repeat(1_000)}`,
        },
      ]);
      expect(hit.warned).toBe(true);
      expect((hit.text ?? '').length).toBeLessThanOrEqual(230);
    });

    it('does not count coincidental wording near the control (#458)', () => {
      // A warning word about something else: no one changing a control, and timing on a clock.
      expect(
        findWarning([
          { source: 'label', text: 'Currency' },
          { source: 'before', text: 'Exchange rates update automatically every hour. Currency' },
        ]),
      ).toEqual({ warned: false, text: null, source: null, after: null });
      // An icon on a link before the control is about the link.
      expect(
        findWarning([
          { source: 'before', text: 'Read the delivery terms opens in a new tab . Gift wrap' },
        ]).warned,
      ).toBe(false);
      // A sentence that says the change does not happen is the opposite of a warning.
      expect(
        findWarning([
          {
            source: 'before',
            text: 'Changing your delivery options does not reload the page. Add gift wrap',
          },
        ]).warned,
      ).toBe(false);
    });

    it('counts a real warning near the control: a change of context and someone changing a control', () => {
      expect(
        findWarning([
          { source: 'label', text: 'Country' },
          { source: 'before', text: 'Choosing a country reloads the page. Country' },
        ]),
      ).toEqual({
        warned: true,
        text: 'Choosing a country reloads the page.',
        source: 'before',
        after: null,
      });
      expect(
        findWarning([{ source: 'before', text: 'Filters apply as soon as you choose one.' }])
          .warned,
      ).toBe(true);
    });

    it('counts text before the control only when it is near it', () => {
      const far = `Choosing a store reloads the page. ${'Opening hours and addresses of every store. '.repeat(8)}Size`;
      expect(far.length).toBeGreaterThan(300);
      expect(findWarning([{ source: 'before', text: far }]).warned).toBe(false);
      const near = `${'Opening hours and addresses of every store. '.repeat(8)}Choosing a store reloads the page. Store`;
      expect(findWarning([{ source: 'before', text: near }])).toMatchObject({
        warned: true,
        text: 'Choosing a store reloads the page.',
      });
    });

    it('counts a label icon name and a short hint tied to the control without trigger words', () => {
      expect(
        findWarning([{ source: 'label', text: 'Show the store map opens in a new window' }]),
      ).toMatchObject({ warned: true, source: 'label' });
      expect(
        findWarning([{ source: 'description', text: 'Reloads the page with your results.' }]),
      ).toMatchObject({ warned: true, source: 'description' });
      // Tied to the control, but timing on a clock is still not about input.
      expect(
        findWarning([{ source: 'label', text: 'Rates (update automatically every hour)' }]).warned,
      ).toBe(false);
    });
  });

  describe('isWarningSentence', () => {
    it('needs a change of context or "right away"', () => {
      expect(isWarningSentence('When you choose a country, prices include VAT.', false)).toBe(
        false,
      );
      expect(isWarningSentence('Opening hours', true)).toBe(false);
      expect(isWarningSentence('Send me product updates', true)).toBe(false);
      expect(isWarningSentence('Refresh rate', true)).toBe(false);
      expect(isWarningSentence('Go to section', true)).toBe(false);
    });

    it('needs someone changing a control in text that only sits near it', () => {
      expect(isWarningSentence('The weather map reloads every ten minutes.', false)).toBe(false);
      expect(isWarningSentence('The page reloads with the store you choose.', false)).toBe(true);
      expect(isWarningSentence('Selecting a date loads that day.', false)).toBe(true);
      expect(isWarningSentence('Results update automatically.', false)).toBe(false);
      expect(isWarningSentence('Results update automatically.', true)).toBe(true);
    });

    it('never counts a sentence that says the change does not happen', () => {
      expect(isWarningSentence("Choosing a size doesn't reload the page.", true)).toBe(false);
      expect(isWarningSentence('Nothing happens until you press Go.', true)).toBe(false);
      expect(isWarningSentence('The page will not open a new window.', true)).toBe(false);
      expect(
        isWarningSentence('The page reloads when you choose a store; your basket is kept.', false),
      ).toBe(true);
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
