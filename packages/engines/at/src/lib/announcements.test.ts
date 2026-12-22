import {
  announcesTrigger,
  focusMoved,
  stem,
  formatAnnouncements,
  heardAnnouncements,
  inControlDescription,
  isReadableText,
  looksLikeStatusText,
  messageAnnounced,
  messageWords,
  partialRead,
  reduceAnnouncements,
  silentMessages,
  textsMatch,
} from './announcements.js';
import type { ChangedElement } from './recorder.js';

const el = (over: Partial<ChangedElement> = {}): ChangedElement => ({
  selector: '#msg',
  text: 'Saved',
  isPopup: false,
  hasFocusable: false,
  insideTrigger: false,
  inLiveRegion: false,
  hasFocus: false,
  ...over,
});

describe('announcement queue', () => {
  it('drops empty entries and consecutive duplicates', () => {
    const queue = reduceAnnouncements([
      { politeness: 'polite', text: 'Saved', selector: '#s' },
      { politeness: 'polite', text: ' Saved ', selector: '#s' },
      { politeness: 'polite', text: '', selector: '#s' },
      { politeness: 'assertive', text: 'Email is required', selector: '#a' },
    ]);
    expect(queue.map((a) => a.text)).toEqual(['Saved', 'Email is required']);
  });

  it('formats evidence text', () => {
    expect(formatAnnouncements([])).toBe('nothing announced');
    expect(
      formatAnnouncements([{ politeness: 'assertive', text: 'Email is required', selector: '#a' }]),
    ).toBe('assertive: "Email is required"');
  });
});

describe('isReadableText', () => {
  it('needs a letter or a digit', () => {
    expect(isReadableText('Saved')).toBe(true);
    expect(isReadableText('3 items')).toBe(true);
    expect(isReadableText('Gespeichert ✓')).toBe(true);
    expect(isReadableText('…')).toBe(false);
    expect(isReadableText('• — ·')).toBe(false);
  });
});

describe('silentMessages', () => {
  it('ignores text that is not human-readable', () => {
    expect(silentMessages({ changedText: [el({ text: '—' })], shown: [] })).toEqual([]);
  });

  it('keeps short text outside live regions and drops new UI', () => {
    const out = silentMessages({
      changedText: [
        el(),
        el({ selector: '#live', inLiveRegion: true }),
        el({ selector: '#dialog', isPopup: true }),
        el({ selector: '#form', hasFocusable: true }),
        el({ selector: '#label', insideTrigger: true }),
        el({ selector: '#long', text: 'x'.repeat(201) }),
      ],
      shown: [el()],
    });
    expect(out.map((m) => m.selector)).toEqual(['#msg']);
  });
});

describe('focusMoved', () => {
  it('counts a move to a field or message, not staying on the trigger or body', () => {
    expect(focusMoved({ before: '#b', after: '#b', kind: 'trigger' }, true)).toBe(false);
    expect(focusMoved({ before: '#b', after: 'body', kind: 'body' }, true)).toBe(false);
    expect(focusMoved({ before: '#b', after: '#email', kind: 'field' }, true)).toBe(true);
    expect(focusMoved({ before: 'body', after: '#summary', kind: 'other' }, false)).toBe(true);
  });

  it('does not count landing on a button when the trigger is unknown (a replayed state)', () => {
    expect(focusMoved({ before: 'body', after: '#submit', kind: 'control' }, false)).toBe(false);
  });
});

describe('messageWords', () => {
  it('lowercases and drops punctuation and filler words', () => {
    expect(messageWords('Added to your cart!')).toEqual(['added', 'cart']);
    expect(messageWords('12 results for “ab”')).toEqual(['12', 'results', 'ab']);
  });

  it('keeps filler words when that is all there is', () => {
    expect(messageWords('It is')).toEqual(['it', 'is']);
  });
});

describe('textsMatch', () => {
  it('matches the same message, reworded or summarized', () => {
    expect(textsMatch('Added to cart', 'Added to cart.')).toBe(true);
    expect(textsMatch('Added to basket', 'Blue shirt added to your basket')).toBe(true);
    expect(textsMatch('12 results for "ab"', '12 results')).toBe(true);
  });

  it('does not match a different message', () => {
    expect(textsMatch('Draft saved', 'Cart updated')).toBe(false);
    expect(textsMatch('Saved', '')).toBe(false);
  });
});

