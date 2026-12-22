/**
 * Pure readers for the words and marks forms use to say a field is required, shared by
 * at/required-not-exposed, at/required-cue-missing and at/group-not-labelled. The word that marks
 * one label ("required", "optional") is read in English and in French, German, Spanish, Dutch,
 * Italian, Portuguese and Polish (#200); sentences about the whole form ("All fields are
 * required", what the asterisk means) are English only, like `isHintText`. No browser I/O here.
 */

/** Characters drawn as a required marker: the ASCII asterisk and its look-alikes. */
const ASTERISK = '*✱＊⁎';
/** An asterisk at the start or the end of a label ("* Email", "Email *", "Email*:"). */
const EDGE_ASTERISK = new RegExp(`^\\s*[${ASTERISK}]|[${ASTERISK}]\\s*[:：]?\\s*$`);
const ANY_ASTERISK = new RegExp(`[${ASTERISK}]`);
/**
 * The word a label uses to mark its field as required, in English and in the languages of
 * engine-states' required-marker list: French "obligatoire", German "Pflichtfeld", Spanish
 * "obligatorio", Dutch "verplicht", Italian "obbligatorio", Portuguese "obrigatório", Polish
 * "wymagane". Whole words only: a letter may not come right before or after (Polish
 * "nieobowiązkowe", not required, is not "obowiązkowe").
 */
