import { validateAction, parseModelAction } from './actions.js';
import { StepHintSchema, type StepHintInput } from './config.js';
import { createVoicePlanner, phraseFor } from './planners/voice.js';
import { heardText } from './run-persona.js';
import type { VoiceChoice, VoiceObservation, VoiceOutcome } from './types.js';
import { parseVoiceCommand, resolveSpoken } from './voice.js';

const hints = (...h: StepHintInput[]) => h.map((x) => StepHintSchema.parse(x));

const voice = (
  screen: string[],
  extra: { outcome?: VoiceOutcome; numbers?: VoiceChoice[]; changed?: boolean } = {},
): VoiceObservation => ({
  constraint: 'voice-control',
  url: 'http://x/',
  screen,
  changed: extra.changed ?? false,
  ...(extra.outcome ? { outcome: extra.outcome, heard: heardText(extra.outcome) } : {}),
  ...(extra.numbers ? { numbers: extra.numbers } : {}),
});

describe('parseVoiceCommand', () => {
  it.each([
    ['click Pay now', { kind: 'click', phrase: 'Pay now' }],
    ['  Tap   Going ', { kind: 'click', phrase: 'Going' }],
    ['show numbers', { kind: 'show-numbers' }],
    ['Show Numbers', { kind: 'show-numbers' }],
    ['click 3', { kind: 'number', n: 3 }],
    ['choose 12', { kind: 'number', n: 12 }],
    ['7', { kind: 'number', n: 7 }],
  ])('understands %j', (text, expected) => {
    expect(parseVoiceCommand(text)).toEqual(expected);
  });

  it.each(['open the menu', 'click', 'click !!!', ''])('does not understand %j', (text) => {
    expect(parseVoiceCommand(text)).toBeUndefined();
  });
});

describe('resolveSpoken', () => {
  const t = (name: string) => ({ name });

  it('prefers an exact name over one that starts with or contains the words', () => {
    expect(resolveSpoken('going', [t('Not going'), t('Going'), t('Going later')])).toEqual([
      t('Going'),
    ]);
  });

  it('returns every control that matches equally well', () => {
    expect(resolveSpoken('edit', [t('Edit'), t('Edit')])).toHaveLength(2);
  });

  it('matches whole words, ignoring case and punctuation', () => {
    expect(resolveSpoken('pay', [t('Payment options')])).toEqual([]);
    expect(resolveSpoken('PAY NOW!', [t('pay now')])).toEqual([t('pay now')]);
  });
});

describe('voice actions', () => {
  it('lets only the voice-control persona speak, and only real commands', () => {
    expect(validateAction({ type: 'say', text: 'click Going' }, 'voice-control')).toBeUndefined();
    expect(validateAction({ type: 'say', text: 'hello there' }, 'voice-control')).toMatch(
      /not a command/,
    );
    expect(validateAction({ type: 'say', text: 'click Going' }, 'keyboard-only')).toMatch(
      /cannot speak/,
    );
    expect(validateAction({ type: 'press', key: 'Tab' }, 'voice-control')).toMatch(
      /cannot press keys/,
    );
  });

  it('parses a model "say" action', () => {
    const parsed = parseModelAction(
      JSON.stringify({ action: 'say', text: 'show numbers', reason: 'no match' }),
      'voice-control',
    );
    expect(parsed).toEqual({
      ok: true,
      action: { type: 'say', text: 'show numbers', reason: 'no match' },
    });
  });
});

describe('phraseFor', () => {
  it('picks the shortest line on screen that reads like the hint', () => {
    const [hint] = hints({ namePattern: '^going$' });
    expect(phraseFor(hint!, ['Will you come?', 'Going', 'Not going', 'Maybe'])).toBe('Going');
  });

  it('falls back to the hint name when nothing on screen matches', () => {
    const [hint] = hints({ name: 'Pay now' });
    expect(phraseFor(hint!, ['Basket'])).toBe('Pay now');
  });
});

