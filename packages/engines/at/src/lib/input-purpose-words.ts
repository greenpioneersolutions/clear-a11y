/**
 * Label words for input purposes (WCAG 1.3.5), per language. Pure data plus the helpers that build
 * the patterns; `rules/autocomplete-missing.ts` decides with them.
 *
 * Labels are normalized before matching (see `normalizeLabel`): lower case, accents removed
 * ("téléphone" -> "telephone", "contraseña" -> "contrasena"), curly apostrophes made straight and
 * punctuation such as "*" or ":" dropped. So the patterns below are written without accents.
 * Word boundaries are Unicode-aware: "nom" doesn't match inside "prenom", "land" doesn't match
 * inside "bundesland".
 */

/** A purpose candidate: the autofill token, the label pattern, and other tokens that fit too. */
export interface PurposeWord {
  token: string;
  pattern: RegExp;
  /** Tokens that also fit a field with this label (a generic "Password" fits both password tokens). */
  accepts?: readonly string[];
  /** Only for these field types (for example a generic "password" label only on a password field). */
  types?: readonly string[];
}

const L = '\\p{L}\\p{N}';

/** Matches any alternative as whole words. */
export const words = (...alts: string[]) =>
  new RegExp(`(?<![${L}])(?:${alts.join('|')})(?![${L}])`, 'u');

/** Matches when the whole (normalized) label is one of the alternatives. */
export const whole = (...alts: string[]) => new RegExp(`^(?:${alts.join('|')})$`, 'u');

const OPTIONAL_WORDS =
  /\b(?:optional|required|mandatory|obligatoire|facultatif|pflichtfeld|freiwillig|obligatorio|opcional)\b/g;

