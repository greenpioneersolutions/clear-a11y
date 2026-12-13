/**
 * Offline language detection for the content-language rules (#136). The rules only see this
 * interface, so the library behind it can be swapped without touching them.
 */

/** What a detector thinks a piece of text is written in. */
export interface LanguageGuess {
  /** ISO 639-1 code of the most likely language, or '' when the detector can't tell. */
  language: string;
  /** Score per language the detector considered, higher is more likely. Missing means not considered. */
  scores: Readonly<Record<string, number>>;
  /** The detector's own call: enough evidence in the text and a clear winner. */
  reliable: boolean;
}

export interface LanguageDetector {
  /** Library and database, for evidence (e.g. "eld (small database)"). */
  readonly name: string;
  /** ISO 639-1 codes the detector can recognise. */
  readonly languages: ReadonlySet<string>;
  /** Judges the whole text, however long (long text is read in windows and the results combined). */
  detect(text: string): LanguageGuess;
}

/**
 * eld reads only about the first 350 bytes of what it is given (it cuts at the first space after
 * 350 UTF-8 bytes), so longer text is split into windows below that.
 */
export const WINDOW_BYTES = 320;
/** Windows judged per text at most (about 6,000 Latin characters). */
export const MAX_WINDOWS = 20;
/** Share of the text (by letters) whose windows must agree, reliably, on the winner. */
const AGREEMENT = 0.6;

const encoder = new TextEncoder();
const bytesOf = (s: string) => encoder.encode(s).length;
const lettersOf = (s: string) => s.match(/\p{L}/gu)?.length ?? 0;

/**
 * Splits text into windows of at most `maxBytes` UTF-8 bytes, at spaces where it can (text with no
 * spaces, such as Chinese or Japanese, is cut between characters). At most `maxWindows`.
 */
export function windowsOf(
  text: string,
  maxBytes = WINDOW_BYTES,
  maxWindows = MAX_WINDOWS,
): string[] {
  const out: string[] = [];
  let current = '';
  const push = () => {
    if (current.trim()) out.push(current.trim());
    current = '';
  };
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    const joined = current ? `${current} ${word}` : word;
    if (bytesOf(joined) <= maxBytes) {
      current = joined;
      continue;
    }
    push();
    if (out.length >= maxWindows) return out;
    // A single word longer than a window: cut it between characters.
    let piece = '';
    for (const ch of word) {
      if (bytesOf(piece + ch) > maxBytes) {
        out.push(piece);
        if (out.length >= maxWindows) return out;
        piece = '';
      }
      piece += ch;
    }
    current = piece;
  }
  push();
  return out.slice(0, maxWindows);
}

/**
 * Combines the guesses for each window of one text: scores are averaged, weighted by each window's
 * letters (a language a window didn't score counts as 0). The winner is reliable when windows
 * holding at least 60% of the letters reliably chose it.
 */
export function combineGuesses(
  parts: Array<{ guess: LanguageGuess; letters: number }>,
): LanguageGuess {
  const total = parts.reduce((n, p) => n + p.letters, 0);
  const none: LanguageGuess = { language: '', scores: {}, reliable: false };
  if (!parts.length || total === 0) return none;
  if (parts.length === 1) return parts[0]?.guess ?? none;
  const scores: Record<string, number> = {};
  for (const { guess, letters } of parts)
    for (const [lang, score] of Object.entries(guess.scores))
      scores[lang] = (scores[lang] ?? 0) + (score * letters) / total;
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const language = ranked[0]?.[0] ?? '';
  const agreeing = parts
    .filter((p) => p.guess.reliable && p.guess.language === language)
    .reduce((n, p) => n + p.letters, 0);
  return { language, scores, reliable: language !== '' && agreeing / total >= AGREEMENT };
}

let loading: Promise<LanguageDetector> | undefined;

/**
 * The default detector: `eld` (Efficient Language Detector, Apache-2.0), character n-grams for 60
 * languages, fully offline. The `small` database (~1.6 MB on disk, ~50 MB in memory) is loaded the
 * first time this is called and kept for the life of the process. Rejects if the package can't be
 * loaded; callers skip the checks then.
 */
export function loadLanguageDetector(): Promise<LanguageDetector> {
  loading ??= import('eld/small').then(({ eld }) => {
    // An isolated instance, so settings changed elsewhere in the process don't leak in.
    const instance = eld.newInstance();
    const languages = new Set(Object.values(instance.info().Languages));
    const one = (text: string): LanguageGuess => {
      const result = instance.detect(text);
      return {
        language: result.language,
        scores: result.getScores(),
        reliable: result.isReliable(),
      };
    };
    return {
      name: 'eld (small database)',
      languages,
      detect(text: string): LanguageGuess {
        const windows = windowsOf(text);
        if (windows.length <= 1) return one(windows[0] ?? text);
        return combineGuesses(windows.map((w) => ({ guess: one(w), letters: lettersOf(w) })));
      },
    };
  });
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}
