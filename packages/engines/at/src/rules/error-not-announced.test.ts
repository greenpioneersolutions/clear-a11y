import type { ChangedElement, FocusInfo } from '../lib/recorder.js';
import {
  detectErrorNotAnnounced,
  errorMessageText,
  errorNotAnnouncedRule,
  MAX_ERROR_MESSAGES,
} from './error-not-announced.js';

const err = (over: Partial<ChangedElement> = {}): ChangedElement => ({
  selector: '#email-error',
  text: 'Required',
  isPopup: false,
  hasFocusable: false,
  insideTrigger: false,
  inLiveRegion: false,
  hasFocus: false,
  ...over,
});
const stay: FocusInfo = { before: '#signup > button', after: '#signup > button', kind: 'trigger' };

describe('at/error-not-announced', () => {
  it('has rule metadata', () => {
    expect(errorNotAnnouncedRule.id).toBe('at/error-not-announced');
    expect(errorNotAnnouncedRule.wcag).toEqual(['4.1.3']);
  });

  it('detects errors injected silently while focus stays on the submit button', () => {
    expect(
      detectErrorNotAnnounced({
        errors: [err()],
        announcements: [],
        focus: stay,
        knownTrigger: true,
      }).map((e) => e.selector),
    ).toEqual(['#email-error']);
  });

  it('reports each error message on its own, even when two say the same thing', () => {
    expect(
      detectErrorNotAnnounced({
        errors: [
          err({ selector: '#email-error' }),
          err({ selector: '#password-error' }),
          err({ selector: '#email-error' }),
        ],
        announcements: [],
        focus: stay,
        knownTrigger: true,
      }).map((e) => e.selector),
    ).toEqual(['#email-error', '#password-error']);
  });

  it('reports at most MAX_ERROR_MESSAGES messages per submit', () => {
    const errors = Array.from({ length: 12 }, (_, i) => err({ selector: `#e${i}` }));
    expect(
      detectErrorNotAnnounced({ errors, announcements: [], focus: stay, knownTrigger: true }),
    ).toHaveLength(MAX_ERROR_MESSAGES);
  });

  it('reports nothing when focus is on one of the messages', () => {
    expect(
      detectErrorNotAnnounced({
        errors: [err({ selector: '#summary', hasFocus: true }), err()],
        announcements: [],
        focus: { before: '#signup > button', after: '#summary', kind: 'other' },
        knownTrigger: true,
      }),
    ).toEqual([]);
  });

  it('does not flag the correct pattern (summary announced or focus moved to the field)', () => {
    expect(
      detectErrorNotAnnounced({
        errors: [err()],
        announcements: [
          { politeness: 'assertive', text: 'There is 1 error', selector: '#summary' },
        ],
        focus: stay,
        knownTrigger: true,
      }),
    ).toEqual([]);
    expect(
      detectErrorNotAnnounced({
        errors: [err()],
        announcements: [],
        focus: { before: '#signup > button', after: '#email', kind: 'field' },
        knownTrigger: true,
      }),
    ).toEqual([]);
  });

  it('needs errors to report anything', () => {
    expect(
      detectErrorNotAnnounced({ errors: [], announcements: [], focus: stay, knownTrigger: true }),
    ).toEqual([]);
  });

  it('names the one message in each finding, and how many appeared with it', () => {
    expect(errorMessageText('Enter your email address', 1)).toBe(
      'After submitting, the error message "Enter your email address" appeared without a live region or a focus move, so screen reader users are not told the form was rejected.',
    );
    expect(errorMessageText('Enter your full name', 2)).toMatch(
      /"Enter your full name".* It is one of 2 error messages that appeared, none of them announced\.$/,
    );
  });
});
