import {
  comparableTrack,
  contentWords,
  findTextGap,
  GAP_COVERAGE,
  measureCoverage,
  MIN_REFERENCE_WORDS,
  readWebVtt,
  stemOf,
  stripCueTags,
} from './media-text-coverage.js';

// The captions of fixtures/site/_assets/media/composting.en.vtt.
const COMPOSTING_VTT = `WEBVTT

1
00:00:00.000 --> 00:00:05.000
Start your compost heap on bare soil in a sunny corner of the garden.

2
00:00:05.000 --> 00:00:10.000
Add green waste, such as vegetable peelings, tea leaves and grass cuttings.

3
00:00:10.000 --> 00:00:15.000
Mix in brown waste, such as dry leaves, straw and torn cardboard.

4
00:00:15.000 --> 00:00:20.000
Never add meat, fish, dairy or cooked food, because they attract rats.

5
00:00:20.000 --> 00:00:25.000
Turn the heap with a garden fork every two weeks to let air in.

6
00:00:25.000 --> 00:00:30.000
After about six months, dark crumbly compost is ready to spread on your beds.
`;
// The text of wcag/1-2-3-media-alternative-for-text-incomplete.html: steps 4 and 5 are left out.
const SHORT_TEXT =
  'Start your compost heap on bare soil in a sunny corner of the garden. Add green waste, such as vegetable peelings, tea leaves and grass cuttings, and mix in brown waste, such as dry leaves, straw and torn cardboard. After about six months, dark crumbly compost is ready to spread on your beds. The video below presents the same information as the text above, in video form.';
// wcag/1-2-3-media-alternative-for-text-complete-ok.html: every step.
const FULL_TEXT = SHORT_TEXT.replace(
  'torn cardboard.',
  'torn cardboard. Never add meat, fish, dairy or cooked food, because they attract rats. Turn the heap with a garden fork every two weeks to let air in.',
);

