import {
  changesSameContent,
  detectMotionActuation,
  isMotionControl,
  motionActuationOutcome,
  motionActuationRule,
} from './motion-actuation.js';

describe('at/motion-actuation', () => {
  it('has rule metadata', () => {
    expect(motionActuationRule.id).toBe('at/motion-actuation');
    expect(motionActuationRule.wcag).toEqual(['2.5.4']);
    expect(motionActuationRule.tier).toBe('needs-review');
  });

  it('detects motion listeners registered on load', () => {
    expect(
      detectMotionActuation({ windowListeners: ['load', 'devicemotion', 'devicemotion'] }),
    ).toEqual(['devicemotion']);
    expect(detectMotionActuation({ windowListeners: ['deviceorientation'] })).toEqual([
      'deviceorientation',
    ]);
  });

  it('does not flag the correct pattern', () => {
    expect(detectMotionActuation({ windowListeners: ['resize', 'keydown'] })).toEqual([]);
  });
});

describe('at/motion-actuation after the probe', () => {
  const listeners = ['deviceorientation'];

  it('does not ask when simulated motion changes nothing on the page', () => {
    expect(motionActuationOutcome({ listeners, changed: [] })).toBeUndefined();
  });

  it('does not ask when a control does the same and a setting turns motion off', () => {
    expect(
      motionActuationOutcome({
        listeners,
        changed: ['#output'],
        alternative: 'Increase value',
        disable: 'Turn off tilt control',
      }),
    ).toBeUndefined();
  });

  it('asks about both halves when neither was found', () => {
    const r = motionActuationOutcome({ listeners, changed: ['#note-status'] });
    expect(r?.missing).toEqual(['control', 'disable']);
    expect(r?.question).toMatch(/normal control.*turned off\?$/);
    expect(r?.message).toContain('#note-status');
  });

  it('names what it found and asks about the rest', () => {
    const noOff = motionActuationOutcome({
      listeners,
      changed: ['#output'],
      alternative: 'Increase value',
    });
    expect(noOff?.missing).toEqual(['disable']);
    expect(noOff?.question).toMatch(/^"Increase value" changes the same content.*\?$/);
    const noControl = motionActuationOutcome({
      listeners,
      changed: ['#output'],
      disable: 'Disable motion actuation',
    });
    expect(noControl?.missing).toEqual(['control']);
    expect(noControl?.question).toMatch(/^"Disable motion actuation" turns .*normal control\?$/);
  });

  it('asks as before when the probe could not run', () => {
    const r = motionActuationOutcome({ listeners });
    expect(r?.missing).toEqual(['control', 'disable']);
    expect(r?.message).toContain('reacts to shaking or tilting');
  });

  it('compares what a click and motion changed', () => {
    expect(changesSameContent(['#output', '#slider'], ['#overlay', '#output'])).toBe(true);
    expect(changesSameContent(['#output'], ['#overlay'])).toBe(false);
    expect(changesSameContent(['#output'], [])).toBe(false);
  });

  it('recognises motion settings by name', () => {
    expect(isMotionControl('Disable Motion Actuation')).toBe(true);
    expect(isMotionControl('Tilt to adjust the value')).toBe(true);
    expect(isMotionControl('Shake to undo')).toBe(true);
    expect(isMotionControl('Undo')).toBe(false);
    expect(isMotionControl('Promotional emails')).toBe(false);
  });
});
