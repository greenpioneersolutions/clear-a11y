import type { StepHint } from '../config.js';
import { describeHint, nameMatches } from '../match.js';
import type {
  Observation,
  PersonaAction,
  PersonaPlanner,
  VoiceChoice,
  VoiceObservation,
} from '../types.js';

/**
 * The words a sighted user would say for a hint: the shortest line on screen that matches it
 * (on a page with "Going" and "Not going", that is "Going"), else the hint's own name.
 */
export function phraseFor(hint: StepHint, screen: readonly string[]): string | undefined {
  const lines = screen
    .filter((l) => !l.startsWith('[field:') && nameMatches(l, hint))
    .sort((a, b) => a.length - b.length);
  return lines[0] ?? hint.name;
}

const pick = (numbers: readonly VoiceChoice[] | undefined, hint: StepHint) =>
  numbers?.find((c) => nameMatches(c.label, hint));

/**
 * Deterministic voice-control planner. For each hint it says "click <the words on screen>". When
 * the software activates the right control, it moves on (or dictates the text of a `type` hint).
 * When several controls match, it picks the right number. When nothing matches, or the wrong
 * control reacted, it says "show numbers" and looks for the control among the numbers. It gives up
 * when:
 * - the control is on screen but neither its words nor a number reach it: `not-exposed`;
 * - the words are not on screen at all: `target-not-found`;
 * - the right control was activated and nothing changed: `not-operable`.
 * It reads only its observations (the screen, what the software said, the numbers shown).
 */
export function createVoicePlanner(hints: readonly StepHint[]): PersonaPlanner {
  let index = 0;
  let phase: 'say' | 'said' | 'numbers' | 'typed' = 'say';
  let phrase = '';

  const advance = () => {
    index++;
    phase = 'say';
  };

  const step = (obs: VoiceObservation): PersonaAction => {
    if (index >= hints.length) return { type: 'done', reason: 'all steps completed' };
    const hint = hints[index]!;
    const label = describeHint(hint);

    if (phase === 'typed') {
      advance();
      return step(obs);
    }

    if (phase === 'say') {
      const words = phraseFor(hint, obs.screen);
      if (!words) {
        return {
          type: 'give_up',
          cause: 'target-not-found',
          reason: `Nothing on screen reads like ${label}, so there is nothing to say.`,
        };
      }
      phrase = words;
      phase = 'said';
      return { type: 'say', text: `click ${words}`, reason: `say what ${label} reads` };
    }

    const o = obs.outcome;
    if (o?.kind === 'activated') {
      if (nameMatches(o.label, hint) || nameMatches(o.name, hint)) {
        if (hint.action === 'type') {
          phase = 'typed';
          return { type: 'type', text: hint.text ?? '', reason: `dictate into ${label}` };
        }
        if (obs.changed) {
          advance();
          return step(obs);
        }
        return {
          type: 'give_up',
          cause: 'not-operable',
          reason: `Voice control clicked ${label}, but nothing changed.`,
        };
      }
      if (phase === 'said') {
        phase = 'numbers';
        return {
          type: 'say',
          text: 'show numbers',
          reason: `"click ${phrase}" clicked ${o.role} "${o.label || o.name}", not ${label}`,
        };
      }
    }

    if (o?.kind === 'choices') {
      const choice = pick(obs.numbers, hint);
      if (choice) {
        return { type: 'say', text: `click ${choice.n}`, reason: `number ${choice.n} is ${label}` };
      }
    }

    if (phase === 'said' && (o?.kind === 'no-match' || o?.kind === 'choices')) {
      phase = 'numbers';
      return {
        type: 'say',
        text: 'show numbers',
        reason: `"click ${phrase}" did not reach ${label}`,
      };
    }

    if (o?.kind === 'numbers') {
      const choice = pick(obs.numbers, hint);
      if (choice) {
        return { type: 'say', text: `click ${choice.n}`, reason: `number ${choice.n} is ${label}` };
      }
    }

    return {
      type: 'give_up',
      cause: 'not-exposed',
      reason: `"${phrase}" is on screen, but saying it does not reach ${label} and "show numbers" gives it no number.`,
    };
  };

  return {
    kind: 'deterministic',
    hintIndex: () => Math.min(index, hints.length - 1),
    async next(obs: Observation) {
      if (obs.constraint !== 'voice-control') {
        throw new Error('voice planner got a non-voice observation');
      }
      return step(obs);
    },
  };
}
