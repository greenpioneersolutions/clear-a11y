import {
  isLoadingText,
  judgeTransientMessage,
  MAX_READING_MS,
  messageDisappearsTooQuicklyRule,
  readingTimeMs,
  wordCount,
  type TransientMessage,
} from './message-disappears-too-quickly.js';

const msg = (o: Partial<TransientMessage>): TransientMessage => ({
  text: 'You should complete this form in 20 minutes',
  visibleMs: 500,
  isPopup: false,
  hasFocusable: false,
  progressLike: false,
  inCarousel: false,
  stillShownElsewhere: false,
  ...o,
});

describe('at/message-disappears-too-quickly', () => {
  it('has rule metadata', () => {
    expect(messageDisappearsTooQuicklyRule.id).toBe('at/message-disappears-too-quickly');
    expect(messageDisappearsTooQuicklyRule.wcag).toEqual(['2.2.1']);
    expect(messageDisappearsTooQuicklyRule.tier).toBe('likely');
  });

  it('counts words in any script, with numbers', () => {
    expect(wordCount('You should complete this form in 20 minutes')).toBe(8);
    expect(wordCount("Don't forget: £30.50 minimum")).toBe(4);
    expect(wordCount('Gespeichert!')).toBe(1);
    expect(wordCount('  …  ')).toBe(0);
  });

  it('gives 2 s to notice plus 0.5 s a word, capped at 10 s', () => {
    expect(readingTimeMs('Saved')).toBe(2_500);
    expect(readingTimeMs('You should complete this form in 20 minutes')).toBe(6_000);
    expect(readingTimeMs('word '.repeat(40))).toBe(MAX_READING_MS);
  });

  it('reports a message that vanished before it could be read as likely', () => {
    expect(judgeTransientMessage(msg({}))).toBe('likely');
    expect(judgeTransientMessage(msg({ text: 'Copied', visibleMs: 1_000 }))).toBe('likely');
  });

  it('asks for review when the message holds a control', () => {
    expect(judgeTransientMessage(msg({ hasFocusable: true }))).toBe('needs-review');
  });

  it('accepts a message that stayed for its reading time', () => {
    expect(judgeTransientMessage(msg({ visibleMs: 6_000 }))).toBeNull();
    expect(judgeTransientMessage(msg({ text: 'Copied', visibleMs: 2_500 }))).toBeNull();
  });

  it('ignores loading text, popups, carousels, text kept elsewhere and long sections', () => {
    expect(judgeTransientMessage(msg({ progressLike: true }))).toBeNull();
    expect(judgeTransientMessage(msg({ isPopup: true }))).toBeNull();
    expect(judgeTransientMessage(msg({ inCarousel: true }))).toBeNull();
    expect(judgeTransientMessage(msg({ stillShownElsewhere: true }))).toBeNull();
    expect(judgeTransientMessage(msg({ text: 'x '.repeat(200) }))).toBeNull();
    expect(judgeTransientMessage(msg({ text: '   ' }))).toBeNull();
  });

  it('ignores a message that went when the action moved the view on (user-initiated, not a time limit)', () => {
    // Pressing "Yes" saves the answer and shows the next question: the saved answer goes with
    // the old question. SC 2.2.1 counts only what happens without user initiation.
    expect(
      judgeTransientMessage(
        msg({
          text: 'Your answer: Yes. Answer again to change it.',
          visibleMs: 0,
          viewChanged: true,
        }),
      ),
    ).toBeNull();
    expect(judgeTransientMessage(msg({ viewChanged: false }))).toBe('likely');
  });

  it('recognizes loading text', () => {
    expect(isLoadingText('Loading…')).toBe(true);
    expect(isLoadingText('Saving changes')).toBe(true);
    expect(isLoadingText('45%')).toBe(true);
    expect(isLoadingText('Adding to basket…')).toBe(true);
    expect(isLoadingText('Checking availability...')).toBe(true);
    expect(isLoadingText('Saved')).toBe(false);
    expect(isLoadingText('Loading times are long on Mondays, please call ahead to check.')).toBe(
      false,
    );
  });
});
