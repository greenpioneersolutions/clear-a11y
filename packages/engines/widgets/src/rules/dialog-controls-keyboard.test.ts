import {
  controlRole,
  dialogControlsKeyboardRule,
  evaluateDialogControls,
  type DialogControlsObservation,
} from './dialog-controls-keyboard.js';

const obs = (over: Partial<DialogControlsObservation> = {}): DialogControlsObservation => ({
  dialog: '#viewer',
  trigger: '#photo-1',
  controls: [
    { selector: '#close', name: 'Close', role: 'close' },
    { selector: '#prev', name: 'Previous photo', role: 'previous' },
    { selector: '#next', name: 'Next photo', role: 'next' },
    { selector: '#download', name: 'Download', role: 'other' },
  ],
  reached: ['#close', '#prev', '#next', '#download'],
  escapeCloses: null,
  arrowsMove: null,
  ...over,
});

describe('widgets/dialog-controls-keyboard', () => {
  it('has rule metadata', () => {
    expect(dialogControlsKeyboardRule.id).toBe('widgets/dialog-controls-keyboard');
    expect(dialogControlsKeyboardRule.wcag).toEqual(['2.1.1']);
  });

  it('accepts a dialog whose controls all take focus', () => {
    expect(evaluateDialogControls(obs())).toEqual([]);
  });

  it('leaves a dialog focus never entered to the focus rules', () => {
    expect(evaluateDialogControls(obs({ reached: [] }))).toEqual([]);
  });

  it('reports a close control Tab skips when Escape does not close either', () => {
    const [p] = evaluateDialogControls(
      obs({ reached: ['#prev', '#next', '#download'], escapeCloses: false }),
    );
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#close' });
    expect(p!.message).toContain('Escape does not close');
  });

  it('asks about a close control Tab skips when Escape closes', () => {
    const [p] = evaluateDialogControls(
      obs({ reached: ['#prev', '#next', '#download'], escapeCloses: true }),
    );
    expect(p).toMatchObject({ tier: 'needs-review', selector: '#close' });
    expect(p!.question).toMatch(/\?$/);
  });

  it('accepts previous and next controls whose job the arrow keys do', () => {
    expect(
      evaluateDialogControls(obs({ reached: ['#close', '#download'], arrowsMove: true })),
    ).toEqual([]);
  });

  it('reports previous and next controls when the arrows do nothing', () => {
    const found = evaluateDialogControls(
      obs({ reached: ['#close', '#download'], arrowsMove: false }),
    );
    expect(found.map((p) => [p.selector, p.tier])).toEqual([
      ['#prev', 'violation'],
      ['#next', 'violation'],
    ]);
  });

  it('reports any other control Tab skips', () => {
    const [p] = evaluateDialogControls(obs({ reached: ['#close', '#prev', '#next'] }));
    expect(p).toMatchObject({ tier: 'violation', selector: '#download' });
    expect(p!.message).toContain('"Download"');
  });
});

describe('controlRole', () => {
  it.each([
    ['Close', 'close'],
    ['Close photo viewer', 'close'],
    ['×', 'close'],
    ['Dismiss', 'close'],
    ['Previous photo', 'previous'],
    ['‹', 'previous'],
    ['Next', 'next'],
    ['→', 'next'],
    ['Download', 'other'],
    ['Exit full screen', 'other'],
    ['Cancel', 'close'],
    ['', 'other'],
  ])('%s is %s', (name, role) => {
    expect(controlRole(name)).toBe(role);
  });

  it('reads long names in bounded time', () => {
    expect(controlRole('a'.repeat(100_000))).toBe('other');
  });
});
