import {
  audioAutoplayNoControlRule,
  detectAudioAutoplayNoControl,
  MAX_FRAGMENT_LENGTH,
  playedSeconds,
  readMediaFragment,
  type AutoplayInput,
} from './audio-autoplay-no-control.js';

const input = (over: Partial<AutoplayInput> = {}): AutoplayInput => ({
  autoplay: true,
  muted: false,
  controls: false,
  loop: false,
  duration: null,
  stopControl: false,
  ...over,
});

describe('at/audio-autoplay-no-control', () => {
  it('has rule metadata', () => {
    expect(audioAutoplayNoControlRule.id).toBe('at/audio-autoplay-no-control');
    expect(audioAutoplayNoControlRule.wcag).toEqual(['1.4.2']);
    expect(audioAutoplayNoControlRule.tier).toBe('likely');
  });

  it('detects sound that starts by itself with no way to stop it', () => {
    expect(detectAudioAutoplayNoControl(input())).toBe(true);
    expect(detectAudioAutoplayNoControl(input({ loop: true, duration: 2 }))).toBe(true);
    expect(detectAudioAutoplayNoControl(input({ duration: 30 }))).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    expect(detectAudioAutoplayNoControl(input({ autoplay: false }))).toBe(false);
    expect(detectAudioAutoplayNoControl(input({ muted: true }))).toBe(false);
    expect(detectAudioAutoplayNoControl(input({ controls: true }))).toBe(false);
    expect(detectAudioAutoplayNoControl(input({ stopControl: true }))).toBe(false);
    expect(detectAudioAutoplayNoControl(input({ duration: 2 }))).toBe(false);
  });

  it('reads the played length from a media fragment (ACT 80f0bf, Passed Example 2)', () => {
    // video.mp4#t=8,10 plays two seconds of a longer video.
    expect(detectAudioAutoplayNoControl(input({ duration: 60, playedLength: 2 }))).toBe(false);
    expect(detectAudioAutoplayNoControl(input({ duration: null, playedLength: 3 }))).toBe(false);
    // A fragment that plays longer, a loop, or no fragment: still reported.
    expect(detectAudioAutoplayNoControl(input({ duration: 60, playedLength: 20 }))).toBe(true);
    expect(detectAudioAutoplayNoControl(input({ playedLength: 2, loop: true }))).toBe(true);
    expect(detectAudioAutoplayNoControl(input({ duration: 60, playedLength: null }))).toBe(true);
  });
});

describe('readMediaFragment', () => {
  it('reads start and end in seconds', () => {
    expect(readMediaFragment('https://x.test/video.mp4#t=8,10')).toEqual({ start: 8, end: 10 });
    expect(readMediaFragment('/a.mp3#t=npt:1.5,4')).toEqual({ start: 1.5, end: 4 });
    expect(readMediaFragment('#t=,3')).toEqual({ start: 0, end: 3 });
    expect(readMediaFragment('#t=10')).toEqual({ start: 10, end: null });
    expect(readMediaFragment('#t=10.')).toEqual({ start: 10, end: null });
  });

  it('reads mm:ss and hh:mm:ss times', () => {
    expect(readMediaFragment('#t=01:05,01:07')).toEqual({ start: 65, end: 67 });
    expect(readMediaFragment('#t=1:00:00,1:00:02.5')).toEqual({ start: 3600, end: 3602.5 });
  });

  it('takes the last valid t dimension among others, percent-decoded', () => {
    expect(readMediaFragment('#xywh=0,0,10,10&t=2,4')).toEqual({ start: 2, end: 4 });
    expect(readMediaFragment('#t=2,4&t=5,30')).toEqual({ start: 5, end: 30 });
    expect(readMediaFragment('#t=2,4&t=oops')).toEqual({ start: 2, end: 4 });
    expect(readMediaFragment('#t=npt%3A8%2C10')).toEqual({ start: 8, end: 10 });
  });

  it('returns null for no fragment or one it cannot read', () => {
    for (const url of [
      'video.mp4',
      '',
      '#',
      '#t=',
      '#t=,',
      '#t=10,',
      '#t=10,5',
      '#t=5,5',
      '#t=a,b',
      '#t=-1,2',
      '#t=1e3',
      '#t=1:5',
      '#t=00:60',
      '#t=1:2:3:4',
      '#t=smpte:00:00:01:00,00:00:02:00',
      '#t=clock:2026-12-22T10:00:00Z',
      '#t=%E0%A4%A',
      '#track=audio',
    ])
      expect(readMediaFragment(url), url).toBeNull();
  });

  it('reads only the first MAX_FRAGMENT_LENGTH characters after the #', () => {
    const late = `#${'x=1&'.repeat(MAX_FRAGMENT_LENGTH)}t=0,1`;
    expect(readMediaFragment(late)).toBeNull();
  });

  it('stays fast on long adversarial input', () => {
    const inputs = [
      `#t=${'1'.repeat(200_000)}`,
      `#t=${'1:'.repeat(100_000)}`,
      `#t=${'1.'.repeat(100_000)},2`,
      `#${'t=,'.repeat(100_000)}`,
      `#${'&'.repeat(200_000)}`,
      `${'#'.repeat(200_000)}t=1,2`,
      `${'a'.repeat(200_000)}#t=${'0'.repeat(150)}1,2`,
    ];
    const start = Date.now();
    for (const url of inputs) readMediaFragment(url);
    playedSeconds(inputs, 60);
    expect(Date.now() - start).toBeLessThan(1_000);
  });
});

describe('playedSeconds', () => {
  it('is the longest range across the sources the browser may pick', () => {
    expect(playedSeconds(['#t=8,10', '#t=8,10'], 30)).toBe(2);
    expect(playedSeconds(['#t=8,10', '#t=0,5'], 30)).toBe(5);
    expect(playedSeconds(['#t=8,10'], null)).toBe(2);
  });

  it('runs an open range to the end of the media, and clips a range past it', () => {
    expect(playedSeconds(['#t=28'], 30)).toBe(2);
    expect(playedSeconds(['#t=28'], null)).toBeNull();
    expect(playedSeconds(['#t=1,100'], 3)).toBe(2);
    expect(playedSeconds(['#t=40,50'], 30)).toBe(0);
  });

  it('is null when no source limits what plays', () => {
    expect(playedSeconds([], 30)).toBeNull();
    expect(playedSeconds([''], 30)).toBeNull();
    // One source plays it all, so the whole media may play.
    expect(playedSeconds(['#t=8,10', ''], 30)).toBeNull();
  });
});
