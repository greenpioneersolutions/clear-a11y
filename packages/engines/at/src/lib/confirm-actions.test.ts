import type { Finding } from '@clear-a11y/core';
import { errorNotAnnouncedRule } from '../rules/error-not-announced.js';
import { expandedStateMissingRule } from '../rules/expanded-state-missing.js';
import { stateMissingRule } from '../rules/state-missing.js';
import { statusMessageNotAnnouncedRule } from '../rules/status-message-not-announced.js';
import { toggleStateMissingRule } from '../rules/toggle-state-missing.js';
import { toggleStateNotUpdatedRule } from '../rules/toggle-state-not-updated.js';
import { headingOutlineRule } from '../rules/heading-outline.js';
import {
  applyReaderVerdict,
  confirmByActions,
  contradictionQuestion,
  judgeReaderTranscript,
  MAX_MESSAGE_DELAY_MS,
  MAX_READER_ACTIONS,
  messageWords,
  planReaderActions,
  readerPlan,
  saidState,
  type ReaderPlan,
  type ReaderTranscript,
} from './confirm-actions.js';
import { atFinding } from './findings.js';

const ctx = {
  url: 'http://x/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};

const status = (data: Record<string, unknown> = {}, selector = '#cart-status') =>
  atFinding(ctx, statusMessageNotAnnouncedRule, {
    selector,
    confidence: 0.8,
    message: 'Pressing "Add to cart" shows "Added to cart" silently.',
    evidence: {
      announcement: '(nothing announced)',
      data: { trigger: '#add', action: 'press', text: 'Added to cart', ...data },
    },
  });

const error = (data: Record<string, unknown> = {}) =>
  atFinding(ctx, errorNotAnnouncedRule, {
    selector: '#email-error',
    confidence: 0.8,
    message: 'Submitting shows "Enter your email address" silently.',
    evidence: { data: { trigger: '#signup-submit', text: 'Enter your email address', ...data } },
  });

const expanded = () =>
  atFinding(ctx, expandedStateMissingRule, {
    selector: '#faq-1',
    role: 'button',
    name: 'Delivery times',
    confidence: 0.9,
    message: 'The "Delivery times" button shows and hides #faq-1-answer, but has no aria-expanded.',
    evidence: { axTree: 'button "Delivery times" (focusable) — no expanded state' },
  });

const pressedMissing = () =>
  atFinding(ctx, toggleStateMissingRule, {
    selector: '#fav',
    role: 'button',
    name: 'Favourite',
    confidence: 0.75,
    message: 'The "Favourite" button switches its look on and off, but has no aria-pressed.',
  });

/** `implicitSelection`: no tab carries aria-selected, so Chrome guesses the focused one. */
const tabs = (implicitSelection?: boolean) =>
  atFinding(ctx, stateMissingRule, {
    selector: '#plans',
    role: 'tablist',
    confidence: 0.9,
    message: 'None of the 3 tabs in this tablist has aria-selected="true".',
    ...(implicitSelection === undefined
      ? {}
      : { evidence: { data: { missing: 'aria-selected', implicitSelection } } }),
  });

const stale = (role: string, attribute: string, values: (string | null)[], press = 1) =>
  atFinding(ctx, toggleStateNotUpdatedRule, {
    selector: '#t',
    role,
    name: 'Bold',
    confidence: 0.9,
    message: 'The "Bold" toggle changes how it looks when pressed, but its state stays.',
    evidence: { data: { attribute, values, press } },
  });

const t = (focus: string[], after: string[] = []): ReaderTranscript => ({ focus, after });
const plan = (f: Finding) => readerPlan(f)!;

describe('which findings the real reader checks by pressing', () => {
  it('plans a press of the control for state and status findings', () => {
    expect(readerPlan(status())).toEqual({
      check: 'status',
      focus: '#add',
      presses: 1,
      message: 'Added to cart',
    });
    expect(readerPlan(error())).toMatchObject({ check: 'status', focus: '#signup-submit' });
    expect(readerPlan(expanded())).toMatchObject({
      check: 'expanded',
      focus: '#faq-1',
      presses: 1,
      name: 'Delivery times',
    });
    expect(readerPlan(pressedMissing())).toMatchObject({ check: 'pressed', presses: 1 });
    // A tablist isn't focusable: the reader goes to its first tab and only listens.
    expect(readerPlan(tabs())).toMatchObject({
      check: 'selected',
      focus: '#plans [role=tab]',
      presses: 0,
    });
    expect(readerPlan(stale('switch', 'aria-checked', ['false', 'true', 'true'], 2))).toMatchObject(
      {
        check: 'toggle-state',
        presses: 2,
        attribute: 'aria-checked',
        role: 'switch',
        stale: 'true',
      },
    );
  });

  it('leaves out a message that came after the reader has answered its press', () => {
    expect(readerPlan(status({ shownAtMs: 400 }))).toBeDefined();
    expect(readerPlan(status({ shownAtMs: MAX_MESSAGE_DELAY_MS }))).toBeDefined();
    expect(readerPlan(status({ shownAtMs: 2200 }))).toBeUndefined();
    expect(readerPlan(status({ shownAtMs: 'soon' }))).toBeDefined();
  });

  it('leaves out what a press cannot bring back', () => {
    // Shown by typing or a change, not a press.
    expect(readerPlan(status({ action: 'input' }))).toBeUndefined();
    // No control to press (a state replay), or no words to listen for.
    expect(readerPlan(error({ trigger: undefined }))).toBeUndefined();
    expect(readerPlan(status({ text: '✓' }))).toBeUndefined();
    // Found in another state: the reader reloads the page, which loses the state.
    expect(readerPlan({ ...expanded(), page: { ...expanded().page, state: 'menu-open' } })).toBe(
      undefined,
    );
    // Already confirmed, and rules the real reader doesn't check this way.
    expect(readerPlan(status({ confirmedBy: 'voiceover' }))).toBeUndefined();
    expect(
      readerPlan(
        atFinding(ctx, headingOutlineRule, {
          selector: 'h3',
          confidence: 0.6,
          message: 'x',
          question: 'Is it a heading?',
        }),
      ),
    ).toBeUndefined();
    // A toggle finding without the values it kept.
    expect(readerPlan(stale('button', 'aria-pressed', ['false'], 1))).toBeUndefined();
    expect(readerPlan(stale('button', 'aria-hidden', ['false', 'false'], 1))).toBeUndefined();
  });

  it('presses each control once for all its findings, and at most a few controls', () => {
    const findings = [
      status(),
      status({ text: '1 item in your basket' }, '#count'),
      expanded(),
      tabs(),
    ];
    const actions = planReaderActions(findings);
    expect(actions[0]!.messages).toEqual(['Added to cart', '1 item in your basket']);
    expect(actions[1]!.messages).toEqual([]);
    expect(actions.map((a) => [a.focus, a.findings.map((f) => f.index)])).toEqual([
      ['#add', [0, 1]],
      ['#faq-1', [2]],
      ['#plans [role=tab]', [3]],
    ]);
    const many = Array.from({ length: 20 }, (_, i) =>
      atFinding(ctx, expandedStateMissingRule, {
        selector: `#b${i}`,
        confidence: 0.9,
        message: 'x',
      }),
    );
    expect(planReaderActions(many)).toHaveLength(MAX_READER_ACTIONS);
    expect(planReaderActions(many, 2)).toHaveLength(2);
  });
});

describe('what the real reader said, against the finding', () => {
  it('status: silence after the press confirms, the message said contradicts', () => {
    const p = plan(status());
    // The reader answered its own press (it read the button again) and said nothing of the basket.
    expect(judgeReaderTranscript(p, t(['Add to cart, button'], ['Add to cart, button']))).toBe(
      'confirmed',
    );
    // Nothing at all was heard after the press: VoiceOver's log stays empty after a press even on
    // the correct pattern, so this silence proves nothing.
    expect(judgeReaderTranscript(p, t(['Add to cart, button'], []))).toBe('inconclusive');
    // NVDA read the message after all (it came through another route).
    expect(judgeReaderTranscript(p, t(['Add to cart  button'], ['Added to cart!']))).toBe(
      'contradicted',
    );
    // The reader said nothing at all: it may never have been on the page.
    expect(judgeReaderTranscript(p, t([], []))).toBe('inconclusive');
    expect(judgeReaderTranscript(p, t(['  '], []))).toBe('inconclusive');
  });

  it('is inconclusive when the press missed the control or the message did not come back', () => {
    const p = plan(status());
    const quiet = t(['Add to cart, button'], ['Add to cart, button']);
    expect(judgeReaderTranscript(p, { ...quiet, pressed: false })).toBe('inconclusive');
    expect(judgeReaderTranscript(p, { ...quiet, pressed: true, shown: [] })).toBe('inconclusive');
    expect(judgeReaderTranscript(p, { ...quiet, pressed: true, shown: ['Added to cart'] })).toBe(
      'confirmed',
    );
    // Saying the message still contradicts, whatever the page shows now.
    expect(
      judgeReaderTranscript(p, { ...t(['Add to cart, button'], ['Added to cart']), shown: [] }),
    ).toBe('contradicted');
    // A focus-only check has no press to miss.
    expect(judgeReaderTranscript(plan(tabs()), { ...t(['Monthly, tab']), pressed: false })).toBe(
      'confirmed',
    );
    expect(
      judgeReaderTranscript(plan(expanded()), { ...t(['Delivery times, button']), pressed: false }),
    ).toBe('inconclusive');
  });

  it('status: matches whole words of long messages, not parts of words', () => {
    const p = plan(
      error({ text: 'Enter your email address, for example name@example.com, so we can reply' }),
    );
    expect(messageWords(p.message!)).toHaveLength(12);
    expect(
      judgeReaderTranscript(
        p,
        t(
          ['Sign up, button'],
          ['Enter your email address for example name example com so we can reply'],
        ),
      ),
    ).toBe('contradicted');
    expect(
      judgeReaderTranscript(plan(status({ text: 'Saved' })), t(['Save, button'], ['Saved draft'])),
    ).toBe('contradicted');
    expect(
      judgeReaderTranscript(plan(status({ text: 'Saved' })), t(['Save, button'], ['Unsaved'])),
    ).toBe('confirmed');
  });

  it('expanded: no expanded or collapsed said confirms', () => {
    const p = plan(expanded());
    // VoiceOver on a button with no aria-expanded.
    expect(judgeReaderTranscript(p, t(['Delivery times, button'], []))).toBe('confirmed');
    // NVDA on a button that does expose a state.
    expect(judgeReaderTranscript(p, t(['Delivery times  button  collapsed'], ['expanded']))).toBe(
      'contradicted',
    );
    // The name's own words don't count.
    const named = { ...p, name: 'Expanded view' };
    expect(judgeReaderTranscript(named, t(['Expanded view, button'], []))).toBe('confirmed');
  });

  it('pressed: "toggle button" or "pressed" contradicts a missing pressed state', () => {
    const p = plan(pressedMissing());
    expect(judgeReaderTranscript(p, t(['Favourite, button'], []))).toBe('confirmed');
    expect(judgeReaderTranscript(p, t(['Favourite, toggle button'], []))).toBe('contradicted');
    expect(judgeReaderTranscript(p, t(['Favourite  button'], ['pressed']))).toBe('contradicted');
  });

  it('selected: with every tab marked, a tab said to be selected contradicts; "not selected" confirms', () => {
    // Every tab carries aria-selected="false": Chrome's guess from focus is off.
    const p = plan(tabs(false));
    expect(p.implicitSelection).toBe(false);
    expect(judgeReaderTranscript(p, t(['Monthly, tab, 1 of 3']))).toBe('confirmed');
    expect(judgeReaderTranscript(p, t(['Monthly  tab  not selected  1 of 3']))).toBe('confirmed');
    expect(judgeReaderTranscript(p, t(['selected, Monthly, tab, 1 of 3']))).toBe('contradicted');
    expect(judgeReaderTranscript(p, t(['Monthly selected tab 1 of 2']))).toBe('contradicted');
  });

  it('selected: Chrome calling the focused tab selected, with no aria-selected anywhere, proves nothing', () => {
    // What VoiceOver said in run 53163466406 on at/state-missing.html: Chrome exposes the
    // focused tab as selected while no tab in the tablist carries aria-selected.
    for (const f of [tabs(true), tabs()]) {
      const p = plan(f);
      expect(p.implicitSelection).toBe(true);
      expect(judgeReaderTranscript(p, t(['Monthly selected tab 1 of 2']))).toBe('inconclusive');
      expect(judgeReaderTranscript(p, t(['selected, Monthly, tab, 1 of 3']))).toBe('inconclusive');
      // No "selected" even so: the reader agrees with the finding.
      expect(judgeReaderTranscript(p, t(['Monthly, tab, 1 of 3']))).toBe('confirmed');
      expect(judgeReaderTranscript(p, t(['Monthly  tab  not selected  1 of 3']))).toBe('confirmed');
      // Nothing heard: no evidence either way.
      expect(judgeReaderTranscript(p, t([]))).toBe('inconclusive');
    }
    // An inconclusive reading leaves the violation exactly as it was: no contradiction recorded.
    const f = tabs(true);
    const out = confirmByActions(
      [f],
      planReaderActions([f]),
      [t(['Monthly selected tab 1 of 2'])],
      'voiceover',
    );
    expect(out[0]).toBe(f);
    expect(out[0]!.evidence.data?.['contradictedBy']).toBeUndefined();
  });

  it('toggle-state: the old state said (or nothing new) confirms, the shown state contradicts', () => {
    // aria-pressed stayed "false" while the button turned on.
    const pressed = plan(stale('button', 'aria-pressed', ['false', 'false', 'false']));
    expect(judgeReaderTranscript(pressed, t(['Bold, toggle button'], []))).toBe('confirmed');
    expect(
      judgeReaderTranscript(pressed, t(['Bold  toggle button  not pressed'], ['not pressed'])),
    ).toBe('confirmed');
    expect(
      judgeReaderTranscript(pressed, t(['Bold, toggle button'], ['selected, Bold, toggle button'])),
    ).toBe('contradicted');
    expect(
      judgeReaderTranscript(pressed, t(['Bold  toggle button  not pressed'], ['pressed'])),
    ).toBe('contradicted');

    // A checkbox that kept "true" while it now shows unticked.
    const box = plan(stale('checkbox', 'aria-checked', ['true', 'true', 'true']));
    expect(judgeReaderTranscript(box, t(['Bold, checked, checkbox'], ['checked']))).toBe(
      'confirmed',
    );
    expect(judgeReaderTranscript(box, t(['Bold, checked, checkbox'], ['unchecked']))).toBe(
      'contradicted',
    );
    expect(judgeReaderTranscript(box, t(['Bold  check box  checked'], ['not checked']))).toBe(
      'contradicted',
    );

    // A switch that kept "false": "on" contradicts, "off" confirms.
    const sw = plan(stale('switch', 'aria-checked', ['false', 'false', 'false']));
    expect(judgeReaderTranscript(sw, t(['Bold, off, switch'], ['off']))).toBe('confirmed');
    expect(judgeReaderTranscript(sw, t(['Bold, off, switch'], ['on']))).toBe('contradicted');

    // A mixed checkbox that kept "mixed": any other state said contradicts.
    const mixed = plan(stale('checkbox', 'aria-checked', ['mixed', 'mixed', 'mixed']));
    expect(
      judgeReaderTranscript(mixed, t(['Bold, half checked, checkbox'], ['half checked'])),
    ).toBe('confirmed');
    expect(judgeReaderTranscript(mixed, t(['Bold  check box  mixed'], ['checked']))).toBe(
      'contradicted',
    );
    expect(judgeReaderTranscript(mixed, t([], []))).toBe('inconclusive');
  });

  it('reads state words, with "not" and partly checked', () => {
    const w = (s: string) => s.split(' ');
    expect(saidState(w('bold toggle button pressed'), ['pressed'], [])).toBe('on');
    expect(saidState(w('bold toggle button not pressed'), ['pressed'], [])).toBe('off');
    expect(saidState(w('unchecked'), ['checked'], ['unchecked'])).toBe('off');
    expect(saidState(w('half checked'), ['checked'], ['unchecked'])).toBe('mixed');
    expect(saidState(w('checked then not checked'), ['checked'], ['unchecked'])).toBe('off');
    expect(saidState(w('bold button'), ['pressed'], [])).toBeUndefined();
  });

  it('stays fast on a long adversarial transcript', () => {
    const long = `${'not '.repeat(50_000)}pressed`;
    const p = plan(stale('button', 'aria-pressed', ['false', 'false', 'false']));
    expect(judgeReaderTranscript(p, t(['Bold'], [long, ' \t'.repeat(50_000)]))).toBe('confirmed');
    const s = plan(status({ text: 'a '.repeat(10_000) }));
    expect(judgeReaderTranscript(s, t(['x'], ['a '.repeat(50_000)]))).toBe('contradicted');
  });
});

describe('recording the verdict on the finding', () => {
  // A transcript in the phrasing VoiceOver logs for a silent "Add to cart".
  const voiceOver = t(['Add to cart, button'], ['Add to cart, button']);

  it('a confirmation raises confidence and keeps what the reader said', () => {
    const f = status();
    const out = applyReaderVerdict(f, 'confirmed', 'voiceover', voiceOver);
    expect(out.tier).toBe(f.tier);
    expect(out.id).toBe(f.id);
    expect(out.confidence).toBe(0.9);
    expect(out.evidence.data).toMatchObject({
      confirmedBy: 'voiceover',
      confirmedSpeech: 'Add to cart, button\nAdd to cart, button',
    });
    // The recorder's own line stays first; the real reader's words follow, named.
    expect(out.evidence.announcement).toBe(
      '(nothing announced)\nVoiceOver said: Add to cart, button / Add to cart, button',
    );
  });

  it('a contradiction keeps a violation a violation, at the same confidence, and is recorded', () => {
    const f = expanded();
    const out = applyReaderVerdict(
      f,
      'contradicted',
      'nvda',
      t(['Delivery times  button  collapsed']),
    );
    expect(out.tier).toBe('violation');
    expect(out.confidence).toBe(f.confidence);
    expect(out.evidence.data).toMatchObject({
      contradictedBy: 'nvda',
      contradictedSpeech: 'Delivery times button collapsed',
    });
    expect(out.evidence.data?.['confirmedBy']).toBeUndefined();
    expect(out.evidence.announcement).toBe('NVDA said: Delivery times button collapsed');
  });

  it('a contradiction turns a likely finding into a needs-review question quoting the reader', () => {
    const f = status();
    const out = applyReaderVerdict(
      f,
      'contradicted',
      'nvda',
      t(['Add to cart  button'], ['Added to cart']),
    );
    expect(out.tier).toBe('needs-review');
    expect(out.confidence).toBe(f.confidence);
    expect(out.id).toBe(f.id);
    expect(out.evidence.data).toMatchObject({ contradictedBy: 'nvda', tierBefore: 'likely' });
    expect(out.question).toBe(
      'When the scan pressed this control with the real screen reader running, NVDA said "Add to cart button Added to cart", which doesn\'t match this finding. Listening yourself, is the problem described here still there for screen reader users?',
    );
    // A needs-review finding stays one, with its own question.
    const asked = { ...f, tier: 'needs-review' as const, question: 'Is it announced?' };
    const kept = applyReaderVerdict(asked, 'contradicted', 'nvda', t(['x'], ['Added to cart']));
    expect(kept.tier).toBe('needs-review');
    expect(kept.question).toBe('Is it announced?');
    expect(kept.evidence.data?.['tierBefore']).toBeUndefined();
  });

  it('keeps the question short, ending with the question', () => {
    const q = contradictionQuestion('voiceover', 'word '.repeat(500));
    expect(q.length).toBeLessThan(400);
    expect(q).toContain('…"');
    expect(q.endsWith('?')).toBe(true);
    expect(contradictionQuestion('voiceover', '')).toContain('VoiceOver spoke,');
  });

  it('an inconclusive reading leaves the finding as it was', () => {
    const f = status();
    expect(applyReaderVerdict(f, 'inconclusive', 'voiceover', t([], []))).toBe(f);
  });

  it('never adds or removes a finding, never raises a tier, and never makes a violation', () => {
    const findings = [
      status(),
      error(),
      expanded(),
      pressedMissing(),
      tabs(),
      stale('button', 'aria-pressed', ['false', 'false', 'false']),
    ];
    const actions = planReaderActions(findings);
    const transcripts: (ReaderTranscript | undefined)[] = [
      t(['Add to cart, button'], ['Add to cart, button']),
      t(['Sign up, button'], ['Enter your email address']),
      undefined,
      t(['Favourite, toggle button'], []),
      t(['Monthly, tab, 1 of 3']),
      t(['Bold, toggle button'], []),
    ];
    const out = confirmByActions(findings, actions, transcripts, 'voiceover');
    expect(out).toHaveLength(findings.length);
    const rank = { 'needs-review': 0, likely: 1, violation: 2 } as const;
    out.forEach((f, i) => {
      expect(f.id).toBe(findings[i]!.id);
      expect(rank[f.tier]).toBeLessThanOrEqual(rank[findings[i]!.tier]);
      expect(f.confidence).toBeGreaterThanOrEqual(findings[i]!.confidence);
    });
    // Only the contradicted likely findings changed tier, and only down to needs-review.
    expect(out.map((f) => f.tier)).toEqual([
      'likely',
      'needs-review',
      'violation',
      'needs-review',
      'violation',
      'violation',
    ]);
    expect(out.filter((f) => f.tier === 'violation')).toHaveLength(
      findings.filter((f) => f.tier === 'violation').length,
    );
    const by = (key: string) =>
      out.filter((f) => f.evidence.data?.[key] === 'voiceover').map((f) => f.ruleId);
    expect(by('confirmedBy')).toEqual([
      'at/status-message-not-announced',
      'at/state-missing',
      'at/toggle-state-not-updated',
    ]);
    expect(by('contradictedBy')).toEqual(['at/error-not-announced', 'at/toggle-state-missing']);
    // The action that could not be done left its finding as it was.
    expect(out[2]).toBe(findings[2]);
  });

  it('plans are plain data the test can build by hand', () => {
    const p: ReaderPlan = {
      check: 'status',
      focus: '#x',
      presses: 1,
      message: 'Sent',
    };
    expect(judgeReaderTranscript(p, t(['Send, button'], ['Sent']))).toBe('contradicted');
  });
});
