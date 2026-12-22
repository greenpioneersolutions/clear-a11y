import {
  detectMediaAlternativeMissing,
  isAlternativeForTextLabel,
  mediaAlternativeMissingRule,
  readTextAroundMedia,
  refersToMedia,
  textGapQuestion,
} from './media-alternative-missing.js';
import type { TextGap } from '../lib/media-text-coverage.js';
import type { MediaInfo } from './media-captions-missing.js';

const media = (over: Partial<MediaInfo> = {}): MediaInfo => ({
  kind: 'video',
  tracks: ['captions'],
  muted: false,
  autoplay: false,
  controls: true,
  loop: false,
  duration: null,
  transcript: false,
  audioDescribed: false,
  ...over,
});

describe('at/media-alternative-missing', () => {
  it('has rule metadata', () => {
    expect(mediaAlternativeMissingRule.id).toBe('at/media-alternative-missing');
    expect(mediaAlternativeMissingRule.wcag).toEqual(['1.2.1', '1.2.3', '1.2.5']);
  });

  it('asks for a transcript of audio-only content', () => {
    expect(detectMediaAlternativeMissing(media({ kind: 'audio', tracks: [] }))?.wcag).toEqual([
      '1.2.1',
    ]);
  });

  it('asks about a video with neither an audio description nor a transcript', () => {
    expect(detectMediaAlternativeMissing(media())?.wcag).toEqual(['1.2.3', '1.2.5', '1.2.1']);
  });

  it('asks only about 1.2.5 when a transcript exists but no audio description', () => {
    const r = detectMediaAlternativeMissing(media({ transcript: true }));
    expect(r?.wcag).toEqual(['1.2.5']);
    expect(r?.question).toMatch(/\?$/);
  });

  it('does not flag the correct pattern', () => {
    expect(
      detectMediaAlternativeMissing(media({ kind: 'audio', transcript: true })),
    ).toBeUndefined();
    expect(
      detectMediaAlternativeMissing(media({ tracks: ['captions', 'descriptions'] })),
    ).toBeUndefined();
    expect(detectMediaAlternativeMissing(media({ audioDescribed: true }))).toBeUndefined();
    // Live streams: 1.2.1/1.2.3/1.2.5 apply to prerecorded media only.
    expect(detectMediaAlternativeMissing(media({ live: true }))).toBeUndefined();
    expect(detectMediaAlternativeMissing(media({ kind: 'audio', live: true }))).toBeUndefined();
    expect(
      detectMediaAlternativeMissing(
        media({ tracks: [], muted: true, autoplay: true, controls: false }),
      ),
    ).toBeUndefined();
  });
});

const ARTICLE =
  'Not being able to use your computer because your mouse does not work is frustrating. Many people use only the keyboard to move around websites, by preference or by need. Keyboard support solves this.';
const SPEECH =
  'We will plant a thousand trees along the river this year, not because it is easy, but because the shade and the birds will outlast every one of us, and because the town asked for it.';