describe('readWebVtt', () => {
  it('reads the cue text only', () => {
    expect(readWebVtt(COMPOSTING_VTT).split('\n')).toHaveLength(6);
    const text = readWebVtt(COMPOSTING_VTT);
    expect(text).not.toContain('-->');
    expect(text).not.toContain('WEBVTT');
    expect(text.split('\n')).not.toContain('1');
  });

  it('skips NOTE, STYLE and identifiers, and removes cue tags and character references', () => {
    const vtt = [
      '\uFEFFWEBVTT - captions',
      '',
      'NOTE written by the editor',
      '',
      'STYLE',
      '::cue { color: yellow }',
      '',
      'intro',
      '00:00.000 --> 00:02.000 align:start',
      '<v Ana>Fish &amp; <i>chips</i></v>',
      'for <00:00:01.000>lunch',
      '',
      '00:02.000 --> 00:04.000',
      '',
    ].join('\r\n');
    expect(readWebVtt(vtt)).toBe('Fish & chips for lunch');
  });

  it('returns nothing for a file without the WEBVTT signature (an HTML page served instead)', () => {
    expect(readWebVtt('<!doctype html><title>Not found</title>')).toBe('');
    expect(readWebVtt('')).toBe('');
  });

  it('strips tags in one pass, also on long adversarial input', () => {
    expect(stripCueTags('a <b>bold</b> <c.loud>word')).toBe('a bold word');
    const start = Date.now();
    expect(stripCueTags('<'.repeat(200_000))).toBe('');
    expect(readWebVtt(`WEBVTT\n\n00:00.000 --> 00:01.000\n${'<a'.repeat(100_000)}`)).toBe('');
    expect(measureCoverage('a '.repeat(100_000), `${'x '.repeat(100_000)}`)).toBeUndefined();
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('contentWords', () => {
  it('keeps content words, stemmed, and drops short and stop words', () => {
    expect([...contentWords("The rabbit's peelings and the rabbits, café's dairies")]).toEqual([
      'rabbit',
      'peeling',
      'cafe',
      'dairy',
    ]);
    expect(stemOf('Glass')).toBe('glass');
    expect(contentWords('It is 10 to 3').has('10')).toBe(true);
  });
});

describe('measureCoverage', () => {
  it('measures the share of the reference words the text has', () => {
    const short = measureCoverage(SHORT_TEXT, readWebVtt(COMPOSTING_VTT));
    expect(short?.referenceWords).toBe(43);
    expect(short?.coverage).toBeCloseTo(30 / 43);
    expect(short?.missingWords).toContain('meat');
    expect(short?.missingSentence).toBe(
      'Never add meat, fish, dairy or cooked food, because they attract rats',
    );
    expect(measureCoverage(FULL_TEXT, readWebVtt(COMPOSTING_VTT))?.coverage).toBe(1);
  });

  it('is not lowered by text the reference does not have', () => {
    expect(
      measureCoverage(
        `${FULL_TEXT} Our shop sells compost bins and garden forks.`,
        readWebVtt(COMPOSTING_VTT),
      )?.coverage,
    ).toBe(1);
  });

  it('does not measure a reference that is too short, or text in a script without spaces', () => {
    // Every captions file of the other fixture pages is one short cue.
    expect(
      measureCoverage('', '[Upbeat music] Planner keeps every project in one place.'),
    ).toBeUndefined();
    expect(
      contentWords('[Upbeat music] Planner keeps every project in one place.').size,
    ).toBeLessThan(MIN_REFERENCE_WORDS);
    expect(measureCoverage('堆肥の作り方', readWebVtt(COMPOSTING_VTT))).toBeUndefined();
  });

  // Measured on W3C ACT c5a4ea: its Failed Example 3 drops one sentence of the video, Passed
  // Example 3 has all of it. Their pages don't reference the captions file, so the engine can't
  // compare them; this only checks the thresholds on independent data.
  it('tells ACT c5a4ea Failed Example 3 from Passed Example 3 with the video’s captions', () => {
    const captions =
      "Web accessibility perspectives. Keyboard compatibility. Not being able to use your computer because your mouse doesn't work, is frustrating. Many people use only the keyboard to navigate websites. Either through preference or circumstance.";
    const failed =
      "Not being able to use your computer because your mouse doesn't work, is frustrating. Either through preference or circumstance. This is solved by keyboard compatibility. Keyboard compatibility is described in WCAG. See the video below to watch the same information again in video form.";
    const passed =
      "Not being able to use your computer because your mouse doesn't work, is frustrating. Many people use only the keyboard to navigate websites. Either through preference or circumstance. This is solved by keyboard compatibility. Keyboard compatibility is described in WCAG. See the video below to watch the same information again in video form.";
    const f = measureCoverage(failed, captions)!;
    const p = measureCoverage(passed, captions)!;
    expect(f.coverage).toBeLessThan(GAP_COVERAGE);
    expect(p.coverage).toBeGreaterThanOrEqual(GAP_COVERAGE);
    expect(findTextGap(failed, [{ source: 'captions', url: 'u', text: captions }])).toBeDefined();
    expect(findTextGap(passed, [{ source: 'captions', url: 'u', text: captions }])).toBeUndefined();
  });
});

describe('findTextGap', () => {
  const captions = (text: string) => [
    { source: 'captions' as const, url: '/composting.en.vtt', text: readWebVtt(text) },
  ];

  it('finds text that leaves out two of six steps, as a question', () => {
    const gap = findTextGap(SHORT_TEXT, captions(COMPOSTING_VTT));
    expect(gap?.source).toBe('captions');
    expect(gap?.strong).toBe(false);
  });

  it('finds nothing when the text has every step', () => {
    expect(findTextGap(FULL_TEXT, captions(COMPOSTING_VTT))).toBeUndefined();
  });

  it('calls a gap strong when less than half of a track is in the text', () => {
    const gap = findTextGap(
      'Start your compost heap on bare soil in a sunny corner of the garden. After about six months, dark crumbly compost is ready to spread on your beds.',
      captions(COMPOSTING_VTT),
    );
    expect(gap?.coverage).toBeLessThan(0.5);
    expect(gap?.strong).toBe(true);
  });

  it('never calls a gap strong for a linked transcript, or for texts that share almost nothing', () => {
    const transcript = [
      { source: 'transcript' as const, url: '/t.html', text: readWebVtt(COMPOSTING_VTT) },
    ];
    expect(findTextGap('Start your compost heap.', transcript)?.strong).toBe(false);
    // Another language (or another recording): a question, not `likely`.
    const spanish =
      'Empieza el montón de compost sobre tierra desnuda en un rincón soleado del jardín. Añade restos verdes, como peladuras de verdura, hojas de té y césped cortado.';
    expect(findTextGap(spanish, captions(COMPOSTING_VTT))?.strong).toBe(false);
  });

  it('ignores a small difference (fewer than five words missing)', () => {
    const almost = FULL_TEXT.replace('dark crumbly ', '');
    expect(findTextGap(almost, captions(COMPOSTING_VTT))).toBeUndefined();
  });
});

describe('comparableTrack', () => {
  it('compares captions and descriptions in the media language, or with no srclang', () => {
    expect(comparableTrack('captions', 'en-GB', 'en')).toBe(true);
    expect(comparableTrack('captions', '', 'en')).toBe(true);
    expect(comparableTrack('descriptions', 'en', '')).toBe(true);
    expect(comparableTrack('captions', 'fr', 'en')).toBe(false);
  });

  it('compares subtitles only when srclang names the media language', () => {
    expect(comparableTrack('subtitles', 'en', 'en-US')).toBe(true);
    expect(comparableTrack('subtitles', '', 'en')).toBe(false);
    expect(comparableTrack('subtitles', 'de', 'en')).toBe(false);
    expect(comparableTrack('chapters', 'en', 'en')).toBe(false);
    expect(comparableTrack('metadata', 'en', 'en')).toBe(false);
  });
});
