import type { ChangedElement, ProbeReport } from '../lib/recorder.js';
import {
  detectStatusMessageNotAnnounced,
  statusMessageNotAnnouncedRule,
} from './status-message-not-announced.js';

const msg = (over: Partial<ChangedElement> = {}): ChangedElement => ({
  selector: '#cart-status',
  text: 'Added to cart. 1 item in your cart.',
  isPopup: false,
  hasFocusable: false,
  insideTrigger: false,
  inLiveRegion: false,
  hasFocus: false,
  ...over,
});

const report = (over: Partial<ProbeReport> = {}) => ({
  announcements: [],
  changedText: [msg()],
  shown: [],
  nativeSubmit: false,
  ...over,
});

describe('at/status-message-not-announced', () => {
  it('has rule metadata', () => {
    expect(statusMessageNotAnnouncedRule.id).toBe('at/status-message-not-announced');
    expect(statusMessageNotAnnouncedRule.wcag).toEqual(['4.1.3']);
  });

  it('detects a message that appears silently', () => {
    expect(
      detectStatusMessageNotAnnounced({ report: report(), revealsSection: false }).map(
        (m) => m.selector,
      ),
    ).toEqual(['#cart-status']);
  });

  it('does not flag the correct pattern (the message was announced)', () => {
    const announced = report({
      announcements: [{ politeness: 'polite', text: 'Added to cart.', selector: '#cart-status' }],
    });
    expect(detectStatusMessageNotAnnounced({ report: announced, revealsSection: false })).toEqual(
      [],
    );
  });

  it('reports a message when only something unrelated was announced', () => {
    const r = report({
      changedText: [msg({ selector: '#save-status', text: 'Draft saved' })],
      announcements: [{ politeness: 'polite', text: 'Cart updated', selector: '#cart-live' }],
    });
    const out = detectStatusMessageNotAnnounced({ report: r, revealsSection: false });
    expect(out.map((m) => [m.selector, m.reason])).toEqual([['#save-status', 'other-announced']]);
  });

  it('takes an announcement about the control as the feedback, and other changes as details', () => {
    // Found by dogfooding the desktop app: removing a target announces "Removed <url>." from a
    // visually hidden status region, and the heading's count changes with it.
    const r = report({
      changedText: [msg({ selector: '#target-list-heading', text: 'Your targets (3)' })],
      announcements: [
        { politeness: 'polite', text: 'Removed example.com/a.html.', selector: '#sr' },
      ],
    });
    expect(
      detectStatusMessageNotAnnounced({
        report: r,
        revealsSection: false,
        triggerName: 'Remove example.com/a.html',
      }),
    ).toEqual([]);
    // Without the control's name, or with an announcement about something else, it is reported.
    expect(detectStatusMessageNotAnnounced({ report: r, revealsSection: false })).toHaveLength(1);
    expect(
      detectStatusMessageNotAnnounced({
        report: r,
        revealsSection: false,
        triggerName: 'Save to favourites',
      }).map((m) => m.reason),
    ).toEqual(['other-announced']);
  });

  it('accepts a reworded announcement of the same message', () => {
    const r = report({
      changedText: [msg({ text: 'Added to basket' })],
      announcements: [
        { politeness: 'polite', text: 'Blue shirt added to your basket', selector: '#sr' },
      ],
    });
    expect(detectStatusMessageNotAnnounced({ report: r, revealsSection: false })).toEqual([]);
  });

  it('takes the action as announced once one of its messages was', () => {
    const r = report({
      changedText: [
        msg({ selector: '#toast', text: 'Added to cart' }),
        msg({ selector: '#subtotal', text: 'Subtotal 30 euros' }),
      ],
      announcements: [{ politeness: 'polite', text: 'Added to cart', selector: '#live' }],
    });
    expect(detectStatusMessageNotAnnounced({ report: r, revealsSection: false })).toEqual([]);
  });

  it('leaves a bare count alone when something else was announced', () => {
    const r = report({
      changedText: [msg({ selector: '#badge', text: '3' })],
      announcements: [{ politeness: 'polite', text: 'Item saved for later', selector: '#live' }],
    });
    expect(detectStatusMessageNotAnnounced({ report: r, revealsSection: false })).toEqual([]);
  });

  it('does not count an announcement from a hidden live region', () => {
    const r = report({
      changedText: [msg({ selector: '#toast', text: 'Link copied' })],
      announcements: [
        { politeness: 'polite', text: 'Link copied', selector: '#status', hidden: true },
      ],
    });
    expect(
      detectStatusMessageNotAnnounced({ report: r, revealsSection: false }).map((m) => m.reason),
    ).toEqual(['hidden-region']);
  });

  it('matches what was spoken, not the whole region', () => {
    const r = report({
      changedText: [msg({ selector: '#toast', text: 'Settings saved' })],
      announcements: [
        {
          politeness: 'polite',
          text: 'Settings saved',
          spoken: '',
          selector: '#log',
        },
      ],
    });
    expect(
      detectStatusMessageNotAnnounced({ report: r, revealsSection: false }).map((m) => m.reason),
    ).toEqual(['nothing-announced']);
  });

  it('reports a message that vanished before the probe ended', () => {
    const r = report({ changedText: [] });
    const out = detectStatusMessageNotAnnounced({
      report: r,
      revealsSection: false,
      vanished: [
        msg({ selector: '', text: 'Link copied' }),
        msg({ selector: '', text: 'Loading…', isPopup: true }),
      ],
    });
    expect(out.map((m) => [m.text, m.vanished])).toEqual([['Link copied', true]]);
  });

  it('after typing or a change, keeps only text that reads like a status message', () => {
    const r = report({
      changedText: [
        msg({ selector: '#count', text: '12 results' }),
        msg({ selector: '#note', text: 'Delivery takes two working days.' }),
      ],
    });
    expect(
      detectStatusMessageNotAnnounced({ report: r, revealsSection: false, fieldTrigger: true }).map(
        (m) => m.selector,
      ),
    ).toEqual(['#count']);
  });

  it('ignores new UI, focused messages and sections revealed by a disclosure', () => {
    const r = report({
      changedText: [msg({ hasFocusable: true }), msg({ selector: '#m2', hasFocus: true })],
      shown: [msg({ selector: '#panel' })],
    });
    expect(detectStatusMessageNotAnnounced({ report: r, revealsSection: true })).toEqual([]);
    expect(
      detectStatusMessageNotAnnounced({ report: r, revealsSection: false }).map((m) => m.selector),
    ).toEqual(['#panel']);
  });

  it("counts the control's own description as announced (found in PR #296)", () => {
    // A "Help" button with aria-describedby shows its hint while it has focus: a screen reader
    // reads the hint with the button, so it is not a silent status message.
    const hint = 'You can find it in section 5 of your photocard driving licence.';
    const r = report({
      changedText: [],
      shown: [msg({ selector: '#licence-hint-text', text: hint })],
    });
    expect(
      detectStatusMessageNotAnnounced({
        report: { ...r, descriptions: [hint] },
        revealsSection: false,
      }),
    ).toEqual([]);
    // Without the description it is still reported.
    expect(
      detectStatusMessageNotAnnounced({ report: r, revealsSection: false }).map((m) => m.reason),
    ).toEqual(['nothing-announced']);
  });

  it("does not let a description stand for the action's other messages", () => {
    const hint = 'Saves a copy to your account';
    const r = report({
      changedText: [msg({ selector: '#save-status', text: 'Draft saved at 10:42' })],
      shown: [msg({ selector: '#save-hint', text: hint })],
      descriptions: [hint],
    });
    expect(
      detectStatusMessageNotAnnounced({ report: r, revealsSection: false }).map((m) => m.selector),
    ).toEqual(['#save-status']);
  });
});
