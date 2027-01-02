import {
  parityKeys,
  parityMessage,
  parityQuestion,
  parityTally,
  parityVerdict,
  pointerOnlyStateRule,
  type EntryRole,
  type ParityFacts,
  type ParityMessageInput,
} from './pointer-only-state.js';

const facts = (over: Partial<ParityFacts> = {}): ParityFacts => ({
  kind: 'menu',
  missing: false,
  shownAtRest: false,
  widget: false,
  entry: 'self',
  shownOnFocus: false,
  keysTried: ['Enter', 'Space'],
  keysSkipped: [],
  openedBy: null,
  changedBy: null,
  walk: 'not-run',
  ...over,
});

const role = (over: Partial<EntryRole> = {}): EntryRole => ({
  tag: 'button',
  role: '',
  type: 'button',
  haspopup: false,
  navigates: false,
  submits: false,
  unsafe: false,
  ...over,
});

describe('keyboard/pointer-only-state', () => {
  it('has rule metadata', () => {
    expect(pointerOnlyStateRule.id).toBe('keyboard/pointer-only-state');
    expect(pointerOnlyStateRule.wcag).toEqual(['2.1.1']);
    expect(pointerOnlyStateRule.tier).toBe('likely');
  });

  describe('parityKeys', () => {
    it('presses Enter and Space on buttons and other focusable elements', () => {
      expect(parityKeys(role())).toEqual({ keys: ['Enter', 'Space'], skipped: [] });
      expect(parityKeys(role({ tag: 'div', type: '' }))).toEqual({
        keys: ['Enter', 'Space'],
        skipped: [],
      });
      expect(parityKeys(role({ tag: 'summary', type: '' })).keys).toEqual(['Enter', 'Space']);
    });

    it('presses Enter only on links', () => {
      expect(parityKeys(role({ tag: 'a', type: '' })).keys).toEqual(['Enter']);
      expect(parityKeys(role({ tag: 'span', role: 'link', type: '' })).keys).toEqual(['Enter']);
    });

    it('presses Space only on checkboxes and radios', () => {
      expect(parityKeys(role({ tag: 'input', type: 'checkbox' })).keys).toEqual(['Space']);
      expect(parityKeys(role({ tag: 'input', type: 'radio' })).keys).toEqual(['Space']);
    });

    it('adds Down Arrow when the entry says it opens a popup', () => {
      expect(parityKeys(role({ haspopup: true })).keys).toEqual(['Enter', 'Space', 'ArrowDown']);
    });

    it('never presses Enter on a link to another page, and says so', () => {
      expect(parityKeys(role({ tag: 'a', type: '', navigates: true }))).toEqual({
        keys: [],
        skipped: ['Enter'],
      });
      expect(parityKeys(role({ tag: 'a', type: '', navigates: true, haspopup: true }))).toEqual({
        keys: ['ArrowDown'],
        skipped: ['Enter'],
      });
    });

    it('never presses anything on submit buttons or unsafe names', () => {
      expect(parityKeys(role({ submits: true, haspopup: true }))).toEqual({
        keys: [],
        skipped: ['Enter', 'Space'],
      });
      expect(parityKeys(role({ unsafe: true }))).toEqual({
        keys: [],
        skipped: ['Enter', 'Space'],
      });
    });
  });

  describe('parityVerdict', () => {
    it('is likely, and proven, when the trigger takes focus and every standard key did nothing', () => {
      expect(parityVerdict(facts())).toEqual({
        outcome: 'pointer-only',
        tier: 'likely',
        reason: 'keys-no-effect',
        proven: true,
      });
    });

    it('never reports a violation, whatever the facts (ships at likely until measured)', () => {
      const cases: Partial<ParityFacts>[] = [
        {},
        { entry: 'none', keysTried: [], walk: 'complete' },
        { entry: 'none', keysTried: [], walk: 'capped' },
        { entry: 'ancestor' },
        { changedBy: 'Enter' },
      ];
      for (const c of cases)
        expect(parityVerdict(facts(c))).not.toMatchObject({ tier: 'violation' });
    });

    it('is likely when a standard key could not be pressed safely', () => {
      expect(parityVerdict(facts({ keysTried: ['ArrowDown'], keysSkipped: ['Enter'] }))).toEqual({
        outcome: 'pointer-only',
        tier: 'likely',
        reason: 'keys-no-effect',
        proven: false,
      });
    });

    it('is likely when the keyboard path was a guess', () => {
      for (const entry of ['ancestor', 'descendant', 'label-control', 'alternative'] as const) {
        expect(parityVerdict(facts({ entry }))).toMatchObject({ tier: 'likely', proven: false });
      }
    });

    it('is likely, and proven, when nothing takes focus and a complete Tab walk never showed it', () => {
      expect(parityVerdict(facts({ entry: 'none', keysTried: [], walk: 'complete' }))).toEqual({
        outcome: 'pointer-only',
        tier: 'likely',
        reason: 'not-focusable',
        proven: true,
      });
    });

    it('is likely when nothing takes focus but the Tab walk stopped early', () => {
      expect(parityVerdict(facts({ entry: 'none', keysTried: [], walk: 'capped' }))).toEqual({
        outcome: 'pointer-only',
        tier: 'likely',
        reason: 'not-focusable',
        proven: false,
      });
    });

    it('counts a state a Tab stop showed as reached', () => {
      expect(parityVerdict(facts({ entry: 'none', keysTried: [], walk: 'revealed' }))).toEqual({
        outcome: 'reached',
        via: 'tab',
      });
    });

    it('counts a state a key or focus opened as reached', () => {
      expect(parityVerdict(facts({ openedBy: 'Space' }))).toEqual({
        outcome: 'reached',
        via: 'Space',
      });
      expect(parityVerdict(facts({ shownOnFocus: true, keysTried: [] }))).toEqual({
        outcome: 'reached',
        via: 'focus',
      });
    });

    it('counts content already showing as reached', () => {
      expect(parityVerdict(facts({ shownAtRest: true }))).toEqual({
        outcome: 'reached',
        via: 'shown',
      });
    });

    it('asks a person when a key changed the page but not into the same state', () => {
      expect(parityVerdict(facts({ changedBy: 'Enter' }))).toEqual({
        outcome: 'pointer-only',
        tier: 'needs-review',
        reason: 'partial',
        proven: false,
      });
    });

    it('asks a person about tooltips, whatever the keyboard path', () => {
      expect(parityVerdict(facts({ kind: 'tooltip' }))).toMatchObject({ tier: 'needs-review' });
      expect(
        parityVerdict(facts({ kind: 'tooltip', entry: 'none', keysTried: [], walk: 'complete' })),
      ).toMatchObject({ tier: 'needs-review' });
    });

    it("leaves widgets' contracts, unsafe keys and missing triggers unjudged", () => {
      expect(parityVerdict(facts({ widget: true }))).toEqual({
        outcome: 'unjudged',
        reason: 'widget',
      });
      expect(parityVerdict(facts({ keysTried: [], keysSkipped: ['Enter', 'Space'] }))).toEqual({
        outcome: 'unjudged',
        reason: 'unsafe',
      });
      expect(parityVerdict(facts({ missing: true }))).toEqual({
        outcome: 'unjudged',
        reason: 'missing',
      });
    });

    describe('paths several steps deep (#193)', () => {
      it('leaves a path unjudged when a Tab stop only showed the next step', () => {
        expect(
          parityVerdict(facts({ entry: 'none', keysTried: [], walk: 'revealed', lastStep: false })),
        ).toEqual({ outcome: 'unjudged', reason: 'path-unfinished' });
      });

      it('is likely, never proven, when a later step has no way in and no walk ran', () => {
        expect(
          parityVerdict(facts({ entry: 'none', keysTried: [], walk: 'not-run', lastStep: true })),
        ).toEqual({
          outcome: 'pointer-only',
          tier: 'likely',
          reason: 'not-focusable',
          proven: false,
        });
      });

      it('is likely when an earlier step takes focus and its keys do nothing', () => {
        expect(parityVerdict(facts({ lastStep: false }))).toEqual({
          outcome: 'pointer-only',
          tier: 'likely',
          reason: 'keys-no-effect',
          proven: true,
        });
      });

      it('asks a person when a key changed the page but did not show the next step', () => {
        expect(parityVerdict(facts({ lastStep: false, changedBy: 'Enter' }))).toMatchObject({
          tier: 'needs-review',
          reason: 'partial',
        });
      });

      it('never reports a violation for a path', () => {
        for (const f of [
          facts({ lastStep: false }),
          facts({ lastStep: false, entry: 'none', keysTried: [], walk: 'complete' }),
          facts({ lastStep: true, entry: 'none', keysTried: [], walk: 'complete' }),
        ]) {
          const v = parityVerdict(f);
          expect(v.outcome === 'pointer-only' && v.tier).not.toBe('violation');
        }
      });
    });
  });

  it('tallies "N of M" for the page', () => {
    expect(
      parityTally([
        { outcome: 'reached', via: 'Enter' },
        { outcome: 'reached', via: 'focus' },
        { outcome: 'pointer-only', tier: 'likely', reason: 'not-focusable', proven: true },
        { outcome: 'unjudged', reason: 'widget' },
      ]),
    ).toEqual({ checked: 4, reached: 2, pointerOnly: 1, unjudged: 1 });
    expect(parityTally([])).toEqual({ checked: 0, reached: 0, pointerOnly: 0, unjudged: 0 });
  });

  describe('messages', () => {
    const input = (over: Partial<ParityMessageInput> = {}): ParityMessageInput => ({
      kind: 'menu',
      pointer: 'click',
      triggerName: 'Account',
      trigger: '#account-toggle',
      reason: 'not-focusable',
      entry: 'none',
      keysTried: [],
      changedBy: null,
      ...over,
    });

    it('says what the pointer opens and why the keyboard cannot', () => {
      expect(parityMessage(input())).toBe(
        `Clicking "Account" opens a menu, but the keyboard can't open it: "Account" can't take keyboard focus, nothing around or inside it can, and no other control on the page opens it. Keyboard-only, switch and voice control users never get to what it shows.`,
      );
      expect(
        parityMessage(
          input({ reason: 'keys-no-effect', entry: 'self', keysTried: ['Enter', 'Space'] }),
        ),
      ).toContain('"Account" takes focus, but Enter and Space on it don\'t open it');
      expect(parityMessage(input({ pointer: 'hover', triggerName: '' }))).toMatch(
        /^Resting the pointer on #account-toggle opens a menu/,
      );
    });

    it('names the steps before the one the keyboard got stuck on', () => {
      const path = {
        earlier: [{ pointer: 'click' as const, who: '"Returns"' }],
        step: 2,
        steps: 2,
      };
      expect(parityMessage(input({ triggerName: 'Return options', path }))).toBe(
        `After clicking "Returns", clicking "Return options" opens a menu, but the keyboard can't open it: "Return options" can't take keyboard focus, nothing around or inside it can, and no other control on the page opens it. Keyboard-only, switch and voice control users never get to what it shows.`,
      );
    });

    it('says which step of the path the keyboard got stuck on, when it is not the last', () => {
      const path = { earlier: [], step: 1, steps: 3 };
      expect(parityMessage(input({ triggerName: 'Returns', path }))).toMatch(
        /^Clicking "Returns" is step 1 of 3 a mouse takes to open a menu, but the keyboard can't open it/,
      );
    });

    it('reads a one-step path like a state with no path', () => {
      const path = { earlier: [], step: 1, steps: 1 };
      expect(parityMessage(input({ path }))).toBe(parityMessage(input()));
    });

    it('ends every question with the question mark', () => {
      for (const reason of ['partial', 'keys-no-effect', 'not-focusable'] as const) {
        const q = parityQuestion(input({ reason, kind: 'tooltip', changedBy: 'Enter' }));
        expect(q.endsWith('?')).toBe(true);
        const deep = parityQuestion(
          input({
            reason,
            kind: 'tooltip',
            changedBy: 'Enter',
            path: { earlier: [{ pointer: 'hover', who: '#nav' }], step: 2, steps: 2 },
          }),
        );
        expect(deep.endsWith('?')).toBe(true);
      }
    });
  });
});