/** Lower case, no accents, straight apostrophes, no "(optional)" or "*", single spaces. */
export function normalizeLabel(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(OPTIONAL_WORDS, ' ')
    .replace(/[*:?!()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const p = (token: string, pattern: RegExp, extra: Omit<PurposeWord, 'token' | 'pattern'> = {}) => ({
  token,
  pattern,
  ...extra,
});

const NAME_PARTS = ['given-name', 'family-name', 'additional-name'];
const PASSWORDS = ['current-password', 'new-password'];

/**
 * English label words, most specific first: the first match wins. Other languages are tried
 * before these, so a German label is read with German words first.
 */
const EN: PurposeWord[] = [
  p(
    'cc-csc',
    words('card (security|verification) (code|number|value)', 'cvc2?', 'cvv2?', 'csc', 'cvn'),
  ),
  p(
    'one-time-code',
    words(
      'one[- ]time (pass)?code',
      'one[- ]time password',
      'otp',
      'verification code',
      'authentication code',
      'confirmation code',
      '2fa( code)?',
      'two[- ]factor( code)?',
      '(sms|text message) code',
      'code (we )?(sent|texted|emailed)',
    ),
  ),
  p('cc-csc', words('security code')),
  p('cc-name', words('name on (the )?card', 'card ?holder( name)?', "card ?holder's name")),
  p('cc-number', words('card number', 'card no', '(credit|debit) card( number)?')),
  p('cc-type', words('card type', 'type of card')),
  p('cc-exp-month', words('expir(y|ation)( date)? month', 'exp month', 'month of expir(y|ation)')),
  p('cc-exp-year', words('expir(y|ation)( date)? year', 'exp year', 'year of expir(y|ation)')),
  p('cc-exp', words('expir(y|ation)( date)?', 'expires', 'valid (until|thru|through)')),
  // "MM/YY" alone is a card expiry; inside a longer label it is often a date format hint.
  p('cc-exp', whole('mm ?/ ?yy(yy)?')),
  p('email', words('e-?mail( address)?')),
  p('tel-extension', words('(tele)?phone ext(ension)?')),
  p(
    'tel-country-code',
    words('(international |country )?(dialing|dialling|calling) code', 'phone country code'),
  ),
  p('tel-country-code', words('country code'), { accepts: ['country', 'country-name'] }),
  p('tel-area-code', words('area code')),
  p(
    'tel',
    words(
      '(tele)?phone( number)?',
      'mobile( number)?',
      'cell( ?phone)?( number)?',
      'contact number',
    ),
  ),
  p('honorific-prefix', words('salutation', 'honorific( prefix)?', 'form of address')),
  p('nickname', words('nickname', 'preferred name', 'known as')),
  p(
    'name',
    words(
      'full name',
      'your name',
      '(first|given) (and|&) (last|family) name',
      'name (and|&) surname',
    ),
  ),
  p('additional-name', words('middle name', 'middle initial')),
  p('given-name', words('(first|given) name', 'forename')),
  p('family-name', words('(last|family) name', 'surname')),
  p('username', words('user ?name', 'user id')),
  p(
    'new-password',
    words(
      'new password',
      '(create|choose|set) (a |your )?password',
      '(confirm|repeat|re-?enter|retype) (your )?(new )?password',
      'password (again|confirmation)',
    ),
  ),
  p('current-password', words('(current|old|existing) password')),
  p('current-password', words('password'), { accepts: PASSWORDS, types: ['password'] }),
  p('organization-title', words('job (title|role)')),
  p(
    'organization',
    words('company( name)?', 'organi[sz]ation( name)?', 'employer', 'business name'),
  ),
  p('url', words('website', 'web site', 'web address', 'home ?page', 'personal (site|url)')),
  p('url', whole('(your )?url')),
  p('address-line3', words('address line 3')),
  p('address-line2', words('address line 2', 'apartment', 'suite', 'flat', 'apt')),
  p('address-line1', words('address line 1')),
  p(
    'address-level1',
    whole(
      '(your )?(state|county|province|region|prefecture)( ?(/|or) ?(state|county|province|region))?',
    ),
  ),
  p('address-level2', words('city', 'town', 'town ?/ ?city')),
  p('postal-code', words('post ?code', 'postal code', 'zip( code)?', 'zip ?/ ?postal code')),
  p(
    'street-address',
    words('(street |home |postal |billing |shipping |delivery )?address', 'street'),
  ),
  p('country', words('country( or region)?')),
  p('bday-day', words('(birth|birthday) day', 'day of birth')),
  p('bday-month', words('(birth|birthday) month', 'month of birth')),
  p('bday-year', words('(birth|birthday) year', 'year of birth')),
  p('bday', words('date of birth', 'birthday', 'birth ?date', 'dob')),
  p('sex', whole('(your )?(gender|sex)( identity)?')),
  p('language', words('preferred language')),
  p('name', whole('name'), { accepts: NAME_PARTS }),
];

const DE: PurposeWord[] = [
  p('cc-csc', words('kartenprufnummer', 'prufnummer', 'sicherheitscode', 'prufziffer')),
  p(
    'one-time-code',
    words(
      'bestatigungscode',
      'einmalcode',
      'einmalpasswort',
      'verifizierungscode',
      'sms-code',
      'tan',
    ),
  ),
  p('cc-name', words('karteninhaber(in)?', 'name auf der karte')),
  p('cc-number', words('kartennummer', 'kreditkartennummer', 'kreditkarte')),
  p('cc-exp-month', words('(ablauf|gultigkeits)monat')),
  p('cc-exp-year', words('(ablauf|gultigkeits)jahr')),
  p('cc-exp', words('ablaufdatum', 'gultig bis', 'gultigkeitsdatum', 'verfallsdatum')),
  p('email', words('e-?mail(-?adresse)?')),
  p('tel-country-code', words('lander ?vorwahl', 'landes ?vorwahl')),
  p('tel-area-code', words('vorwahl', 'ortsvorwahl')),
  p(
    'tel',
    words('telefon(nummer)?', 'handy(nummer)?', 'mobil(nummer|telefon|funknummer)?', 'rufnummer'),
  ),
  p('honorific-prefix', words('anrede')),
  p('nickname', words('spitzname', 'rufname')),
  p('name', words('vor- und nachname', 'vollstandiger name', 'ihr name')),
  p('additional-name', words('zweiter vorname', 'weitere vornamen')),
  p('given-name', words('vornamen?')),
  p('family-name', words('nachname', 'familienname', 'zuname')),
  p('username', words('benutzername', 'nutzername', 'benutzerkennung')),
  p(
    'new-password',
    words(
      'neues (passwort|kennwort)',
      '(passwort|kennwort) (bestatigen|wiederholen)',
      '(passwort|kennwort)(bestatigung|wiederholung)',
      '(passwort|kennwort) festlegen',
    ),
  ),
  p('current-password', words('(aktuelles|altes|bisheriges) (passwort|kennwort)')),
  p('current-password', words('passwort', 'kennwort'), { accepts: PASSWORDS, types: ['password'] }),
  p('organization-title', words('berufsbezeichnung', 'jobtitel', 'stellenbezeichnung')),
  p('organization', words('firma', 'firmenname', 'unternehmen', 'organisation')),
  p('url', words('webseite', 'website', 'homepage', 'internetseite', 'internetadresse')),
  p('address-line2', words('adresszusatz', 'adresszeile 2')),
  p('address-line1', words('adresszeile 1')),
  p('address-level1', words('bundesland', 'kanton')),
  p('address-level2', words('ort', 'stadt', 'wohnort', 'ortschaft')),
  p('postal-code', words('plz', 'postleitzahl')),
  p(
    'street-address',
    words('stra(ss|ß)e( und hausnummer| (und|u\\.|&) (nr|hausnr)\\.?)?', 'anschrift', 'adresse'),
  ),
  p('country', words('land')),
  p('bday-month', words('geburtsmonat')),
  p('bday-year', words('geburtsjahr')),
  p('bday', words('geburtsdatum', 'geburtstag')),
  p('sex', words('geschlecht')),
  p('name', whole('name'), { accepts: NAME_PARTS }),
];

const FR: PurposeWord[] = [
  p(
    'cc-csc',
    words('cryptogramme( visuel)?', 'code de securite', 'code de verification de la carte'),
  ),
  p(
    'one-time-code',
    words(
      'code de (verification|confirmation|validation)',
      '(code|mot de passe) a usage unique',
      'code (recu )?par sms',
    ),
  ),
  p('cc-name', words('titulaire de la carte', 'nom (du titulaire|sur la carte)')),
  p('cc-number', words('numero de (la )?carte( bancaire| de credit)?', 'carte bancaire')),
  p('cc-exp-month', words("mois d'expiration")),
  p('cc-exp-year', words("annee d'expiration")),
  p('cc-exp', words("date d'expiration", 'date de validite', 'expire le', "valable jusqu'(au|a)")),
  p('email', words('courriel', 'adresse (e-?mail|electronique|courriel|mail)', 'e-?mail', 'mel')),
  p('tel-country-code', words('indicatif (pays|international|telephonique)')),
  p('tel-area-code', words('indicatif( regional)?')),
  p('tel', words('(numero de )?(telephone|portable|mobile)', 'tel')),
  p('honorific-prefix', words('civilite')),
  p('nickname', words('surnom', 'pseudo(nyme)?')),
  p('name', words('nom complet', 'nom (et|&) prenom', 'prenom (et|&) nom', 'votre nom')),
  p('username', words("nom d'utilisateur", 'identifiant')),
  p('organization', words("nom de (la societe|l'entreprise|l'organisation)")),
  p('additional-name', words('deuxieme prenom', 'autres prenoms')),
  p('given-name', words('prenoms?')),
  p('family-name', words('nom de famille', 'nom de naissance')),
  p(
    'new-password',
    words(
      'nouveau mot de passe',
      'confirme[rz]? (le |votre )?(nouveau )?mot de passe',
      'confirmation (du )?mot de passe',
      '(creer|creez|choisir|choisissez) (un |votre )?mot de passe',
    ),
  ),
  p('current-password', words('(mot de passe actuel|ancien mot de passe)')),
  p('current-password', words('mot de passe'), { accepts: PASSWORDS, types: ['password'] }),
  p('organization-title', words('intitule du poste', 'poste occupe')),
  p('organization', words('societe', 'entreprise', 'organisation', 'raison sociale')),
  p('url', words('site (web|internet)')),
  p('address-line2', words("complement d'adresse", 'batiment', 'appartement', 'adresse ligne 2')),
  p('address-line1', words('adresse ligne 1')),
  p('address-level1', words('region', 'departement', 'province')),
  p('address-level2', words('ville', 'commune', 'localite')),
  p('postal-code', words('code postal', 'cp')),
  p('street-address', words('adresse( postale)?', 'rue', 'numero et (nom de )?(la )?rue')),
  p('country', words('pays')),
  p('bday-year', words('annee de naissance')),
  p('bday', words('date de naissance', 'anniversaire')),
  p('sex', words('sexe', 'genre')),
  p('family-name', whole('nom'), { accepts: ['name'] }),
];

const ES: PurposeWord[] = [
  p('cc-csc', words('codigo de seguridad( de la tarjeta)?')),
  p(
    'one-time-code',
    words('codigo de (verificacion|confirmacion)', 'codigo de un solo uso', 'codigo (por )?sms'),
  ),
  p('cc-name', words('titular de la tarjeta', 'nombre (del titular|en la tarjeta)')),
  p('cc-number', words('numero de (la )?tarjeta', 'tarjeta de (credito|debito)')),
  p('cc-exp-month', words('mes de (caducidad|vencimiento|expiracion)')),
  p('cc-exp-year', words('ano de (caducidad|vencimiento|expiracion)')),
  p('cc-exp', words('fecha de (caducidad|vencimiento|expiracion)', 'caducidad', 'vencimiento')),
  p('email', words('correo( electronico)?', 'direccion de correo( electronico)?', 'e-?mail')),
  p('tel-country-code', words('prefijo (internacional|del pais|telefonico)')),
  p('tel-area-code', words('codigo de area', 'prefijo')),
  p('tel', words('(numero de )?(telefono|movil|celular)')),
  p('honorific-prefix', words('tratamiento')),
  p('nickname', words('apodo', 'sobrenombre')),
  p('name', words('nombre completo', 'nombre y apellidos?')),
  p('username', words('nombre de usuario', 'usuario')),
  p('organization', words('nombre de la (empresa|compania|organizacion)')),
  p('additional-name', words('segundo nombre')),
  p('given-name', words('nombre de pila')),
  p('family-name', words('(primer |segundo )?apellidos?')),
  p(
    'new-password',
    words(
      'nueva contrasena',
      'confirma(r)? (la |tu |su )?(nueva )?contrasena',
      'repite (la |tu )?contrasena',
      '(crea|elige) (una )?contrasena',
    ),
  ),
  p('current-password', words('contrasena actual')),
  p('current-password', words('contrasena', 'clave'), { accepts: PASSWORDS, types: ['password'] }),
  p('organization-title', whole('(cargo|puesto)( de trabajo)?')),
  p('organization', words('empresa', 'compania', 'organizacion')),
  p('url', words('sitio web', 'pagina web')),
  p('address-line2', words('piso( y puerta)?', 'puerta', 'apartamento', 'direccion linea 2')),
  p('address-line1', words('direccion linea 1')),
  p('address-level1', words('provincia', 'region', 'comunidad autonoma')),
  p('address-level1', whole('estado')),
  p('address-level2', words('ciudad', 'localidad', 'poblacion', 'municipio')),
  p('postal-code', words('codigo postal', 'cp')),
  p('street-address', words('direccion( postal)?', 'calle', 'domicilio')),
  p('country', words('pais')),
  p('bday', words('fecha de nacimiento', 'cumpleanos')),
  p('sex', words('sexo', 'genero')),
  p('given-name', whole('nombres?'), { accepts: ['name'] }),
];

/** Label words by primary language subtag. English is always tried last. */
export const LABEL_WORDS: Readonly<Record<string, readonly PurposeWord[]>> = {
  en: EN,
  de: DE,
  fr: FR,
  es: ES,
};

/** Languages with a word list. */
export const PURPOSE_LANGUAGES = Object.keys(LABEL_WORDS);

/** Day, month and year words for split date fields (and "DD", "MM", "YYYY" placeholders). */
export const DATE_PARTS: Readonly<Record<string, { day: RegExp; month: RegExp; year: RegExp }>> = {
  en: { day: words('day', 'dd'), month: words('month', 'mm'), year: words('year', 'yy(yy)?') },
  de: { day: words('tag', 'tt'), month: words('monat', 'mm'), year: words('jahr', 'jj(jj)?') },
  fr: { day: words('jour', 'jj'), month: words('mois', 'mm'), year: words('annee', 'aa(aa)?') },
  es: { day: words('dia', 'dd'), month: words('mes', 'mm'), year: words('ano', 'aa(aa)?') },
};

/** Phone parts inside a phone group ("Phone number": "Country code", "Number", "Extension"). */
export const PHONE_PARTS: Readonly<
  Record<string, { country: RegExp; area: RegExp; extension: RegExp; number: RegExp }>
> = {
  en: {
    country: words('country( code)?', '(dialing|dialling|calling) code'),
    area: words('area( code)?'),
    extension: words('ext(ension)?'),
    number: words('number', 'local number'),
  },
  de: {
    country: words('lander ?vorwahl', 'landes ?vorwahl', 'land'),
    area: words('vorwahl', 'ortsvorwahl'),
    extension: words('durchwahl', 'nebenstelle'),
    number: words('(ruf)?nummer'),
  },
  fr: {
    country: words('indicatif (pays|international)', 'pays'),
    area: words('indicatif( regional)?'),
    extension: words('poste'),
    number: words('numero'),
  },
  es: {
    country: words('prefijo (internacional|del pais)', 'pais'),
    area: words('prefijo', 'codigo de area'),
    extension: words('extension'),
    number: words('numero'),
  },
};

/** Words for a group (fieldset legend) that asks one split question. */
export const GROUPS: Readonly<Record<string, { bday: RegExp; exp: RegExp; tel: RegExp }>> = {
  en: {
    bday: words('date of birth', 'birthday', 'birth ?date', 'dob'),
    exp: words('expir(y|ation)( date)?', 'expires', 'valid (until|thru|through)'),
    tel: words('(tele)?phone( number)?', 'mobile( number)?'),
  },
  de: {
    bday: words('geburtsdatum', 'geburtstag'),
    exp: words('ablaufdatum', 'gultig bis', 'gultigkeitsdatum'),
    tel: words('telefon(nummer)?', 'handy(nummer)?', 'mobil(nummer)?'),
  },
  fr: {
    bday: words('date de naissance'),
    exp: words("date d'expiration", 'date de validite'),
    tel: words('(numero de )?(telephone|portable|mobile)'),
  },
  es: {
    bday: words('fecha de nacimiento'),
    exp: words('fecha de (caducidad|vencimiento|expiracion)'),
    tel: words('(numero de )?(telefono|movil|celular)'),
  },
};

/**
 * Fields about someone else (a gift recipient, a friend, a staff or admin form about another
 * person) are outside 1.3.5, which is about information on the user. Matched on the field's label
 * and its group.
 */
export const SOMEONE_ELSE: Readonly<Record<string, RegExp>> = {
  en: words(
    'recipient',
    'friend',
    'their',
    'gift',
    'colleague',
    'referr(al|er|ee)',
    'partner',
    'spouse',
    'child(ren)?',
    "child's",
    'dependa?e?nt',
    'emergency contact',
    'next of kin',
    'beneficiary',
    'employee',
    'staff member',
    'patient',
    'new user',
    'invitee',
  ),
  de: words(
    'empfanger(in)?',
    'freund(in)?',
    'geschenk',
    'kolleg(e|in)',
    'mitarbeiter(in)?',
    'kind(es)?',
    'partner(in)?',
    'notfallkontakt',
    'patient(in)?',
  ),
  fr: words(
    'destinataire',
    'ami(e)?',
    'cadeau',
    'collegue',
    'employe(e)?',
    'enfant',
    'conjoint(e)?',
    'patient(e)?',
    "contact d'urgence",
  ),
  es: words(
    'destinatario',
    'amig(o|a)',
    'regalo',
    'colega',
    'emplead(o|a)',
    'hij(o|a)',
    'pareja',
    'conyuge',
    'paciente',
    'contacto de emergencia',
  ),
};

/**
 * Labels that contain a purpose word but ask for something else ("IP address"), and fields for a
 * service's credentials or settings (an API key in a password field, a server URL): 1.3.5 covers
 * only information about the user, from the WCAG list of input purposes.
 */
export const NOT_PERSONAL = words(
  'ip address',
  'api ?key',
  '(api|access|auth|bearer|personal access) token',
  'client (id|secret)',
  'secret key',
  'license key',
  'server (url|address)',
  'endpoint( url)?',
  'webhook( url)?',
  'mac address',
  'wallet address',
  'search',
  'coupon',
  'promo( code)?',
  'discount code',
  'voucher',
  'gutschein',
  'suche',
  'rechercher?',
  'recherche',
  'buscar',
  'busqueda',
);

/** Option texts that mark a select as a title / salutation picker (honorific-prefix). */
export const HONORIFICS = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'mx',
  'dr',
  'herr',
  'frau',
  'm',
  'mme',
  'mlle',
  'monsieur',
  'madame',
  'sr',
  'sra',
  'srta',
  'senor',
  'senora',
]);