describe('deterministic voice planner', () => {
  const screen = ['Picnic', 'Going', 'Not going', 'Maybe'];

  it('says what it sees and finishes when the right control reacts', async () => {
    const p = createVoicePlanner(hints({ name: 'Going' }));
    expect(await p.next(voice(screen), [])).toMatchObject({ type: 'say', text: 'click Going' });
    const activated: VoiceOutcome = {
      kind: 'activated',
      role: 'button',
      name: 'Going',
      label: 'Going',
    };
    expect(await p.next(voice(screen, { outcome: activated, changed: true }), [])).toMatchObject({
      type: 'done',
    });
  });

  it('falls back to "show numbers" when nothing matches, then picks the number', async () => {
    const p = createVoicePlanner(hints({ name: 'Going' }));
    await p.next(voice(screen), []);
    expect(
      await p.next(voice(screen, { outcome: { kind: 'no-match', phrase: 'Going' } }), []),
    ).toMatchObject({ type: 'say', text: 'show numbers' });
    const numbers = [
      { n: 1, role: 'button', label: 'Going' },
      { n: 2, role: 'button', label: 'Not going' },
    ];
    expect(
      await p.next(voice(screen, { outcome: { kind: 'numbers', count: 2 }, numbers }), []),
    ).toMatchObject({ type: 'say', text: 'click 1' });
  });

  it('gives up with not-exposed when neither the words nor a number reach the control', async () => {
    const p = createVoicePlanner(hints({ namePattern: '^going$' }));
    await p.next(voice(screen), []);
    // "click Going" only reaches "Not going" (a contains match): the wrong control.
    const wrong: VoiceOutcome = {
      kind: 'activated',
      role: 'button',
      name: 'Not going',
      label: 'Not going',
    };
    expect(await p.next(voice(screen, { outcome: wrong, changed: true }), [])).toMatchObject({
      type: 'say',
      text: 'show numbers',
    });
    const numbers = [
      { n: 1, role: 'button', label: 'Not going' },
      { n: 2, role: 'button', label: 'Maybe' },
    ];
    expect(
      await p.next(voice(screen, { outcome: { kind: 'numbers', count: 2 }, numbers }), []),
    ).toMatchObject({ type: 'give_up', cause: 'not-exposed' });
  });

  it('picks the right number among several matches', async () => {
    const p = createVoicePlanner(hints({ name: 'Edit address' }));
    await p.next(voice(['Edit', 'Edit address']), []);
    const numbers = [
      { n: 1, role: 'button', label: 'Edit' },
      { n: 2, role: 'button', label: 'Edit address' },
    ];
    expect(
      await p.next(
        voice(['Edit'], {
          outcome: { kind: 'choices', phrase: 'Edit address', count: 2 },
          numbers,
        }),
        [],
      ),
    ).toMatchObject({ type: 'say', text: 'click 2' });
  });

  it('dictates into a field once it is focused', async () => {
    const p = createVoicePlanner(hints({ name: 'Email', action: 'type', text: 'a@example.test' }));
    await p.next(voice(['Email']), []);
    const activated: VoiceOutcome = {
      kind: 'activated',
      role: 'textbox',
      name: 'Email',
      label: 'Email',
    };
    expect(await p.next(voice(['Email'], { outcome: activated }), [])).toMatchObject({
      type: 'type',
      text: 'a@example.test',
    });
    expect(await p.next(voice(['Email'], { changed: true }), [])).toMatchObject({ type: 'done' });
  });

  it('reports a control that is activated but does nothing (not-operable)', async () => {
    const p = createVoicePlanner(hints({ name: 'Going' }));
    await p.next(voice(screen), []);
    const activated: VoiceOutcome = {
      kind: 'activated',
      role: 'button',
      name: 'Going',
      label: 'Going',
    };
    expect(await p.next(voice(screen, { outcome: activated }), [])).toMatchObject({
      type: 'give_up',
      cause: 'not-operable',
    });
  });

  it('refuses observations from another persona', async () => {
    const p = createVoicePlanner(hints({ name: 'Going' }));
    await expect(
      p.next(
        { constraint: 'keyboard-only', url: 'x', focused: null, screen: [], changed: false },
        [],
      ),
    ).rejects.toThrow(/non-voice/);
  });
});

describe('heardText', () => {
  it('tells the persona what the software did, in words', () => {
    expect(heardText({ kind: 'no-match', phrase: 'Going' })).toBe('nothing called "Going"');
    expect(heardText({ kind: 'choices', phrase: 'Edit', count: 3 })).toMatch(/3 controls/);
    expect(heardText({ kind: 'numbers', count: 4 })).toBe('showing numbers 1 to 4');
  });
});
