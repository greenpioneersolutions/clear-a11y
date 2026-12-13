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
  /** Library and database, for evidence (e.g. "eld 2.1.1 (small)"). */
  readonly name: string;
  /** ISO 639-1 codes the detector can recognise. */
  readonly languages: ReadonlySet<string>;
  detect(text: string): LanguageGuess;
}

/** Version of `eld` pinned in the pnpm catalog. */
const ELD_VERSION = '2.1.1';

let loading: Promise<LanguageDetector> | undefined;

/**
 * The default detector: `eld` (Efficient Language Detector, Apache-2.0), character n-grams for 60
 * languages, fully offline. The `small` database (~1.6 MB) is loaded the first time this is called
 * and shared afterwards. Rejects if the package can't be loaded; callers skip the checks then.
 */
export function loadLanguageDetector(): Promise<LanguageDetector> {
  loading ??= import('eld/small').then(({ eld }) => {
    // An isolated instance, so settings changed elsewhere in the process don't leak in.
    const instance = eld.newInstance();
    const languages = new Set(Object.values(instance.info().Languages));
    return {
      name: `eld ${ELD_VERSION} (small)`,
      languages,
      detect(text: string): LanguageGuess {
        const result = instance.detect(text);
        return {
          language: result.language,
          scores: result.getScores(),
          reliable: result.isReliable(),
        };
      },
    };
  });
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}
