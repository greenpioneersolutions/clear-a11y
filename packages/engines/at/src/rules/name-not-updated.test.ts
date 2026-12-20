import { detectStaleName, nameNotUpdatedRule, type NameStep } from './name-not-updated.js';

const step = (over: Partial<NameStep> = {}): NameStep => ({
  name: 'Play',
  text: 'Play',
  icon: '',
  state: '',
  ...over,
});

describe('at/name-not-updated', () => {
  it('has rule metadata', () => {
    expect(nameNotUpdatedRule.id).toBe('at/name-not-updated');
    expect(nameNotUpdatedRule.wcag).toEqual(['4.1.2']);
    expect(nameNotUpdatedRule.tier).toBe('likely');
  });

  it('detects visible text that changes while aria-label keeps the old word', () => {
    expect(detectStaleName([step(), step({ text: 'Pause' }), step()])).toEqual({
      kind: 'text',
      name: 'Play',
      before: 'Play',
      after: 'Pause',
    });
  });

  it('detects an icon-only button whose icon swaps while the name stays', () => {
    expect(
      detectStaleName([
        step({ text: '', icon: 'svg:play' }),
        step({ text: '', icon: 'svg:pause' }),
        step({ text: '', icon: 'svg:play' }),
      ]),
    ).toEqual({ kind: 'icon', name: 'Play', before: '', after: '' });
  });

  it('does not flag a name that follows the label', () => {
    expect(detectStaleName([step(), step({ name: 'Pause', text: 'Pause' }), step()])).toBeNull();
  });

  it('does not flag a change that a state attribute already tells', () => {
    expect(
      detectStaleName([
        step({ name: 'Menu', text: '', icon: 'bars', state: 'aria-expanded=false' }),
        step({ name: 'Menu', text: '', icon: 'cross', state: 'aria-expanded=true' }),
        step({ name: 'Menu', text: '', icon: 'bars', state: 'aria-expanded=false' }),
      ]),
    ).toBeNull();
  });

  it('does not flag a one-off confirmation that does not change back', () => {
    expect(
      detectStaleName([
        step({ name: 'Copy code', text: 'Copy' }),
        step({ name: 'Copy code', text: 'Copied!' }),
        step({ name: 'Copy code', text: 'Copied!' }),
      ]),
    ).toBeNull();
  });

  it('leaves a name that never matched its label to label-in-name', () => {
    expect(
      detectStaleName([
        step({ name: 'Toggle playback', text: 'Play' }),
        step({ name: 'Toggle playback', text: 'Pause' }),
        step({ name: 'Toggle playback', text: 'Play' }),
      ]),
    ).toBeNull();
  });

  it('does not flag a button with no name, or with no change', () => {
    expect(
      detectStaleName([step({ name: '' }), step({ name: '', text: 'Pause' }), step({ name: '' })]),
    ).toBeNull();
    expect(detectStaleName([step(), step(), step()])).toBeNull();
  });

  it('needs all three reads', () => {
    expect(detectStaleName([step(), step({ text: 'Pause' })])).toBeNull();
  });

  it('handles long adversarial text quickly', () => {
    const long = `${'a '.repeat(20_000)}!`;
    const start = Date.now();
    detectStaleName([step({ text: long }), step({ text: `${long}b` }), step({ text: long })]);
    expect(Date.now() - start).toBeLessThan(1_000);
  });
});