describe('announcesTrigger', () => {
  it('is true when the announcement speaks about the control', () => {
    expect(announcesTrigger('Remove report.html', 'Removed report.html.')).toBe(true);
    expect(announcesTrigger('Yes', 'Saved: Yes. Next question.')).toBe(true);
    expect(announcesTrigger('Skip', 'Saved: Skipped. Next question.')).toBe(true);
    expect(announcesTrigger('Copy link', 'Link copied')).toBe(true);
    expect(announcesTrigger('Mark Ridge loop as walked', 'Ridge loop marked as walked')).toBe(true);
  });

  it('is false for an announcement about something else, or an empty name', () => {
    expect(announcesTrigger('Save to favourites', 'Basket updated')).toBe(false);
    expect(announcesTrigger('', 'Basket updated')).toBe(false);
  });
});

describe('stem', () => {
  it('matches a verb with its past tense and a noun with its plural', () => {
    for (const [a, b] of [
      ['skip', 'skipped'],
      ['remove', 'removed'],
      ['copy', 'copied'],
      ['add', 'added'],
      ['save', 'saved'],
      ['walk', 'walks'],
      ['load', 'loading'],
    ])
      expect(stem(a!)).toBe(stem(b!));
    expect(stem('yes')).toBe('yes');
    expect(stem('save')).not.toBe(stem('basket'));
  });
});

describe('heardAnnouncements', () => {
  it('drops hidden regions and uses what was spoken', () => {
    const heard = heardAnnouncements([
      { politeness: 'polite', text: 'Copied', selector: '#a', hidden: true },
      { politeness: 'polite', text: 'You have 4 items', spoken: '4', selector: '#b' },
      { politeness: 'polite', text: 'Removed', spoken: '', selector: '#c' },
      { politeness: 'assertive', text: 'Saved', selector: '#d' },
    ]);
    expect(heard.map((a) => a.text)).toEqual(['4', 'Saved']);
  });
});

describe('messageAnnounced', () => {
  const heard = [{ politeness: 'polite' as const, text: '12 results', selector: '#s' }];
  it('is true when an announcement says it or focus is on it', () => {
    expect(messageAnnounced({ text: '12 results found', hasFocus: false }, heard)).toBe(true);
    expect(messageAnnounced({ text: 'Draft saved', hasFocus: true }, [])).toBe(true);
  });

  it('is false for an unrelated announcement', () => {
    expect(messageAnnounced({ text: 'Draft saved', hasFocus: false }, heard)).toBe(false);
  });
});

describe('partialRead', () => {
  const base = {
    politeness: 'polite' as const,
    selector: '#n',
    text: 'You have 4 items in your basket',
    spoken: '4',
    inSentence: true,
  };
  it('flags a number read without its sentence', () => {
    expect(partialRead(base)).toBe(true);
  });

  it('does not flag atomic reads, whole entries, hidden regions or old recorders', () => {
    expect(partialRead({ ...base, spoken: base.text })).toBe(false);
    expect(partialRead({ ...base, inSentence: false })).toBe(false);
    expect(partialRead({ ...base, hidden: true })).toBe(false);
    expect(partialRead({ politeness: 'polite', selector: '#n', text: base.text })).toBe(false);
  });
});

describe('looksLikeStatusText', () => {
  it('keeps counts and status words', () => {
    expect(looksLikeStatusText('12 results')).toBe(true);
    expect(looksLikeStatusText('You have 180 characters remaining')).toBe(true);
    expect(looksLikeStatusText('No matching products found')).toBe(true);
    expect(looksLikeStatusText('Sorted by price')).toBe(true);
  });

  it('drops revealed content', () => {
    expect(looksLikeStatusText('Delivery takes two working days.')).toBe(false);
    expect(looksLikeStatusText('Billing address')).toBe(false);
  });
});

describe('inControlDescription', () => {
  const hint = 'You can find it in section 5 of your photocard driving licence.';

  it("is true for the control's own description, whole or a run of its words", () => {
    expect(inControlDescription(hint, [hint])).toBe(true);
    expect(inControlDescription('  you can find it in SECTION 5 ', [hint])).toBe(true);
    expect(inControlDescription('Opens in a new tab', ['Price list', 'Opens in a new tab.'])).toBe(
      true,
    );
  });

  it('needs a short message to be a whole description', () => {
    expect(inControlDescription('5', [hint])).toBe(false);
    expect(inControlDescription('Saved', ['Saved'])).toBe(true);
  });

  it('is false for other text, a changed count, or no descriptions', () => {
    expect(inControlDescription('Added to basket', [hint])).toBe(false);
    // A character count written into the described element during typing was not read.
    expect(
      inControlDescription('You have 197 characters left', ['You have 200 characters left']),
    ).toBe(false);
    expect(inControlDescription(hint, [])).toBe(false);
    expect(inControlDescription(hint)).toBe(false);
    expect(inControlDescription('…', ['…'])).toBe(false);
  });

  it('stays fast on long adversarial input', () => {
    const long = `${'a '.repeat(50_000)}!`;
    const start = performance.now();
    expect(inControlDescription(long, [long.slice(2)])).toBe(false);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
