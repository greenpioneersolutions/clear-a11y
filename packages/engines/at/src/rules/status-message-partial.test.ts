import type { Announcement } from '../lib/recorder.js';
import { detectStatusMessagePartial, statusMessagePartialRule } from './status-message-partial.js';

const a = (over: Partial<Announcement> = {}): Announcement => ({
  politeness: 'polite',
  selector: '#basket-count',
  text: 'You have 4 items in your basket',
  spoken: '4',
  hidden: false,
  inSentence: true,
  ...over,
});

describe('at/status-message-partial', () => {
  it('has rule metadata', () => {
    expect(statusMessagePartialRule.id).toBe('at/status-message-partial');
    expect(statusMessagePartialRule.wcag).toEqual(['4.1.3']);
    expect(statusMessagePartialRule.tier).toBe('needs-review');
  });

  it('detects a number read without the sentence around it', () => {
    expect(detectStatusMessagePartial([a()]).map((x) => x.selector)).toEqual(['#basket-count']);
    expect(
      detectStatusMessagePartial([a({ text: 'Slider Value: 100', spoken: '100' })]),
    ).toHaveLength(1);
  });

  it('reports each region once', () => {
    expect(
      detectStatusMessagePartial([
        a(),
        a({ text: 'You have 5 items in your basket', spoken: '5' }),
      ]),
    ).toHaveLength(1);
  });

  it('does not flag the correct pattern (atomic regions read the whole sentence)', () => {
    expect(detectStatusMessagePartial([a({ spoken: 'You have 4 items in your basket' })])).toEqual(
      [],
    );
    expect(detectStatusMessagePartial([a({ inSentence: false })])).toEqual([]);
  });

  it('does not flag log entries, hidden regions or older recorders', () => {
    // A new chat message appended to a log is a whole entry.
    expect(
      detectStatusMessagePartial([
        a({
          text: 'Ana: hi Ben: hello there Ana: see you at noon',
          spoken: 'Ana: see you at noon',
          inSentence: false,
        }),
      ]),
    ).toEqual([]);
    expect(detectStatusMessagePartial([a({ hidden: true })])).toEqual([]);
    const { spoken: _s, inSentence: _i, ...old } = a();
    expect(detectStatusMessagePartial([old])).toEqual([]);
  });

  it('does not flag a piece that says most of the message', () => {
    expect(
      detectStatusMessagePartial([a({ text: 'Saved 4 items', spoken: 'Saved 4 items' })]),
    ).toEqual([]);
    expect(detectStatusMessagePartial([a({ text: '4 items', spoken: '4' })])).toEqual([]);
  });
});
