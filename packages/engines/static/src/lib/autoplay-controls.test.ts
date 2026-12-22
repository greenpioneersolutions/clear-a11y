import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  autoplayQuestionSelectors,
  hasStopControl,
  isStopControlName,
  settleAutoplayQuestions,
  type AutoplayControlsRead,
} from './autoplay-controls.js';

const finding = (
  selector: string,
  { tier = 'needs-review' as Tier, ruleId = 'static/no-autoplay-audio' } = {},
): Finding =>
  createFinding({
    ruleId,
    wcag: ['1.4.2'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'Video or audio elements do not autoplay audio',
    evidence: { data: { axeRule: ruleId.slice('static/'.length) } },
    ...(tier === 'needs-review' ? { question: 'Does it pass?' } : {}),
  });

const read = (over: Partial<AutoplayControlsRead> = {}): AutoplayControlsRead => ({
  nativeControls: false,
  controlsIt: false,
  names: [],
  ...over,
});

describe('autoplay with a stop control (static/no-autoplay-audio, ACT 80f0bf)', () => {
  it("lists axe's questions, not its violations", () => {
    expect(
      autoplayQuestionSelectors([
        finding('#video'),
        finding('#video'),
        finding('audio', { tier: 'violation' }),
        finding('#x', { ruleId: 'static/video-caption' }),
      ]),
    ).toEqual(['#video']);
  });

  it('reads control names that pause, stop, mute or set the volume', () => {
    for (const name of ['Pause', 'Stop the greeting', 'Mute', 'Unmute video', 'Volume'])
      expect(isStopControlName(name), name).toBe(true);
    for (const name of ['Play', 'Stopwatch', 'Muted colours', 'Next', ''])
      expect(isStopControlName(name), name).toBe(false);
  });

  it('reads a long adversarial name quickly', () => {
    const start = Date.now();
    isStopControlName(`${'pause'.repeat(50_000)}x`);
    isStopControlName(' '.repeat(100_000));
    expect(Date.now() - start).toBeLessThan(1_000);
  });

  it('counts native controls, aria-controls or a named button as a way to stop the sound', () => {
    expect(hasStopControl(read({ nativeControls: true }))).toBe(true);
    expect(hasStopControl(read({ controlsIt: true }))).toBe(true);
    expect(hasStopControl(read({ names: ['Play', 'Mute'] }))).toBe(true);
    expect(hasStopControl(read({ names: ['Play'] }))).toBe(false);
    expect(hasStopControl(read())).toBe(false);
    expect(hasStopControl(null)).toBe(false);
  });

  it('drops the question when the page can stop the sound and keeps it otherwise', () => {
    const out = settleAutoplayQuestions(
      [
        finding('#video'),
        finding('audio'),
        finding('#gone'),
        finding('#video', { tier: 'violation' }),
      ],
      new Map([
        ['#video', read({ names: ['Play', 'Mute'] })],
        ['audio', read()],
        ['#gone', null],
      ]),
    );
    expect(out.map((f) => [f.target.selector, f.tier])).toEqual([
      ['audio', 'needs-review'],
      ['#gone', 'needs-review'],
      ['#video', 'violation'],
    ]);
  });
});
