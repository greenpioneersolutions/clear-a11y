import type { Candidate } from '../lib/classify.js';
import {
  describeFocusLoss,
  detectFocusLostAfterChange,
  focusLostAfterChangeRule,
  MAX_FOCUS_LOSS_CONTROLS,
  pickFocusLossControls,
  type FocusAfterChange,
} from './focus-lost-after-change.js';

const cand = (over: Partial<Candidate> = {}): Candidate => ({
  selector: '#b',
  reason: 'button',
  name: 'Dismiss',
  tag: 'button',
  role: '',
  id: 'b',
  inHeading: false,
  clickable: true,
  ...over,
});

/** The barrier: the pressed button was removed and focus fell to the body. */
const lostToBody: FocusAfterChange = {
  focusedBefore: true,
  inOverlay: false,
  controlConnected: false,
  controlShown: false,
  focus: 'body',
  focusConnected: true,
  focusShown: true,
  dialogOpened: false,
  urlChanged: false,
};

describe('states/focus-lost-after-change', () => {
  it('has rule metadata', () => {
    expect(focusLostAfterChangeRule.id).toBe('states/focus-lost-after-change');
    expect(focusLostAfterChangeRule.wcag).toEqual(['2.4.3']);
    expect(focusLostAfterChangeRule.tier).toBe('likely');
  });

  describe('detectFocusLostAfterChange', () => {
    it('reports a removed control that left focus on the body as likely', () => {
      expect(detectFocusLostAfterChange(lostToBody)).toEqual({ tier: 'likely', lost: 'body' });
    });

    it('reports a control rendered again as a new node (the old one is disconnected)', () => {
      expect(
        detectFocusLostAfterChange({ ...lostToBody, controlConnected: false, focus: 'body' }),
      ).toEqual({ tier: 'likely', lost: 'body' });
    });

    it('reports focus left on the control once it is hidden', () => {
      expect(
        detectFocusLostAfterChange({
          ...lostToBody,
          controlConnected: true,
          controlShown: false,
          focus: 'control',
          focusShown: false,
        }),
      ).toEqual({ tier: 'likely', lost: 'hidden' });
    });

    it('reports focus left on a removed node', () => {
      expect(
        detectFocusLostAfterChange({
          ...lostToBody,
          focus: 'other',
          focusConnected: false,
          focusShown: false,
        }),
      ).toEqual({ tier: 'likely', lost: 'removed' });
    });

    it('asks about a client-side route change', () => {
      expect(detectFocusLostAfterChange({ ...lostToBody, urlChanged: true })).toEqual({
        tier: 'needs-review',
        lost: 'body',
      });
    });

    it('does not flag focus moved to another shown element (the correct pattern)', () => {
      expect(
        detectFocusLostAfterChange({
          ...lostToBody,
          focus: 'other',
          focusConnected: true,
          focusShown: true,
        }),
      ).toBeNull();
    });

    it('does not flag a control that is still shown, even with focus on the body', () => {
      expect(
        detectFocusLostAfterChange({ ...lostToBody, controlConnected: true, controlShown: true }),
      ).toBeNull();
    });

    it('leaves dialogs to the overlay checks', () => {
      expect(detectFocusLostAfterChange({ ...lostToBody, dialogOpened: true })).toBeNull();
    });

    it('leaves controls in a dialog or a fixed banner already on the page to the overlay checks', () => {
      expect(detectFocusLostAfterChange({ ...lostToBody, inOverlay: true })).toBeNull();
    });

    it('needs focus on the control before the press', () => {
      expect(detectFocusLostAfterChange({ ...lostToBody, focusedBefore: false })).toBeNull();
    });
  });

  describe('pickFocusLossControls', () => {
    it('keeps plain buttons and role=button controls', () => {
      const picked = pickFocusLossControls([
        cand({ selector: '#a', name: 'Load more' }),
        cand({ selector: '#r', tag: 'div', role: 'button', name: 'Clear filters' }),
        cand({ selector: '#t', reason: 'tooltip', name: 'Close notice' }),
      ]);
      expect(picked.map((c) => c.selector)).toEqual(['#a', '#r', '#t']);
    });

    it('leaves out tabs, summaries, links, fields and toggles that open something', () => {
      const picked = pickFocusLossControls([
        cand({ selector: '#tab', reason: 'tab', role: 'tab', name: 'Tab' }),
        cand({ selector: '#sum', reason: 'summary', tag: 'summary', name: 'More' }),
        cand({ selector: '#link', tag: 'a', name: 'Link' }),
        cand({ selector: '#field', tag: 'input', clickable: false, name: 'Field' }),
        cand({ selector: '#menu', reason: 'toggle', expanded: 'false', name: 'Menu' }),
        cand({ selector: '#pop', reason: 'toggle', haspopup: 'dialog', name: 'Share' }),
        cand({ selector: '#po', reason: 'toggle', popovertarget: 'p', name: 'Info' }),
        cand({ selector: '#close', reason: 'toggle', controls: 'panel', name: 'Close panel' }),
      ]);
      expect(picked.map((c) => c.selector)).toEqual(['#close']);
    });

    it('presses one control per name and at most the limit', () => {
      const many = Array.from({ length: 20 }, (_, i) =>
        cand({ selector: `#b${i}`, name: `Button ${i}` }),
      );
      expect(pickFocusLossControls(many)).toHaveLength(MAX_FOCUS_LOSS_CONTROLS);
      const same = [
        cand({ selector: '#d1', name: 'Dismiss' }),
        cand({ selector: '#d2', name: ' dismiss ' }),
        cand({ selector: '#n1', name: '' }),
        cand({ selector: '#n2', name: '' }),
      ];
      expect(pickFocusLossControls(same).map((c) => c.selector)).toEqual(['#d1', '#n1', '#n2']);
    });

    it('handles a long adversarial name without slowing down', () => {
      const name = `${' \t'.repeat(50_000)}x`;
      const start = Date.now();
      expect(pickFocusLossControls([cand({ name })])).toHaveLength(1);
      expect(Date.now() - start).toBeLessThan(1_000);
    });
  });

  describe('describeFocusLoss', () => {
    it('describes a likely loss without a question', () => {
      const out = describeFocusLoss({
        label: '"Dismiss"',
        controlRemoved: true,
        result: { tier: 'likely', lost: 'body' },
      });
      expect(out.message).toContain('removes it from the page');
      expect(out.message).toContain('page body');
      expect(out.question).toBeUndefined();
    });

    it('asks a question that ends with a question mark for a route change', () => {
      const out = describeFocusLoss({
        label: '"Archived tasks"',
        controlRemoved: true,
        result: { tier: 'needs-review', lost: 'body' },
        urlBefore: 'http://localhost/a.html',
        urlAfter: 'http://localhost/a.html#archive',
      });
      expect(out.message).toContain('client-side route change');
      expect(out.question).toMatch(/#archive/);
      expect(out.question).toMatch(/\?$/);
    });

    it('describes a control that was hidden', () => {
      const out = describeFocusLoss({
        label: '"Show more"',
        controlRemoved: false,
        result: { tier: 'likely', lost: 'hidden' },
      });
      expect(out.message).toContain('hides it');
      expect(out.message).toContain('now hidden');
    });
  });
});
