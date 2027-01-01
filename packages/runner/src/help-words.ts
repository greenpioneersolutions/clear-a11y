/**
 * Words that name a help mechanism, per language, for 3.2.6 Consistent Help (#506). Understanding
 * 3.2.6 lists human contact details, a human contact mechanism, self-help options and a fully
 * automated contact mechanism (https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html):
 * help, contact, support, FAQ and chat links, and pages at help or contact addresses.
 *
 * The languages are the ones the repo already has word lists for (input purposes in engine-at,
 * skip links in engine-keyboard): English, German, French, Spanish, Italian, Dutch, Portuguese,
 * Japanese, Arabic and Hebrew. One data file, so a translation is added in one place.
 *
 * Which lists apply (`helpTermsFor`): the page's own language (`<html lang>`, primary subtag) and
 * English, which sites of every language use for "FAQ", "Support" or "Chat"; every list when the
 * page declares no language or one without a list. Lists are kept apart by language because some
 * words are help words in one language and ordinary words in another ("assistance" is the French
 * for support, but an English "Roadside assistance" link is a product).
 *
 * Matching is by whole words after the same normalization on both sides (`helpText`): lower case,
 * accents and other combining marks removed ("Häufige Fragen" -> "haufige fragen", "الأسئلة" ->
 * "الاسئلة"), anything that isn't a letter or digit as a space. Terms in Japanese, written without
 * spaces between words, match anywhere in the name. No regular expressions over page text: plain
 * string search, bounded by `MAX_NAME`.
 *
 * Follow-up: these lists are runner data for now (the runner owns the 3.2.6 site pass). If another
 * package needs help words, move them to `@clear-a11y/core` beside the other shared word lists.
 */

/** Help words of one language. */
export interface HelpTerms {
  /** Words and phrases in a link or button name that name help ("Kontakt", "Foire aux questions"). */
  readonly names: readonly string[];
  /** Address path segments of a help page (`/hilfe`, `/contactez-nous`); a segment may go on after a "-". */
  readonly paths: readonly string[];
}

export const HELP_TERMS: Readonly<Record<string, HelpTerms>> = {
  en: {
    names: [
      'help',
      'helpdesk',
      'contact',
      'contacts',
      'support',
      'faq',
      'faqs',
      'chat',
      'livechat',
      'frequently asked',
      'customer service',
      'get in touch',
    ],
    paths: ['help', 'contact', 'contact-us', 'contactus', 'support', 'faq', 'faqs'],
  },
  de: {
    names: [
      'hilfe',
      'hilfebereich',
      'hilfecenter',
      'kontakt',
      'kontaktformular',
      'kontaktieren',
      'kundenservice',
      'kundendienst',
      'kundensupport',
      'kundenbetreuung',
      'häufige fragen',
      'häufig gestellte fragen',
      'fragen und antworten',
      'fragen antworten',
    ],
    paths: ['hilfe', 'kontakt', 'kundenservice', 'kundendienst'],
  },
  fr: {
    names: [
      'aide',
      'assistance',
      'contactez',
      'nous contacter',
      'service client',
      'service clientèle',
      'foire aux questions',
      'questions fréquentes',
      'clavardage',
    ],
    paths: ['aide', 'assistance', 'contactez-nous', 'nous-contacter', 'service-client'],
  },
  es: {
    names: [
      'ayuda',
      'contacto',
      'contáctanos',
      'contáctenos',
      'contactar',
      'soporte',
      'atención al cliente',
      'servicio al cliente',
      'preguntas frecuentes',
    ],
    paths: [
      'ayuda',
      'contacto',
      'contactanos',
      'contactenos',
      'soporte',
      'preguntas-frecuentes',
      'atencion-al-cliente',
    ],
  },
  it: {
    names: [
      'aiuto',
      'assistenza',
      'supporto',
      'contatti',
      'contattaci',
      'contattateci',
      'servizio clienti',
      'domande frequenti',
    ],
    paths: [
      'aiuto',
      'assistenza',
      'supporto',
      'contatti',
      'contattaci',
      'servizio-clienti',
      'domande-frequenti',
    ],
  },
  nl: {
    names: [
      'hulp',
      'klantenservice',
      'klantendienst',
      'contacteer',
      'ondersteuning',
      'veelgestelde vragen',
      'veel gestelde vragen',
    ],
    paths: ['hulp', 'klantenservice', 'klantendienst', 'ondersteuning', 'veelgestelde-vragen'],
  },
  pt: {
    names: [
      'ajuda',
      'contato',
      'contatos',
      'contacto',
      'contactos',
      'fale conosco',
      'contacte nos',
      'suporte',
      'atendimento',
      'apoio ao cliente',
      'perguntas frequentes',
    ],
    paths: [
      'ajuda',
      'contato',
      'contatos',
      'contacto',
      'contactos',
      'fale-conosco',
      'suporte',
      'atendimento',
      'apoio-ao-cliente',
      'perguntas-frequentes',
    ],
  },
  ja: {
    names: [
      'ヘルプ',
      'お問い合わせ',
      'お問合せ',
      '問い合わせ',
      '問合せ',
      'サポート',
      'よくある質問',
      'よくあるご質問',
      'チャット',
      'カスタマーサービス',
      'カスタマーサポート',
      'お客様窓口',
    ],
    paths: ['otoiawase', 'toiawase', 'inquiry'],
  },
  ar: {
    names: [
      'مساعدة',
      'المساعدة',
      'اتصل بنا',
      'اتصلوا بنا',
      'تواصل معنا',
      'الدعم',
      'الدعم الفني',
      'الأسئلة الشائعة',
      'أسئلة شائعة',
      'دردشة',
      'الدردشة',
      'خدمة العملاء',
    ],
    paths: [],
  },
  he: {
    names: ['עזרה', 'צור קשר', 'צרו קשר', 'תמיכה', 'שאלות נפוצות', "צ'אט", 'שירות לקוחות'],
    paths: [],
  },
};

