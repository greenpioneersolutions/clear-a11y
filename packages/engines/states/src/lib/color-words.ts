import type { HueName } from '@clear-a11y/core';

/**
 * Colour words, action words and control nouns per language, for states/color-coded-content.
 * Each table lists the inflected forms in full (French "vert, verte, verts, vertes", German "grün,
 * grüne, grünen..."), so matching is a lookup of whole words: no stemming, no patterns.
 */

/** The kinds of control an instruction can point at by colour. */
export type ControlKind = 'button' | 'link' | 'tab' | 'option';

type Row = [hues: readonly HueName[], forms: string];

interface Language {
  /** Colour words: hue names, then every form, separated by spaces. */
  colors: readonly Row[];
  /** Action words that start an instruction ("press", "cliquez", "drücken"). */
  verbs: string;
  /** Control nouns per kind. */
  nouns: Partial<Record<ControlKind, string>>;
  /**
   * The colour word follows the noun ("le bouton vert", "el botón verde"), so an instruction can
   * also read noun then colour. In English, German and Dutch the colour comes first.
   */
  colorAfterNoun?: boolean;
  /** English colour words that are ordinary words in this language (Spanish "red" is a network). */
  falseFriends?: readonly string[];
}

const RED: HueName[] = ['red'];
const ORANGE: HueName[] = ['orange'];
const YELLOW: HueName[] = ['yellow'];
const GOLD: HueName[] = ['yellow', 'orange'];
const GREEN: HueName[] = ['green'];
const BLUE: HueName[] = ['blue'];
const TEAL: HueName[] = ['blue', 'green'];
const PURPLE: HueName[] = ['purple'];
const PINK: HueName[] = ['pink'];
const BROWN: HueName[] = ['brown'];

