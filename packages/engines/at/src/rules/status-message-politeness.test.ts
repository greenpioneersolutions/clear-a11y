import type { Announcement } from '../lib/recorder.js';
import {
  detectStatusMessagePoliteness,
  messageUrgency,
  statusMessagePolitenessRule,
} from './status-message-politeness.js';

const a = (over: Partial<Announcement> = {}): Announcement => ({
  politeness: 'assertive',
  selector: '#basket-alert',
  text: 'Added to your basket',
  spoken: 'Added to your basket',
  hidden: false,
  inSentence: false,
  ...over,
});

describe('messageUrgency', () => {
  it('reads confirmations, counts and progress as routine', () => {
    for (const text of [
      'Added to your basket',
      'Draft saved',
      'Link copied',
      '12 results',
      'Showing 6 of 6 walks',
      'Sorted by price',
      'Loading…',
      'Thank you, your message was sent',
      'You have 180 characters left',
    ])
      expect(messageUrgency(text), text).toBe('routine');
  });

  it('reads time limits, lost connections and lost work as urgent', () => {
    for (const text of [
      'Your session expires in 2 minutes',
      'You will be signed out in 60 seconds',
      'Connection lost. Trying to reconnect',
      "You're offline",
      'You have unsaved changes that will be lost',
      'Warning: your booking expires soon. 3 seats left',
    ])
      expect(messageUrgency(text), text).toBe('urgent');
  });

  it('leaves errors, negated confirmations and other text unknown', () => {
    for (const text of [
      'Could not save your draft',
      'Not saved',
      'Email is required',
      '3 errors found',
      'No results found',
      'There is a problem',
      'Step 2 of 4',
    ])
      expect(messageUrgency(text), text).not.toBe('routine');
    expect(messageUrgency('Could not save your draft')).toBe('unknown');
    expect(messageUrgency('Step 2 of 4')).toBe('unknown');
  });

  it('stays fast on long adversarial input', () => {
    const long = `${'characters '.repeat(20_000)}x`;
    const start = performance.now();
    messageUrgency(long);
    messageUrgency(`${'time '.repeat(20_000)}!`);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe('at/status-message-politeness', () => {
  it('has rule metadata', () => {
    expect(statusMessagePolitenessRule.id).toBe('at/status-message-politeness');
    expect(statusMessagePolitenessRule.wcag).toEqual(['4.1.3']);
    expect(statusMessagePolitenessRule.tier).toBe('needs-review');
  });

  it('detects a routine confirmation said assertively', () => {
    expect(
      detectStatusMessagePoliteness([a()]).map((m) => [m.announcement.selector, m.urgency]),
    ).toEqual([['#basket-alert', 'routine']]);
  });

  it('detects a time warning said politely', () => {
    const warn = a({
      politeness: 'polite',
      selector: '#session-status',
      text: 'Your session expires in 2 minutes',
      spoken: 'Your session expires in 2 minutes',
    });
    expect(detectStatusMessagePoliteness([warn]).map((m) => m.urgency)).toEqual(['urgent']);
  });

  it('does not flag the correct pattern', () => {
    // Routine in role="status", urgent in role="alert", and errors either way.
    expect(detectStatusMessagePoliteness([a({ politeness: 'polite' })])).toEqual([]);
    expect(
      detectStatusMessagePoliteness([
        a({
          text: 'Your session expires in 2 minutes',
          spoken: 'Your session expires in 2 minutes',
        }),
      ]),
    ).toEqual([]);
    for (const politeness of ['polite', 'assertive'] as const)
      expect(
        detectStatusMessagePoliteness([
          a({ politeness, text: 'Could not save your draft', spoken: 'Could not save your draft' }),
        ]),
      ).toEqual([]);
  });

  it('ignores hidden regions, judges what was spoken, and reports each region once', () => {
    expect(detectStatusMessagePoliteness([a({ hidden: true })])).toEqual([]);
    // A non-atomic region that read only "4" is not judged on its whole sentence.
    expect(detectStatusMessagePoliteness([a({ text: 'Showing 4 results', spoken: '4' })])).toEqual(
      [],
    );
    expect(
      detectStatusMessagePoliteness([
        a(),
        a({ text: 'Removed from your basket', spoken: 'Removed from your basket' }),
      ]),
    ).toHaveLength(1);
  });
});