/** Languages with a help word list. */
export const HELP_LANGUAGES = Object.keys(HELP_TERMS);

/** Longest name or address looked at: help link names are short, and this bounds the work. */
const MAX_NAME = 200;
/** Scripts written without spaces between words: a term needs no word boundary there. */
const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff]/u;

/** Text without combining marks: accents, Arabic vowel marks and hamza on alef, Hebrew points. */
const unmarked = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

/**
 * A name as help words are matched against it: lower case, no combining marks, words separated by
 * single spaces, capped at `MAX_NAME` characters. Pure.
 */
export function helpText(name: string): string {
  return unmarked(name.slice(0, MAX_NAME).normalize('NFKC').toLowerCase())
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ');
}

/** A path segment as help paths are matched against it: decoded, lower case, no marks. Pure. */
function pathSegment(segment: string): string {
  let s = segment;
  try {
    s = decodeURIComponent(segment);
  } catch {
    // keep it as written
  }
  return unmarked(s.normalize('NFKC').toLowerCase());
}

interface NormalizedTerms {
  names: { text: string; bounded: boolean }[];
  paths: string[];
}

const NORMALIZED: Readonly<Record<string, NormalizedTerms>> = Object.fromEntries(
  Object.entries(HELP_TERMS).map(([lang, terms]) => [
    lang,
    {
      names: terms.names.map((t) => ({ text: helpText(t), bounded: !NO_SPACES.test(t) })),
      paths: terms.paths.map(pathSegment),
    },
  ]),
);

/**
 * The primary language subtag of a `lang` value ("de-CH" -> "de", "PT_br" -> "pt"), or "" when it
 * has none. Pure.
 */
export function primaryLanguage(lang: string | undefined): string {
  return (lang ?? '').trim().slice(0, 35).split(/[-_]/)[0]?.toLowerCase() ?? '';
}

/**
 * The languages whose help words apply to a page: its own language and English when there is a
 * list for it; every language otherwise (no `lang`, or a language without a list). Pure.
 */
export function helpTermsFor(lang: string | undefined): string[] {
  const primary = primaryLanguage(lang);
  if (primary === 'en') return ['en'];
  if (primary && HELP_TERMS[primary]) return [primary, 'en'];
  return HELP_LANGUAGES;
}

/** True when `term` is in `text` (both normalized): as whole words, or anywhere for Japanese. */
function containsTerm(text: string, term: { text: string; bounded: boolean }): boolean {
  if (!term.text) return false;
  return term.bounded ? ` ${text} `.includes(` ${term.text} `) : text.includes(term.text);
}

/**
 * True when a link or button name names help in one of the page's languages (`helpTermsFor`):
 * "Help and contact", "Kontakt", "Foire aux questions", "お問い合わせ". Pure.
 */
export function namesHelp(name: string, lang?: string): boolean {
  const text = helpText(name);
  if (!text) return false;
  return helpTermsFor(lang).some((l) => NORMALIZED[l]?.names.some((t) => containsTerm(text, t)));
}

/**
 * True when an address path has a segment that names a help page in one of the page's languages:
 * the segment, without a file extension, is a help path ("/hilfe", "/aide.html") or starts with
 * one and a "-" ("/help-centre", "/contactez-nous"). Pure.
 */
export function pathNamesHelp(path: string, lang?: string): boolean {
  const segments = path
    .slice(0, MAX_NAME * 2)
    .split('/')
    .map((s) => pathSegment(s.split('.')[0] ?? ''))
    .filter(Boolean);
  if (!segments.length) return false;
  return helpTermsFor(lang).some((l) =>
    NORMALIZED[l]?.paths.some((p) => segments.some((s) => s === p || s.startsWith(`${p}-`))),
  );
}