const LANGUAGES: Record<string, Language> = {
  en: {
    colors: [
      [RED, 'red reds reddish crimson scarlet'],
      [ORANGE, 'orange'],
      [['orange', 'yellow'], 'amber'],
      [YELLOW, 'yellow'],
      [GOLD, 'gold golden'],
      [GREEN, 'green greens greenish'],
      [BLUE, 'blue blues bluish cyan navy'],
      [TEAL, 'teal turquoise'],
      [PURPLE, 'purple violet'],
      [['purple', 'pink'], 'magenta'],
      [PINK, 'pink'],
      [['brown', 'orange'], 'brown'],
    ],
    verbs: 'click press tap select choose use hit follow pick push activate',
    nouns: {
      button: 'button buttons',
      link: 'link links',
      tab: 'tab tabs',
      option: 'option options',
    },
  },
  fr: {
    colors: [
      [RED, 'rouge rouges rougeâtre écarlate écarlates vermillon'],
      [ORANGE, 'orange oranges orangé orangée orangés orangées'],
      [YELLOW, 'jaune jaunes'],
      [GOLD, 'doré dorée dorés dorées'],
      [GREEN, 'vert verte verts vertes verdâtre'],
      [BLUE, 'bleu bleue bleus bleues bleuâtre azur cyan'],
      [TEAL, 'turquoise turquoises'],
      [PURPLE, 'violet violette violets violettes pourpre pourpres mauve mauves'],
      [PINK, 'rose roses'],
      [BROWN, 'marron marrons brun brune bruns brunes'],
    ],
    verbs:
      'cliquez cliquer clique touchez toucher touche appuyez appuyer appuie sélectionnez sélectionner sélectionne choisissez choisir choisis utilisez utiliser utilise suivez suivre activez activer',
    nouns: {
      button: 'bouton boutons',
      link: 'lien liens',
      tab: 'onglet onglets',
      option: 'option options',
    },
    colorAfterNoun: true,
  },
  de: {
    colors: [
      [RED, 'rot rote roten roter rotes rotem rötlich rötliche rötlichen'],
      [
        ORANGE,
        'orange orangene orangenen orangener orangenes orangefarben orangefarbene orangefarbenen orangefarbener orangefarbenes',
      ],
      [YELLOW, 'gelb gelbe gelben gelber gelbes gelbem'],
      [GOLD, 'golden goldene goldenen goldener goldenes'],
      [GREEN, 'grün grüne grünen grüner grünes grünem'],
      [BLUE, 'blau blaue blauen blauer blaues blauem'],
      [TEAL, 'türkis türkise türkisen türkiser türkises türkisfarben'],
      [PURPLE, 'lila violett violette violetten violetter violettes'],
      [PINK, 'rosa pink'],
      [BROWN, 'braun braune braunen brauner braunes braunem'],
    ],
    verbs:
      'klicken klicke klick drücken drücke drück tippen tippe tipp wählen wähle wähl auswählen benutzen benutze nutzen nutze verwenden verwende betätigen betätige folgen folge',
    nouns: {
      button: 'schaltfläche schaltflächen button buttons taste tasten knopf knöpfe',
      link: 'link links verknüpfung verknüpfungen',
      tab: 'registerkarte registerkarten reiter tab tabs',
      option: 'option optionen',
    },
  },
  nl: {
    colors: [
      [RED, 'rood rode'],
      [ORANGE, 'oranje'],
      [YELLOW, 'geel gele'],
      [GOLD, 'goud gouden'],
      [GREEN, 'groen groene'],
      [BLUE, 'blauw blauwe'],
      [TEAL, 'turquoise turkoois turkooizen'],
      [PURPLE, 'paars paarse violet violette'],
      [PINK, 'roze'],
      [BROWN, 'bruin bruine'],
    ],
    verbs:
      'klik klikken druk drukken tik tikken kies kiezen selecteer selecteren gebruik gebruiken volg volgen activeer activeren',
    nouns: {
      button: 'knop knoppen button buttons',
      link: 'link links koppeling koppelingen',
      tab: 'tabblad tabbladen tab tabs',
      option: 'optie opties',
    },
    falseFriends: ['red'],
  },
  es: {
    colors: [
      [RED, 'rojo roja rojos rojas'],
      [ORANGE, 'naranja naranjas anaranjado anaranjada anaranjados anaranjadas'],
      [YELLOW, 'amarillo amarilla amarillos amarillas'],
      [GOLD, 'dorado dorada dorados doradas'],
      [GREEN, 'verde verdes'],
      [BLUE, 'azul azules celeste celestes'],
      [TEAL, 'turquesa turquesas'],
      [PURPLE, 'morado morada morados moradas violeta violetas púrpura púrpuras lila lilas'],
      [PINK, 'rosa rosas rosado rosada rosados rosadas'],
      [BROWN, 'marrón marrones'],
    ],
    verbs:
      'haga haz clic clica pulse pulsa pulsar presione presiona presionar toque toca tocar seleccione selecciona seleccionar elija elige elegir use usa usar siga sigue seguir active activa activar',
    nouns: {
      button: 'botón boton botones',
      link: 'enlace enlaces vínculo vínculos',
      tab: 'pestaña pestañas',
      option: 'opción opcion opciones',
    },
    colorAfterNoun: true,
    falseFriends: ['red'],
  },
  pt: {
    colors: [
      [RED, 'vermelho vermelha vermelhos vermelhas'],
      [ORANGE, 'laranja laranjas alaranjado alaranjada alaranjados alaranjadas'],
      [YELLOW, 'amarelo amarela amarelos amarelas'],
      [GOLD, 'dourado dourada dourados douradas'],
      [GREEN, 'verde verdes'],
      [BLUE, 'azul azuis'],
      [TEAL, 'turquesa turquesas'],
      [PURPLE, 'roxo roxa roxos roxas violeta violetas púrpura púrpuras lilás'],
      [PINK, 'rosa rosas rosado rosada rosados rosadas'],
      [BROWN, 'marrom marrons castanho castanha castanhos castanhas'],
    ],
    verbs:
      'clique clica clicar pressione pressiona pressionar toque toca tocar selecione seleciona selecionar escolha escolhe escolher use usa usar carregue siga segue seguir ative ativa ativar',
    nouns: {
      button: 'botão botao botões botoes',
      link: 'link links ligação ligações',
      tab: 'aba abas separador separadores',
      option: 'opção opcao opções opcoes',
    },
    colorAfterNoun: true,
  },
  it: {
    colors: [
      [RED, 'rosso rossa rossi rosse'],
      [ORANGE, 'arancione arancioni arancio'],
      [YELLOW, 'giallo gialla gialli gialle'],
      [GOLD, 'dorato dorata dorati dorate'],
      [GREEN, 'verde verdi'],
      [BLUE, 'blu azzurro azzurra azzurri azzurre'],
      [TEAL, 'turchese turchesi'],
      [PURPLE, 'viola porpora'],
      [PINK, 'rosa'],
      [BROWN, 'marrone marroni'],
    ],
    verbs:
      'clicca cliccare clicchi fai faccia clic premi premere prema tocca toccare tocchi seleziona selezionare selezioni scegli scegliere scelga usa usare usi segui seguire attiva attivare',
    nouns: {
      button: 'pulsante pulsanti bottone bottoni tasto tasti',
      link: 'link collegamento collegamenti',
      tab: 'scheda schede',
      option: 'opzione opzioni',
    },
    colorAfterNoun: true,
  },
};