describe('media alternative for text and text in place', () => {
  it('recognises a label that says the media repeats the text', () => {
    expect(
      isAlternativeForTextLabel(
        'See the video below to watch the same information again in video form.',
      ),
    ).toBe(true);
    expect(
      isAlternativeForTextLabel(
        'You can also listen to the audio file below to hear the above part of the speech.',
      ),
    ).toBe(true);
    expect(isAlternativeForTextLabel('The recording repeats the text above.')).toBe(true);
  });

  it('does not take a reference to the media itself for a label', () => {
    expect(isAlternativeForTextLabel('The above audio contains the following speech')).toBe(false);
    expect(isAlternativeForTextLabel('Watch the video to learn more.')).toBe(false);
    expect(isAlternativeForTextLabel('The same information is in our brochure.')).toBe(false);
  });

  it('reads a sentence that refers to the media from its side', () => {
    expect(refersToMedia('The above audio contains the following speech', 'after')).toBe(true);
    expect(refersToMedia('The video below shows the steps', 'before')).toBe(true);
    // "above" before the media points away from it.
    expect(refersToMedia('The above audio contains the following speech', 'before')).toBe(false);
    expect(refersToMedia('In this video our team talks about the year', 'after')).toBe(false);
  });

  it('treats a labelled media alternative for text as exempt', () => {
    const r = readTextAroundMedia({
      before: [`${ARTICLE} See the video below to watch the same information again in video form.`],
      after: [],
    });
    expect(r.alternativeForText).toBe(true);
    expect(
      detectMediaAlternativeMissing(media({ tracks: [], alternativeForText: true })),
    ).toBeUndefined();
    expect(
      detectMediaAlternativeMissing(media({ kind: 'audio', tracks: [], alternativeForText: true })),
    ).toBeUndefined();
  });

  it('needs the text itself, not only the label', () => {
    // The label stays, but the text it points at is hidden (reads as '').
    const r = readTextAroundMedia({
      before: [
        'You can also listen to the audio file below to hear the above part of the speech.',
        '',
      ],
      after: [],
    });
    expect(r).toEqual({ alternativeForText: false, described: false });
  });

  it('counts a long block that refers to the media as a text alternative in place', () => {
    expect(
      readTextAroundMedia({
        before: [],
        after: [`The above audio contains the following speech: ${SPEECH}`],
      }),
    ).toEqual({ alternativeForText: false, described: true });
    // A short intro is not a transcript.
    expect(
      readTextAroundMedia({ before: ['The video below shows how to fold dumplings.'], after: [] })
        .described,
    ).toBe(false);
    // Text that never mentions the media is not tied to it.
    expect(readTextAroundMedia({ before: [ARTICLE], after: [] })).toEqual({
      alternativeForText: false,
      described: false,
    });
  });

  it('stays fast on long adversarial text', () => {
    const long = `${'the above '.repeat(5_000)}${'.'.repeat(20_000)}${' same'.repeat(5_000)}`;
    const start = Date.now();
    readTextAroundMedia({ before: [long, long], after: [long] });
    isAlternativeForTextLabel(long);
    refersToMedia(long, 'after');
    expect(Date.now() - start).toBeLessThan(1_000);
  });
});

describe('text next to the media that leaves part of it out (#400)', () => {
  const gap = (over: Partial<TextGap> = {}): TextGap => ({
    source: 'captions',
    url: 'https://example.test/composting.en.vtt',
    coverage: 0.7,
    referenceWords: 43,
    missingWords: ['never', 'meat', 'fish', 'dairy', 'cooked'],
    missingSentence: 'Never add meat, fish, dairy or cooked food, because they attract rats',
    strong: false,
    ...over,
  });

  it('asks about a video whose labelled text leaves out what its captions say', () => {
    // media-form-checks clears alternativeForText when there is a gap.
    const r = detectMediaAlternativeMissing(media({ textGap: gap() }));
    expect(r?.wcag).toEqual(['1.2.3', '1.2.5', '1.2.1']);
    expect(r?.tier).toBeUndefined();
    expect(r?.question).toContain('70%');
    expect(r?.question).toContain('"Never add meat, fish, dairy or cooked food');
    expect(r?.question).toMatch(/\?$/);
  });

  it('asks about audio whose transcript in place leaves out what its captions say', () => {
    const r = detectMediaAlternativeMissing(
      media({ kind: 'audio', tracks: ['captions'], textGap: gap() }),
    );
    expect(r?.wcag).toEqual(['1.2.1']);
    expect(r?.question).toMatch(/speech and meaningful sounds\?$/);
  });

  it('reports a strong gap as likely', () => {
    expect(
      detectMediaAlternativeMissing(media({ textGap: gap({ coverage: 0.3, strong: true }) }))?.tier,
    ).toBe('likely');
  });

  it('stays quiet when the media has its alternative anyway', () => {
    // A linked transcript (kept by media-form-checks) still meets 1.2.1 for audio.
    expect(
      detectMediaAlternativeMissing(media({ kind: 'audio', transcript: true, textGap: gap() })),
    ).toBeUndefined();
    expect(
      detectMediaAlternativeMissing(
        media({ tracks: ['captions', 'descriptions'], textGap: gap() }),
      ),
    ).toBeUndefined();
  });

  it('names the source and quotes a bounded sentence', () => {
    const q = textGapQuestion(
      'video',
      gap({ source: 'transcript', missingSentence: 'word '.repeat(500) }),
    );
    expect(q).toContain('linked transcript');
    expect(q.length).toBeLessThan(500);
  });
});