const REQUIRED_WORD = new RegExp(
  `(?<!\\p{L})(${[
    'required mandatory obligatory',
    'obligatoire obligatoires requis requise',
    'pflichtfeld pflichtfelder pflichtangabe pflichtangaben erforderlich',
    'obligatorio obligatoria requerido requerida',
    'verplicht vereist',
    'obbligatorio obbligatoria',
    'obrigatório obrigatória obrigatorio obrigatoria',
    'wymagane wymagany wymagana obowiązkowe obowiązkowy obowiązkowa',
  ]
    .join(' ')
    .split(' ')
    .join('|')})(?!\\p{L})`,
  'iu',
);
const NOT_REQUIRED = /\b(not|isn't|is not) (required|mandatory|obligatory)\b/i;
/** The word a label uses to mark its field as optional, in the same languages. */
const OPTIONAL_WORD = new RegExp(
  `(?<!\\p{L})(${[
    'optional',
    'facultatif facultative optionnel optionnelle',
    'freiwillig',
    'opcional opcionales',
    'optioneel',
    'facoltativo facoltativa opzionale',
    'opcionais',
    'opcjonalne opcjonalny opcjonalna nieobowiązkowe nieobowiązkowy nieobowiązkowa',
  ]
    .join(' ')
    .split(' ')
    .join('|')})(?!\\p{L})|\\b(not|isn't|is not) (required|mandatory)\\b`,
  'iu',
);

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** What a label shows to say its field is required: an asterisk, the word itself, or nothing. */
export type RequiredCue = 'asterisk' | 'word' | null;

/** The required cue a label's visible text carries ("Email *", "Email (required)"), if any. */
export function requiredCueIn(label: string): RequiredCue {
  const t = clean(label);
  if (!t) return null;
  if (REQUIRED_WORD.test(t) && !NOT_REQUIRED.test(t)) return 'word';
  if (EDGE_ASTERISK.test(t)) return 'asterisk';
  return null;
}

/** True when a name, as a screen reader reads it, says "required" (not "not required"). */
export function nameSaysRequired(name: string): boolean {
  const t = clean(name);
  return REQUIRED_WORD.test(t) && !NOT_REQUIRED.test(t);
}

/** True when a name, as a screen reader reads it, holds an asterisk (read as "star"). */
export function nameHasAsterisk(name: string): boolean {
  return ANY_ASTERISK.test(name);
}

/** True when a label marks its field as optional ("Phone (optional)", "Not required"). */
export function isOptionalLabel(label: string): boolean {
  return OPTIONAL_WORD.test(clean(label));
}

/**
 * Text that says what the asterisk means (H90, G83): "* required", "* = mandatory", "Required
 * fields are marked with an asterisk", "Fields marked * must be filled in".
 */
const EXPLAINS_ASTERISK = new RegExp(
  [
    // "* required", "* = required", "* indicates a required field", "*Required"
    `[${ASTERISK}]\\s*(=|:|-|–|—)?\\s*((is |means |indicates |denotes |marks |shows |signals )(an? |the )?)?(required|mandatory|obligatory)`,
    // "Required fields are marked with an asterisk (*)", "mandatory questions are shown by *"
    `\\b(required|mandatory|obligatory)\\b[^.]{0,40}\\b(marked|shown|indicated|denoted|identified|labelled|labeled|flagged)\\b[^.]{0,20}(\\basterisks?\\b|\\bstars?\\b|[${ASTERISK}])`,
    // "Fields marked with * are required", "Questions with an asterisk must be answered"
    `\\b(fields?|questions?|boxes|items?)\\b[^.]{0,20}(\\basterisks?\\b|\\bstars?\\b|[${ASTERISK}])[^.]{0,30}\\b(required|mandatory|obligatory|must)\\b`,
    // "(required)" right after an asterisk in a legend: "* (required)"
    `[${ASTERISK}]\\s*\\(\\s*(required|mandatory)\\s*\\)`,
  ].join('|'),
  'i',
);

/** True when some visible text on the page says what the asterisk means. */
export function explainsAsterisk(text: string): boolean {
  return EXPLAINS_ASTERISK.test(clean(text));
}

/**
 * Text that says every field is required unless marked: "All fields are required", "Fields are
 * required if not otherwise noted" (W3C's repaired BAD survey), "Every question must be answered".
 */
const ALL_REQUIRED =
  /\b(all|every)\b[^.]{0,30}\b(fields?|questions?|boxes)\b[^.]{0,20}\b(are|is|must be)\b[^.]{0,10}\b(required|mandatory|obligatory|answered|filled|completed)\b|\b(fields?|questions?)\b[^.]{0,10}\b(are|is)\s+(required|mandatory)\s+(unless|if not|except)\b/i;

/** True when some visible text says every field is required unless marked otherwise. */
export function saysAllRequired(text: string): boolean {
  return ALL_REQUIRED.test(clean(text));
}

/** Colour names a note can use for required fields, in English, German, French, Spanish and Dutch. */
const COLOURS = [
  'red|blue|green|orange|purple',
  'rot|rote|roten|roter|rotem|blau|blaue|blauen|grün|grüne|grünen|gruen|gruene',
  'rouge|rouges|bleu|bleue|bleus|vert|verte|verts',
  'rojo|roja|rojos|rojas|azul|azules|verde|verdes',
  'rood|rode|blauw|blauwe|groen|groene',
].join('|');

/** What a note says about those fields: they are required, or must be filled in. */
const MUST_FILL = [
  'required|mandatory|obligatory|must|need to be',
  'pflichtfeld|pflichtfelder|pflichtangabe|pflichtangaben|erforderlich|ausgefüllt|auszufüllen|ausfüllen|obligatorisch',
  'obligatoire|obligatoires|requis|requise|requises',
  'obligatorio|obligatoria|obligatorios|obligatorias|requerido|requeridos',
  'verplicht|vereist|ingevuld',
].join('|');

const NOT_LETTER_BEFORE = '(?<!\\p{L})';
const NOT_LETTER_AFTER = '(?!\\p{L})';

/**
 * Text that names the colour required fields are shown in: "Fields in red must be filled in",
 * "Required fields are shown in red", "Rot markierte Felder müssen ausgefüllt werden",
 * "Pflichtfelder sind rot markiert", "Les champs en rouge sont obligatoires". The colour and the
 * "required" word within one sentence, at most 40 characters apart, in either order.
 */
const EXPLAINS_COLOUR = new RegExp(
  [
    `${NOT_LETTER_BEFORE}(${COLOURS})${NOT_LETTER_AFTER}[^.!?]{0,40}${NOT_LETTER_BEFORE}(${MUST_FILL})${NOT_LETTER_AFTER}`,
    `${NOT_LETTER_BEFORE}(${MUST_FILL})${NOT_LETTER_AFTER}[^.!?]{0,40}${NOT_LETTER_BEFORE}(${COLOURS})${NOT_LETTER_AFTER}`,
  ].join('|'),
  'iu',
);

/**
 * True when some visible text says which colour marks the required fields. That note is the
 * instruction 3.3.2 asks for, so at/required-cue-missing doesn't report the fields it covers;
 * marking them by colour alone is a 1.4.1 question (states/required-color-only, F81).
 */
export function explainsColourCue(text: string): boolean {
  return EXPLAINS_COLOUR.test(clean(text).slice(0, 20000));
}
