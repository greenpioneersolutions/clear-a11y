import type { Announcement } from '../lib/recorder.js';
import {
  CONTINUOUS_INTERVAL_MS,
  detectTimedMessageNotAnnounced,
  isContinuous,
  isTimedStatusCandidate,
  namesTimedStatus,
  timedMessageNotAnnouncedRule,
  type TimedChange,
} from './timed-message-not-announced.js';

const change = (over: Partial<TimedChange> = {}): TimedChange => ({
  selector: '#autosave',
  text: 'Draft saved',
  lastText: over.text ?? 'Draft saved',
  at: 300,
  appeared: false,
  inserted: false,
  structured: false,
  changes: 1,
  delay: 300,
  interval: false,
  inLiveRegion: false,
  isPopup: false,
  hasFocusable: false,
  inCarousel: false,
  progressLike: false,
  ...over,
});

// What is heard is `spoken` when set: it follows `text` unless a test sets it.
const heard = (over: Partial<Announcement> = {}): Announcement => ({
  politeness: 'polite',
  selector: '#status',
  text: 'Draft saved',
  spoken: over.text ?? 'Draft saved',
  hidden: false,
  inSentence: false,
  ...over,
});

describe('timedMessageNotAnnouncedRule', () => {
  it('is a likely 4.1.3 rule of engine-at', () => {
    expect(timedMessageNotAnnouncedRule).toMatchObject({
      id: 'at/timed-message-not-announced',
      engine: 'engine-at',
      wcag: ['4.1.3'],
      tier: 'likely',
    });
    expect(timedMessageNotAnnouncedRule.description).not.toMatch(/TODO/);
    expect(timedMessageNotAnnouncedRule.fix).not.toMatch(/TODO/);
  });
});

describe('namesTimedStatus', () => {
  it('reads saving, time limits, the connection, new items and failures as a status', () => {
    for (const text of [
      'Draft saved',
      'All changes synced',
      'Your session expires in 2 minutes',
      'You have been signed out',
      'You are offline',
      '3 new messages',
      '12 results',
      'Upload complete',
      'Sync failed',
    ])
      expect(namesTimedStatus(text), text).toBe(true);
  });

  it('does not read ordinary content or a bare number as a status', () => {
    for (const text of [
      'Welcome back',
      '10:42:07',
      'Tip: press Ctrl+S to save',
      '£240',
      'Our team',
    ])
      expect(namesTimedStatus(text), text).toBe(false);
  });

  it('stays fast on long adversarial text', () => {
    const long = `${'new '.repeat(20_000)}x`;
    expect(namesTimedStatus(long)).toBe(false);
    expect(namesTimedStatus('a'.repeat(100_000))).toBe(false);
  });
});

describe('isContinuous', () => {
  it('treats a short interval or repeated changes as continuous', () => {
    expect(isContinuous({ interval: true, delay: 1_000, changes: 1 })).toBe(true);
    expect(isContinuous({ interval: true, delay: CONTINUOUS_INTERVAL_MS, changes: 1 })).toBe(true);
    expect(isContinuous({ interval: false, delay: 300, changes: 3 })).toBe(true);
  });

  it('treats a single timeout, or a slow interval that fired once, as a single message', () => {
    expect(isContinuous({ interval: false, delay: 300, changes: 1 })).toBe(false);
    expect(isContinuous({ interval: true, delay: 30_000, changes: 1 })).toBe(false);
  });
});

