import type { TimedAnnouncement, TimedChange } from '../rules/timed-message-not-announced.js';
import {
  judgeTimedMessages,
  timedMessageQuestion,
  timedMessageText,
  type TimedReport,
} from './timed-messages.js';

const ctx = {
  url: 'http://127.0.0.1:4173/at/timed-message-not-announced.html',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 720 },
};

const change = (over: Partial<TimedChange> = {}): TimedChange => ({
  selector: '#autosave-note',
  text: 'Draft saved',
  lastText: over.text ?? 'Draft saved',
  at: 312,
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

const announced = (over: Partial<TimedAnnouncement> = {}): TimedAnnouncement => ({
  politeness: 'assertive',
  selector: '#inbox-alert',
  text: '3 new results',
  spoken: '3 new results',
  hidden: false,
  inSentence: false,
  at: 350,
  delay: 350,
  interval: false,
  ...over,
});

const report = (over: Partial<TimedReport> = {}): TimedReport => ({
  loaded: true,
  changes: [],
  announcements: [],
  ...over,
});

describe('judgeTimedMessages', () => {
  it('reports a timer message nothing announced, pointing at the message', () => {
    const [f, ...rest] = judgeTimedMessages(ctx, report({ changes: [change()] }));
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'at/timed-message-not-announced',
      wcag: ['4.1.3'],
      tier: 'likely',
      engine: 'engine-at',
      target: { selector: '#autosave-note' },
      evidence: {
        announcement: 'nothing announced',
        data: {
          trigger: 'timer',
          action: 'timer',
          text: 'Draft saved',
          reason: 'nothing-announced',
          shownAtMs: 312,
          timerDelayMs: 300,
          interval: false,
          changes: 1,
        },
      },
    });
    expect(f?.message).toContain('0.3 s after the page loaded');
    expect(f?.question).toBeUndefined();
  });

  it('asks a yes/no question when only a number marks the text as a status', () => {
    const [f] = judgeTimedMessages(ctx, report({ changes: [change({ text: 'Price now £240' })] }));
    expect(f).toMatchObject({ tier: 'needs-review' });
    expect(f?.question).toMatch(/\?$/);
  });

  it('says nothing when the timer also wrote the message into a live region', () => {
    const out = judgeTimedMessages(
      ctx,
      report({
        changes: [change()],
        announcements: [
          announced({ politeness: 'polite', text: 'Draft saved', spoken: 'Draft saved' }),
        ],
      }),
    );
    expect(out).toEqual([]);
  });

  it('asks about a routine timer message said assertively', () => {
    const out = judgeTimedMessages(ctx, report({ announcements: [announced()] }));
    expect(out).toEqual([
      expect.objectContaining({
        ruleId: 'at/status-message-politeness',
        tier: 'needs-review',
        target: expect.objectContaining({ selector: '#inbox-alert' }),
      }),
    ]);
    expect(out[0]?.message).toMatch(/^With no action from the user, a timer on the page announces/);
    expect(out[0]?.evidence.data).toMatchObject({ action: 'timer', urgency: 'routine' });
    expect(out[0]?.question).toMatch(/\?$/);
  });

  it('asks about a time warning a timer says politely', () => {
    const out = judgeTimedMessages(
      ctx,
      report({
        announcements: [
          announced({
            politeness: 'polite',
            selector: '#session-status',
            text: 'Your session expires in 2 minutes',
            spoken: 'Your session expires in 2 minutes',
          }),
        ],
      }),
    );
    expect(out).toEqual([
      expect.objectContaining({
        ruleId: 'at/status-message-politeness',
        evidence: expect.objectContaining({
          data: expect.objectContaining({ urgency: 'urgent' }),
        }),
      }),
    ]);
  });

  it('says nothing about fitting politeness: a time warning in an alert, a saved note in a status', () => {
    const out = judgeTimedMessages(
      ctx,
      report({
        announcements: [
          announced({
            text: 'Your session expires in 2 minutes',
            spoken: 'Your session expires in 2 minutes',
          }),
          announced({
            politeness: 'polite',
            selector: '#save',
            text: 'Draft saved',
            spoken: 'Draft saved',
          }),
        ],
      }),
    );
    expect(out).toEqual([]);
  });

  it('judges nothing when the load event was never watched', () => {
    expect(judgeTimedMessages(ctx, report({ loaded: false, changes: [change()] }))).toEqual([]);
  });
});

describe('timedMessageText', () => {
  it('says what the timer showed, that it keeps updating, and why nobody is told', () => {
    const text = timedMessageText(
      {
        change: change({ text: 'Your session expires in 2:00', appeared: true, at: 1_250 }),
        reason: 'nothing-announced',
        tier: 'likely',
        continuous: true,
      },
      'nothing announced',
    );
    expect(text).toBe(
      'About 1.3 s after the page loaded, with no action from the user, a timer shows "Your session expires in 2:00" and keeps updating it, but it is not in a live region, so screen reader users are not told.',
    );
  });

  it('names what was announced instead, and a hidden live region', () => {
    const other = timedMessageText(
      { change: change(), reason: 'other-announced', tier: 'likely', continuous: false },
      'polite: "2 people online"',
    );
    expect(other).toContain('changes text to "Draft saved"');
    expect(other).toContain('(polite: "2 people online")');
    const hidden = timedMessageText(
      { change: change(), reason: 'hidden-region', tier: 'likely', continuous: false },
      'nothing announced',
    );
    expect(hidden).toContain('live region that is hidden');
  });
});

describe('timedMessageQuestion', () => {
  it('ends with the question', () => {
    expect(timedMessageQuestion({ text: 'Price now £240' })).toMatch(
      /^A timer shows "Price now £240" on its own.*\?$/,
    );
  });
});
