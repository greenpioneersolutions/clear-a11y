/**
 * Names of skip controls that go to the page's content, in more languages than English (SC 2.4.1).
 * One data file, so a translation is added in one place. English is matched by the patterns in
 * skip-link-broken.ts; the English entries here are the "skip past the navigation" wording that
 * the destination check would otherwise read as "goes to the navigation".
 *
 * Every language is matched on every page, whatever its `lang` says: pages often declare the wrong
 * language (a template's `lang="en"` on a French site), and these phrases are specific enough not
 * to turn up in other languages' link names.
 */
export interface SkipPhrases {
  /** Phrases that name a skip to the content when they appear anywhere in the name. */
  readonly phrases: readonly string[];
  /**
   * Names that count only as the whole name ("Contenu principal", like English "Main content").
   * A bare "Inhalt" or "Inhoud" is left out: in German and Dutch it also means "table of contents".
   */
  readonly exact: readonly string[];
}

export const SKIP_PHRASES: Readonly<Record<string, SkipPhrases>> = {
  en: {
    phrases: [
      'skip navigation',
      'skip nav',
      'skip main navigation',
      'skip the navigation',
      'skip menu',
      'skip main menu',
      'skip the menu',
      'skip header',
    ],
    exact: [],
  },
  fr: {
    phrases: [
      'aller au contenu',
      'passer au contenu',
      'accéder au contenu',
      'aller directement au contenu',
      'sauter la navigation',
      'passer la navigation',
      'éviter la navigation',
    ],
    exact: ['contenu principal'],
  },
  de: {
    phrases: [
      'zum inhalt',
      'zum hauptinhalt',
      'zum seiteninhalt',
      'direkt zum inhalt',
      'inhalt anspringen',
      'navigation überspringen',
      'menü überspringen',
    ],
    exact: ['hauptinhalt'],
  },
  es: {
    phrases: [
      'saltar al contenido',
      'ir al contenido',
      'pasar al contenido',
      'saltar a contenido',
      'saltar navegación',
      'saltar la navegación',
      'omitir navegación',
      'omitir la navegación',
    ],
    exact: ['contenido principal'],
  },
  it: {
    phrases: [
      'vai al contenuto',
      'salta al contenuto',
      'passa al contenuto',
      'vai ai contenuti',
      'salta ai contenuti',
      'salta la navigazione',
      'salta navigazione',
    ],
    exact: ['contenuto principale'],
  },
  nl: {
    phrases: [
      'naar de inhoud',
      'naar inhoud',
      'naar hoofdinhoud',
      'naar de hoofdinhoud',
      'direct naar inhoud',
      'spring naar inhoud',
      'navigatie overslaan',
      'sla navigatie over',
      'menu overslaan',
    ],
    exact: ['hoofdinhoud'],
  },
  pt: {
    phrases: [
      'ir para o conteúdo',
      'ir para conteúdo',
      'pular para o conteúdo',
      'pular para conteúdo',
      'saltar para o conteúdo',
      'saltar para conteúdo',
      'avançar para o conteúdo',
      'pular navegação',
      'saltar navegação',
      'pular a navegação',
    ],
    exact: ['conteúdo principal'],
  },
  ja: {
    phrases: [
      '本文へ',
      '本文に移動',
      '本文にジャンプ',
      '本文までスキップ',
      'メインコンテンツへ',
      'メインコンテンツに移動',
      'メインコンテンツにスキップ',
      'コンテンツへスキップ',
      'コンテンツにスキップ',
      'ナビゲーションをスキップ',
      'ナビゲーションを飛ばす',
    ],
    exact: ['本文', 'メインコンテンツ'],
  },
};

/** Longest name looked at: skip link names are short, and this bounds the work on page text. */
const MAX_NAME = 200;

/** Lowercase, one space between words, typographic apostrophes as plain ones, capped. */
export function normalizeName(name: string): string {
  return name
    .slice(0, MAX_NAME * 2)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
/** Scripts written without spaces between words: a phrase needs no word boundary there. */
const NO_SPACES = /[぀-ヿ㐀-鿿]/u;

/** True when `phrase` appears in `text` as whole words (both already normalized). */
export function containsPhrase(text: string, phrase: string): boolean {
  if (!phrase) return false;
  const bounded = !NO_SPACES.test(phrase);
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) {
    if (!bounded) return true;
    const before = at > 0 ? text.charAt(at - 1) : '';
    const after = text.charAt(at + phrase.length);
    if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) return true;
  }
  return false;
}

/**
 * True when the name of a link or button says, with a phrase from `SKIP_PHRASES`, that it skips to
 * the content: "Aller au contenu", "Zum Inhalt springen", "本文へスキップ", "Skip navigation".
 */
export function namesContentSkip(name: string): boolean {
  const text = normalizeName(name);
  if (!text) return false;
  return Object.values(SKIP_PHRASES).some(
    (lang) => lang.exact.includes(text) || lang.phrases.some((p) => containsPhrase(text, p)),
  );
}

/** Skip controls whose name says where they go, when that isn't the content. */
const NOT_CONTENT_SKIP = /\b(footer|bottom|end of (the )?page|top|search|nav|navigation|menu)\b/i;

/**
 * True when a working skip control counts as a way past the repeated block to the content.
 * "Skip to footer" or "Skip to search" goes elsewhere; "Skip navigation" and "Navigation
 * überspringen" skip past the navigation, so they go to the content.
 */
export function isContentSkip(name: string): boolean {
  if (namesContentSkip(name)) return true;
  return !NOT_CONTENT_SKIP.test(name.slice(0, MAX_NAME));
}

const NAMES_CONTENT = /\b(main|content)\b/i;

/**
 * True when a skip control's name says it goes to the content ("Skip to main content", "Jump to
 * content", "Aller au contenu", "Skip navigation"). The engine looks for the page's skip link past
 * its first three stops only by such names: "Jump to comments" further in is not the bypass.
 */
export function pointsAtContent(name: string): boolean {
  return namesContentSkip(name) || NAMES_CONTENT.test(name.slice(0, MAX_NAME));
}