describe('isTimedStatusCandidate', () => {
  it('keeps short status-like text outside live regions', () => {
    expect(isTimedStatusCandidate(change())).toBe(true);
    expect(isTimedStatusCandidate(change({ text: 'Your session expires in 2 minutes' }))).toBe(
      true,
    );
    // A number alone may be a status ("3 new" in a badge): kept, as a question.
    expect(isTimedStatusCandidate(change({ text: 'Price now £240' }))).toBe(true);
  });

  it('leaves out live regions, popups, controls, carousels, progress and loading text', () => {
    expect(isTimedStatusCandidate(change({ inLiveRegion: true }))).toBe(false);
    expect(isTimedStatusCandidate(change({ isPopup: true }))).toBe(false);
    expect(isTimedStatusCandidate(change({ hasFocusable: true }))).toBe(false);
    expect(isTimedStatusCandidate(change({ inCarousel: true }))).toBe(false);
    expect(isTimedStatusCandidate(change({ progressLike: true }))).toBe(false);
    expect(isTimedStatusCandidate(change({ text: 'Saving…' }))).toBe(false);
    expect(isTimedStatusCandidate(change({ text: 'Loading' }))).toBe(false);
  });

  it('leaves out a first render on a timer: structure, or new content with only a number', () => {
    // Storybook's preview renders the story on a timer after load: a card with a heading and a price.
    const card = change({
      selector: 'article',
      text: 'Trail running shoe 89 euros Free shipping over 50 euros',
      appeared: true,
      inserted: true,
      structured: true,
    });
    expect(isTimedStatusCandidate(card)).toBe(false);
    expect(isTimedStatusCandidate({ ...card, structured: false })).toBe(false);
    // Structure is never a message, even with a status word in it.
    expect(isTimedStatusCandidate(change({ text: '12 results', structured: true }))).toBe(false);
    expect(detectTimedMessageNotAnnounced([card], [])).toEqual([]);
  });

  it('keeps new content a timer adds when it names a status, as a toast does', () => {
    expect(
      isTimedStatusCandidate(change({ text: 'Draft saved', appeared: true, inserted: true })),
    ).toBe(true);
  });

  it('keeps a number in an element that was already there, or shown from hidden', () => {
    expect(isTimedStatusCandidate(change({ text: 'Price now £240' }))).toBe(true);
    expect(isTimedStatusCandidate(change({ text: 'Price now £240', appeared: true }))).toBe(true);
  });

  it('leaves out text with no number and no status word, and long text', () => {
    expect(isTimedStatusCandidate(change({ text: 'Welcome back' }))).toBe(false);
    expect(isTimedStatusCandidate(change({ text: '!!' }))).toBe(false);
    expect(
      isTimedStatusCandidate(change({ text: `Saved. ${'More words here. '.repeat(10)}` })),
    ).toBe(false);
  });

  it('leaves out a clock or a ticking count, but keeps a countdown that names a status', () => {
    expect(isTimedStatusCandidate(change({ text: '10:42:07', interval: true, delay: 1_000 }))).toBe(
      false,
    );
    expect(isTimedStatusCandidate(change({ text: 'Bid 245', changes: 3 }))).toBe(false);
    expect(
      isTimedStatusCandidate(
        change({ text: 'Your session expires in 1:59', interval: true, delay: 1_000 }),
      ),
    ).toBe(true);
  });
});

describe('detectTimedMessageNotAnnounced', () => {
  it('reports a status message a timer shows with nothing announced, as likely', () => {
    const out = detectTimedMessageNotAnnounced([change()], []);
    expect(out).toEqual([
      expect.objectContaining({ reason: 'nothing-announced', tier: 'likely', continuous: false }),
    ]);
  });

  it('asks about text that only a number marks as a status', () => {
    const out = detectTimedMessageNotAnnounced([change({ text: 'Price now £240' })], []);
    expect(out).toEqual([expect.objectContaining({ tier: 'needs-review' })]);
  });

  it('says nothing when a timer announcement says the message', () => {
    expect(detectTimedMessageNotAnnounced([change()], [heard()])).toEqual([]);
    // Reworded in a visually hidden status region.
    expect(
      detectTimedMessageNotAnnounced([change()], [heard({ text: 'Your draft was saved' })]),
    ).toEqual([]);
  });

  it('counts an announcement of the latest text too', () => {
    const c = change({
      text: 'Your session expires in 2:00',
      lastText: 'Your session expires in 1:58',
      changes: 3,
    });
    expect(
      detectTimedMessageNotAnnounced([c], [heard({ text: 'Your session expires in 1:58' })]),
    ).toEqual([]);
  });

  it('reports a message announced only through a hidden live region', () => {
    const out = detectTimedMessageNotAnnounced([change()], [heard({ hidden: true })]);
    expect(out).toEqual([expect.objectContaining({ reason: 'hidden-region' })]);
  });

  it('reports a message when only something else was announced', () => {
    const out = detectTimedMessageNotAnnounced([change()], [heard({ text: '2 people online' })]);
    expect(out).toEqual([expect.objectContaining({ reason: 'other-announced' })]);
  });

  it('reports each text once and at most three per page', () => {
    const many = ['Draft saved', 'Draft saved', 'Sync failed', '3 new messages', 'Upload complete'];
    const out = detectTimedMessageNotAnnounced(
      many.map((text, i) => change({ text, selector: `#m${i}` })),
      [],
    );
    expect(out.map((m) => m.change.text)).toEqual(['Draft saved', 'Sync failed', '3 new messages']);
  });

  it('marks a countdown that keeps updating as continuous', () => {
    const out = detectTimedMessageNotAnnounced(
      [change({ text: 'Your session expires in 2:00', interval: true, delay: 1_000 })],
      [],
    );
    expect(out).toEqual([expect.objectContaining({ continuous: true, tier: 'likely' })]);
  });
});