/**
 * Words dropped when the text's language is unknown: they are also common words or names in
 * another language ("rose" and "rot" in English, "Rosa", "Lila", the "viola" an orchestra plays,
 * the English "taste"). On a page that says its language, that language's words all count.
 */
const UNKNOWN_LANGUAGE_SKIP = new Set([
  'rose',
  'roses',
  'rot',
  'rote',
  'rode',
  'rosa',
  'rosas',
  'viola',
  'lila',
  'lilas',
  'celeste',
  'celestes',
  'taste',
  'tasten',
]);

/** The languages with word lists, as primary language subtags. */
export const COLOR_WORD_LANGUAGES = Object.keys(LANGUAGES);

interface Lexicon {
  colors: Map<string, readonly HueName[]>;
  verbs: Set<string>;
  /** Nouns the colour comes before ("the green button", "die grüne Taste"). */
  nouns: Map<string, ControlKind>;
  /** Nouns the colour can come after ("le bouton vert"). */
  nounsBeforeColor: Map<string, ControlKind>;
}

const split = (forms: string) => forms.split(' ').filter(Boolean);

function addLanguage(lex: Lexicon, lang: Language, skip: ReadonlySet<string>): void {
  for (const [hues, forms] of lang.colors) {
    for (const w of split(forms)) {
      if (skip.has(w)) continue;
      const prev = lex.colors.get(w) ?? [];
      lex.colors.set(w, [...new Set([...prev, ...hues])]);
    }
  }
  for (const w of split(lang.verbs)) if (!skip.has(w)) lex.verbs.add(w);
  for (const [kind, forms] of Object.entries(lang.nouns) as [ControlKind, string][]) {
    for (const w of split(forms)) {
      if (skip.has(w)) continue;
      lex.nouns.set(w, kind);
      if (lang.colorAfterNoun) lex.nounsBeforeColor.set(w, kind);
    }
  }
}

const emptyLexicon = (): Lexicon => ({
  colors: new Map(),
  verbs: new Set(),
  nouns: new Map(),
  nounsBeforeColor: new Map(),
});

const lexicons = new Map<string, Lexicon>();

/**
 * Pure: the language key for a `lang` value: its primary subtag when there is a word list for it
 * ("fr-CA" is `fr`), `unknown` when `lang` is missing or empty, and `other` for languages without
 * a list (their pages are read with the English words, as before).
 */
export function colorWordLanguage(lang: string | undefined): string {
  const primary = (lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (!primary) return 'unknown';
  return Object.prototype.hasOwnProperty.call(LANGUAGES, primary) ? primary : 'other';
}

/**
 * The words that count in text of language `lang`:
 * - English: the English words;
 * - another language with a list: its words plus the English ones, less the English words that
 *   mean something else in it (Spanish and Dutch "red");
 * - unknown (no `lang`): every list, less the words that are also common words elsewhere;
 * - any other language: the English words.
 */
function lexicon(lang: string | undefined): Lexicon {
  const key = colorWordLanguage(lang);
  const cached = lexicons.get(key);
  if (cached) return cached;
  const lex = emptyLexicon();
  const en = LANGUAGES['en']!;
  if (key === 'unknown') {
    for (const l of Object.values(LANGUAGES)) addLanguage(lex, l, UNKNOWN_LANGUAGE_SKIP);
    // An English noun never reads before its colour, even when a Romance list has the same word.
    for (const forms of Object.values(en.nouns)) {
      for (const w of split(forms)) lex.nounsBeforeColor.delete(w);
    }
  } else if (key === 'en' || key === 'other') {
    addLanguage(lex, en, new Set());
  } else {
    const own = LANGUAGES[key]!;
    addLanguage(lex, en, new Set(own.falseFriends ?? []));
    addLanguage(lex, own, new Set());
  }
  lexicons.set(key, lex);
  return lex;
}

/** Pure: the hue names `word` (lower case) can mean in language `lang`, or undefined. */
export function colorWord(word: string, lang?: string): readonly HueName[] | undefined {
  return lexicon(lang).colors.get(word);
}

/** Pure: true when `word` (lower case) starts an instruction in language `lang` ("press"). */
export function instructionVerb(word: string, lang?: string): boolean {
  return lexicon(lang).verbs.has(word);
}

/**
 * Pure: the control kind `noun` (lower case) names in language `lang`. With `colorAfter`, only
 * nouns of languages that put the colour after the noun ("le bouton vert").
 */
export function controlNoun(
  noun: string,
  lang?: string,
  colorAfter = false,
): ControlKind | undefined {
  const lex = lexicon(lang);
  return (colorAfter ? lex.nounsBeforeColor : lex.nouns).get(noun);
}
