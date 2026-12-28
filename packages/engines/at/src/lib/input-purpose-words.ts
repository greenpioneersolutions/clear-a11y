/**
 * Label words for input purposes (WCAG 1.3.5), per language. Pure data plus the helpers that build
 * the patterns; `rules/autocomplete-missing.ts` decides with them.
 *
 * Labels are normalized before matching (see `normalizeLabel`): lower case, accents removed
 * ("téléphone" -> "telephone", "contraseña" -> "contrasena"), curly apostrophes made straight and
 * punctuation such as "*" or ":" dropped. So the Latin-script patterns below are written without
 * accents. Arabic and Hebrew patterns are written as people write them and normalized the same way
 * when they are built (`wordsN`): Arabic vowel marks and the hamza on alef are dropped ("الأول" ->
 * "الاول"), and so are Hebrew vowel points.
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

/** Text without combining marks: accents, Arabic vowel marks and hamza on alef, Hebrew points. */
const unmarked = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

/** Like `words`, for alternatives written with marks (Arabic, Hebrew): matched without them. */
const wordsN = (...alts: string[]) => words(...alts.map(unmarked));

/** Like `whole`, for alternatives written with marks. */
const wholeN = (...alts: string[]) => whole(...alts.map(unmarked));

const OPTIONAL_WORDS =
  /\b(?:optional|required|mandatory|obligatoire|facultatif|pflichtfeld|freiwillig|obligatorio|opcional|verplicht|optioneel|facoltativo|opzionale|obbligatorio|obrigatorio)\b/g;

/** "Optional" and "required" in scripts `\b` doesn't see (Arabic, Hebrew). */
const OPTIONAL_WORDS_UNICODE = new RegExp(
  `(?<![${L}])(?:${['اختياري', 'مطلوب', 'إلزامي', 'חובה', 'רשות'].map(unmarked).join('|')})(?![${L}])`,
  'gu',
);

/** Lower case, no accents, straight apostrophes, no "(optional)" or "*", single spaces. */
export function normalizeLabel(s: string): string {
  return unmarked(s)
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(OPTIONAL_WORDS, ' ')
    .replace(OPTIONAL_WORDS_UNICODE, ' ')
    .replace(/[*:?!()؟]/g, ' ')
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
      'code (from|in) (your |the |our )?(sms|text( message)?)',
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
  // A bare "County" has no token: address-level1 is the top-level area (a US state, a Canadian
  // province, a Japanese prefecture), and in a UK address that is the post town, not the county.
  // GOV.UK's address pattern gives its county field no autocomplete. "State or county" still asks
  // for the top-level area.
  p(
    'address-level1',
    whole(
      '(your )?(state|province|region|prefecture)( ?(/|or) ?(state|county|province|region))?',
      '(your )?county ?(/|or) ?(state|province|region)',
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
  p(
    'name',
    words(
      'vor- und (nach|zu)name',
      'vorname und (nach|zu)name',
      '(nach|zu)name und vorname',
      'vollstandiger name',
      'ihr name',
    ),
  ),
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
  p('name', words('nom complet', 'nom (et|&) prenoms?', 'prenoms? (et|&) nom', 'votre nom')),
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
  p('name', words('nombre completo', 'nombres? y apellidos?')),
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

const NL: PurposeWord[] = [
  p('cc-csc', words('beveiligingscode', 'kaartverificatiecode', 'controlecode')),
  p(
    'one-time-code',
    words(
      'verificatiecode',
      'bevestigingscode',
      'eenmalige (code|wachtwoord)',
      'sms-?code',
      'inlogcode',
    ),
  ),
  p('cc-name', words('naam (op de kaart|kaarthouder)', 'kaarthouder')),
  p('cc-number', words('kaartnummer', 'creditcardnummer', 'creditcard')),
  p('cc-exp-month', words('vervalmaand')),
  p('cc-exp-year', words('vervaljaar')),
  p('cc-exp', words('vervaldatum', 'geldig tot')),
  p('email', words('e-?mail(-?adres)?')),
  p('tel-extension', words('toestel(nummer)?')),
  p('tel-country-code', words('landcode', 'landnummer')),
  p('tel-area-code', words('netnummer')),
  p(
    'tel',
    words('telefoon(nummer)?', 'mobiel(e)?( nummer|nummer)?', 'gsm(-?nummer)?', 'mobiele telefoon'),
  ),
  p('honorific-prefix', words('aanhef')),
  p('nickname', words('bijnaam', 'roepnaam')),
  p(
    'name',
    words('volledige naam', 'voor- en achternaam', 'voornaam en achternaam', '(uw|je|jouw) naam'),
  ),
  p('additional-name', words('tweede voornaam')),
  p('given-name', words('voornaam', 'voornamen')),
  p('family-name', words('achternaam', 'familienaam')),
  p('username', words('gebruikersnaam')),
  p(
    'new-password',
    words(
      'nieuw wachtwoord',
      'wachtwoord (bevestigen|herhalen)',
      '(bevestig|herhaal) (je |uw )?(nieuwe )?wachtwoord',
      '(kies|maak) (een |je |uw )?wachtwoord',
    ),
  ),
  p('current-password', words('(huidig|oud) wachtwoord')),
  p('current-password', words('wachtwoord'), { accepts: PASSWORDS, types: ['password'] }),
  p('organization-title', whole('functie( ?titel)?', 'functienaam')),
  p('organization', words('bedrijf(snaam)?', 'organisatie', 'werkgever')),
  p('url', words('website', 'webadres', 'homepage')),
  p('address-line2', words('adresregel 2')),
  p('address-line1', words('adresregel 1')),
  p('address-level1', words('provincie')),
  p('address-level2', words('woonplaats', 'plaats(naam)?', 'stad', 'gemeente')),
  p('postal-code', words('postcode')),
  p('street-address', words('straat(naam)?( en huisnummer)?', 'adres')),
  p('country', words('land')),
  p('bday-day', words('geboortedag')),
  p('bday-month', words('geboortemaand')),
  p('bday-year', words('geboortejaar')),
  p('bday', words('geboortedatum', 'verjaardag')),
  p('sex', whole('(uw |je )?(geslacht|gender)')),
  p('language', words('voorkeurstaal')),
  p('name', whole('naam'), { accepts: NAME_PARTS }),
];

/** Italian. "Nome" alone is the given name: Italian forms pair it with "Cognome". */
const IT: PurposeWord[] = [
  p(
    'cc-csc',
    words('codice di sicurezza( della carta)?', 'codice di verifica della carta', 'codice cvv'),
  ),
  p(
    'one-time-code',
    words(
      'codice di (verifica|conferma)',
      '(codice|password) monouso',
      'codice (ricevuto )?(via|per) sms',
      'codice otp',
    ),
  ),
  p(
    'cc-name',
    words('(titolare|intestatario) della carta', 'nome (del titolare|sulla carta|sulla tessera)'),
  ),
  p('cc-number', words('numero (della |di )?carta( di credito| di debito)?', 'carta di credito')),
  p('cc-exp-month', words('mese di scadenza')),
  p('cc-exp-year', words('anno di scadenza')),
  p('cc-exp', words('data di scadenza', 'scadenza', 'valida fino al?')),
  p('email', words('indirizzo (e-?mail|di posta elettronica)', 'posta elettronica', 'e-?mail')),
  p('tel-country-code', words('prefisso (internazionale|del paese)')),
  p('tel-area-code', words('prefisso')),
  p(
    'tel',
    words('(numero di )?(telefono|cellulare)', 'recapito telefonico', 'numero di cellulare', 'tel'),
  ),
  p('honorific-prefix', words('appellativo')),
  p('nickname', words('soprannome')),
  p(
    'name',
    words('nome (e|&) cognome', 'cognome (e|&) nome', 'nome completo', 'il tuo nome', 'nominativo'),
  ),
  p('username', words('nome utente')),
  p('organization', words("nome (dell'azienda|della societa|dell'organizzazione)")),
  p('additional-name', words('secondo nome')),
  p('family-name', words('cognome')),
  p(
    'new-password',
    words(
      'nuova password',
      'conferma (la )?(nuova )?password',
      'ripeti (la )?password',
      '(crea|scegli|imposta) (una )?password',
    ),
  ),
  p('current-password', words('password (attuale|corrente)', 'vecchia password')),
  p('organization-title', words('qualifica', 'mansione')),
  p('organization', words('azienda', 'societa', 'organizzazione', 'ditta', 'ragione sociale')),
  p('url', words('sito (web|internet)', 'pagina web')),
  p('address-line2', words('interno', 'indirizzo (riga|linea) 2')),
  p('address-line1', words('indirizzo (riga|linea) 1')),
  p('address-level1', words('provincia', 'regione')),
  p('address-level2', words('citta', 'comune', 'localita')),
  p('postal-code', words('cap', 'codice postale', 'codice di avviamento postale')),
  p(
    'street-address',
    words(
      'indirizzo( di residenza| postale| di spedizione| di fatturazione)?',
      'via (e|,) (numero|n)( civico)?',
      'via e civico',
    ),
  ),
  p('street-address', whole('via')),
  p('country', words('paese', 'nazione')),
  p('bday-day', words('giorno di nascita')),
  p('bday-month', words('mese di nascita')),
  p('bday-year', words('anno di nascita')),
  p('bday', words('data di nascita', 'compleanno')),
  p('sex', whole('(sesso|genere)')),
  p('language', words('lingua preferita')),
  p('given-name', whole('nom[ei]'), { accepts: ['name'] }),
];

/**
 * Portuguese, for Brazil and Portugal. "Apelido" is left out on purpose: it is a surname in
 * Portugal and a nickname in Brazil, so on its own it names no purpose we can be sure of.
 */
const PT: PurposeWord[] = [
  p('cc-csc', words('codigo de seguranca( do cartao)?')),
  p(
    'one-time-code',
    words(
      'codigo de (verificacao|confirmacao|validacao)',
      'codigo (recebido )?(por )?sms',
      '(senha|codigo) de uso unico',
      'senha temporaria',
    ),
  ),
  p('cc-name', words('titular do cartao', 'nome (do titular|no cartao|impresso no cartao)')),
  p('cc-number', words('numero do cartao( de credito| de debito)?', 'cartao de (credito|debito)')),
  p('cc-exp-month', words('mes de (validade|vencimento|expiracao)')),
  p('cc-exp-year', words('ano de (validade|vencimento|expiracao)')),
  p(
    'cc-exp',
    words('data de (validade|vencimento|expiracao)', 'validade', 'valido ate', 'expira em'),
  ),
  p('email', words('endereco de e-?mail', 'correio ele(c)?tronico', 'e-?mail')),
  // "Indicativo" alone is the country calling code in Portugal (+351); Brazil's area code is "DDD".
  p(
    'tel-country-code',
    words('codigo (do|de) pais', 'indicativo( do pais| internacional)?', 'ddi'),
  ),
  p('tel-area-code', words('ddd', 'codigo de area')),
  p('tel', words('(numero de )?(telefone|celular|telemovel)', 'fone')),
  p('honorific-prefix', words('forma de tratamento', 'tratamento')),
  p('nickname', words('alcunha')),
  p(
    'name',
    words('nome completo', 'nome e sobrenome', 'nome e apelidos?', '(o )?seu nome', 'teu nome'),
  ),
  p('username', words('nome de (usuario|utilizador)', 'usuario', 'utilizador')),
  p('organization', words('nome da (empresa|organizacao)')),
  p('additional-name', words('nome do meio')),
  p('given-name', words('primeiro nome', 'nome proprio')),
  p('family-name', words('sobrenome', 'ultimo nome', 'nome de familia')),
  p(
    'new-password',
    words(
      'nova (senha|palavra-passe)',
      'confirm(e|ar|acao da) (a |sua )?(nova )?(senha|palavra-passe)',
      'repita (a )?(senha|palavra-passe)',
      '(crie|criar|escolha) (uma )?(senha|palavra-passe)',
    ),
  ),
  p('current-password', words('(senha|palavra-passe) (atual|actual|antiga)')),
  p('current-password', words('senha', 'palavra-passe'), {
    accepts: PASSWORDS,
    types: ['password'],
  }),
  p('organization-title', whole('(cargo|funcao)( na empresa)?')),
  p('organization', words('empresa', 'organizacao', 'companhia')),
  p('url', words('site pessoal', 'pagina (web|pessoal)', 'sitio (web|na internet)')),
  p('url', whole('(seu )?site')),
  p('address-line2', words('complemento', 'apartamento', 'endereco linha 2')),
  p('address-line1', words('endereco linha 1')),
  p('address-level1', words('distrito', 'uf')),
  p('address-level1', whole('estado')),
  p('address-level2', words('cidade', 'municipio', 'localidade', 'concelho')),
  p('postal-code', words('cep', 'codigo postal')),
  p(
    'street-address',
    words(
      'endereco( de entrega| de cobranca| residencial| postal)?',
      'morada',
      'rua',
      'logradouro',
    ),
  ),
  p('country', words('pais')),
  p('bday-day', words('dia d[eo] nascimento')),
  p('bday-month', words('mes d[eo] nascimento')),
  p('bday-year', words('ano d[eo] nascimento')),
  p('bday', words('data d[eo] nascimento', 'aniversario')),
  p('sex', whole('(sexo|genero)')),
  p('language', words('idioma preferido', 'lingua preferida')),
  p('name', whole('nome'), { accepts: NAME_PARTS }),
];

/**
 * Arabic. The article "ال" is written onto the word, so it is optional in the patterns
 * ("(ال)?بريد": بريد and البريد).
 */
const AR: PurposeWord[] = [
  p('cc-csc', wordsN('رمز (ال)?أمان', 'رمز (ال)?تحقق من (ال)?بطاقة', 'cvv')),
  p(
    'one-time-code',
    wordsN(
      'رمز (ال)?تحقق',
      'رمز (ال)?تأكيد',
      'رمز لمرة واحدة',
      'كلمة (ال)?مرور لمرة واحدة',
      '(ال)?رمز (ال)?مرسل',
    ),
  ),
  p('cc-name', wordsN('(ال)?اسم على (ال)?بطاقة', 'اسم حامل (ال)?بطاقة', 'حامل (ال)?بطاقة')),
  p('cc-number', wordsN('رقم (ال)?بطاقة( (ال)?ائتمان(ية)?)?', '(ال)?بطاقة (ال)?ائتمانية')),
  p('cc-exp-month', wordsN('شهر (ال)?انتهاء')),
  p('cc-exp-year', wordsN('سنة (ال)?انتهاء')),
  p('cc-exp', wordsN('تاريخ (ال)?انتهاء( (ال)?صلاحية)?', 'صالحة حتى')),
  p('email', wordsN('(عنوان )?(ال)?بريد (ال)?إلكتروني', 'إيميل', 'ايميل')),
  p('tel-extension', wordsN('(ال)?تحويلة', 'رقم (ال)?داخلي')),
  p('tel-country-code', wordsN('رمز (ال)?دولة', 'مفتاح (ال)?دولة')),
  p('tel-area-code', wordsN('رمز (ال)?منطقة')),
  p(
    'tel',
    wordsN(
      '(رقم )?(ال)?هاتف( (ال)?محمول| (ال)?جوال)?',
      '(رقم )?(ال)?جوال',
      '(رقم )?(ال)?محمول',
      '(ال)?موبايل',
      '(ال)?تليفون',
    ),
  ),
  p('nickname', wordsN('(ال)?اسم (ال)?مستعار', '(ال)?كنية')),
  p('name', wordsN('(ال)?اسم (ال)?كامل', 'اسمك')),
  p('additional-name', wordsN('(ال)?اسم (ال)?أوسط')),
  p('given-name', wordsN('(ال)?اسم (ال)?أول')),
  p('family-name', wordsN('اسم (ال)?عائلة', '(ال)?اسم (ال)?أخير')),
  p('username', wordsN('اسم (ال)?مستخدم')),
  p(
    'new-password',
    wordsN(
      'كلمة (ال)?مرور (ال)?جديدة',
      'تأكيد كلمة (ال)?مرور',
      'أعد (إدخال|كتابة) كلمة (ال)?مرور',
      'إعادة كلمة (ال)?مرور',
    ),
  ),
  p('current-password', wordsN('كلمة (ال)?مرور (ال)?(حالية|قديمة)')),
  p('current-password', wordsN('كلمة (ال)?مرور', 'كلمة (ال)?سر'), {
    accepts: PASSWORDS,
    types: ['password'],
  }),
  p('organization-title', wordsN('(ال)?مسمى (ال)?وظيفي')),
  p('organization', wordsN('(اسم )?(ال)?شركة', '(ال)?مؤسسة', 'جهة (ال)?عمل')),
  p('url', wordsN('(ال)?موقع (ال)?إلكتروني', 'موقع (ال)?ويب')),
  p('postal-code', wordsN('(ال)?رمز (ال)?بريدي', '(ال)?رقم (ال)?بريدي')),
  p('address-line2', wordsN('(ال)?شقة', '(ال)?مبنى')),
  p('address-level1', wholeN('(ال)?ولاية', '(ال)?محافظة', '(ال)?منطقة', '(ال)?إمارة')),
  p('address-level2', wordsN('(ال)?مدينة')),
  p('street-address', wordsN('(ال)?عنوان( (ال)?شارع)?', '(ال)?شارع')),
  p('country', wordsN('(ال)?بلد', '(ال)?دولة')),
  p('bday-day', wordsN('يوم (ال)?ميلاد')),
  p('bday-month', wordsN('شهر (ال)?ميلاد')),
  p('bday-year', wordsN('سنة (ال)?ميلاد')),
  p('bday', wordsN('تاريخ (ال)?ميلاد', 'عيد (ال)?ميلاد')),
  p('sex', wholeN('(ال)?جنس')),
  p('language', wordsN('(ال)?لغة (ال)?مفضلة')),
  p('name', wholeN('(ال)?اسم'), { accepts: NAME_PARTS }),
];

/** Hebrew. דוא"ל (email) is written with a straight quote or with gershayim (״). */
const HE: PurposeWord[] = [
  p('cc-csc', wordsN('קוד (ה)?אבטחה', 'cvv')),
  p('one-time-code', wordsN('קוד (ה)?(אימות|אישור)', 'קוד חד[- ]פעמי', 'סיסמ[הא] חד[- ]פעמית')),
  p('cc-name', wordsN('שם (בעל|על) (ה)?כרטיס')),
  p('cc-number', wordsN('מספר (ה)?כרטיס( (ה)?אשראי)?', 'כרטיס אשראי')),
  p('cc-exp-month', wordsN('חודש (ה)?תוקף')),
  p('cc-exp-year', wordsN('שנת (ה)?תוקף')),
  p('cc-exp', wordsN('(תאריך )?תוקף( (ה)?כרטיס)?', 'תאריך תפוגה', 'בתוקף עד')),
  p('email', wordsN('(כתובת )?(דוא["״]?ל|דואר אלקטרוני|אימייל|מייל)')),
  p('tel-extension', wordsN('שלוחה')),
  p('tel-country-code', wordsN('קידומת (מדינה|בינלאומית)')),
  p('tel-area-code', wordsN('קידומת')),
  p('tel', wordsN('(מספר )?טלפון( נייד)?', '(טלפון )?נייד', 'פלאפון', 'סלולרי')),
  p('nickname', wordsN('כינוי')),
  p('name', wordsN('שם מלא', 'שמך')),
  p('additional-name', wordsN('שם (ה)?אמצעי')),
  p('given-name', wordsN('שם פרטי')),
  p('family-name', wordsN('שם (ה)?משפחה')),
  p('username', wordsN('שם משתמש')),
  p(
    'new-password',
    wordsN(
      'סיסמ[הא] חדשה',
      '(אימות|אישור) (ה)?סיסמ[הא]',
      '(הזן|הזיני|הקלד|הקלידי) (את )?(ה)?סיסמ[הא] (שוב|מחדש)',
      '(בחר|בחרי) סיסמ[הא]',
    ),
  ),
  p('current-password', wordsN('סיסמ[הא] (נוכחית|ישנה)')),
  p('current-password', wordsN('סיסמ[הא]'), { accepts: PASSWORDS, types: ['password'] }),
  p('organization-title', wordsN('תפקיד')),
  p('organization', wordsN('(שם )?(ה)?חברה', 'ארגון', 'מקום (ה)?עבודה')),
  p('url', wordsN('(כתובת )?(ה)?אתר( (ה)?אינטרנט)?')),
  p('postal-code', wordsN('מיקוד')),
  p('address-line2', wordsN('דירה')),
  p('address-level1', wholeN('מחוז')),
  p('address-level2', wordsN('עיר', 'יישוב', 'ישוב')),
  p('street-address', wordsN('כתובת( (ה)?מגורים| למשלוח)?', 'רחוב( ומספר)?')),
  p('country', wordsN('מדינה', 'ארץ')),
  p('bday-day', wordsN('יום (ה)?לידה')),
  p('bday-month', wordsN('חודש (ה)?לידה')),
  p('bday-year', wordsN('שנת (ה)?לידה')),
  p('bday', wordsN('תאריך (ה)?לידה', 'יום הולדת')),
  p('sex', wholeN('מין', 'מגדר')),
  p('language', wordsN('שפה מועדפת')),
  p('name', wholeN('שם'), { accepts: NAME_PARTS }),
];

/** Label words by primary language subtag. English is always tried last. */
export const LABEL_WORDS: Readonly<Record<string, readonly PurposeWord[]>> = {
  en: EN,
  de: DE,
  fr: FR,
  es: ES,
  nl: NL,
  it: IT,
  pt: PT,
  ar: AR,
  he: HE,
};

/** Languages with a word list. */
export const PURPOSE_LANGUAGES = Object.keys(LABEL_WORDS);

/** Day, month and year words for split date fields (and "DD", "MM", "YYYY" placeholders). */
export const DATE_PARTS: Readonly<Record<string, { day: RegExp; month: RegExp; year: RegExp }>> = {
  en: { day: words('day', 'dd'), month: words('month', 'mm'), year: words('year', 'yy(yy)?') },
  de: { day: words('tag', 'tt'), month: words('monat', 'mm'), year: words('jahr', 'jj(jj)?') },
  fr: { day: words('jour', 'jj'), month: words('mois', 'mm'), year: words('annee', 'aa(aa)?') },
  es: { day: words('dia', 'dd'), month: words('mes', 'mm'), year: words('ano', 'aa(aa)?') },
  nl: { day: words('dag', 'dd'), month: words('maand', 'mm'), year: words('jaar', 'jj(jj)?') },
  it: { day: words('giorno', 'gg'), month: words('mese', 'mm'), year: words('anno', 'aa(aa)?') },
  pt: { day: words('dia', 'dd'), month: words('mes', 'mm'), year: words('ano', 'aa(aa)?') },
  ar: { day: wordsN('(ال)?يوم'), month: wordsN('(ال)?شهر'), year: wordsN('(ال)?سنة', '(ال)?عام') },
  he: { day: wordsN('יום'), month: wordsN('חודש'), year: wordsN('שנה') },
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
  nl: {
    country: words('landcode', 'land'),
    area: words('netnummer'),
    extension: words('toestel(nummer)?'),
    number: words('(telefoon)?nummer'),
  },
  it: {
    country: words('prefisso (internazionale|del paese)', 'paese'),
    area: words('prefisso'),
    extension: words('interno'),
    number: words('numero'),
  },
  pt: {
    country: words('codigo (do|de) pais', 'indicativo( do pais| internacional)?', 'ddi', 'pais'),
    area: words('ddd', 'codigo de area'),
    extension: words('ramal', 'extensao'),
    number: words('numero'),
  },
  ar: {
    country: wordsN('رمز (ال)?دولة', '(ال)?دولة'),
    area: wordsN('رمز (ال)?منطقة', '(ال)?منطقة'),
    extension: wordsN('(ال)?تحويلة', '(ال)?داخلي'),
    number: wordsN('(ال)?رقم'),
  },
  he: {
    country: wordsN('קידומת (מדינה|בינלאומית)', 'מדינה'),
    area: wordsN('קידומת'),
    extension: wordsN('שלוחה'),
    number: wordsN('מספר'),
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
  nl: {
    bday: words('geboortedatum'),
    exp: words('vervaldatum', 'geldig tot'),
    tel: words('telefoon(nummer)?', 'mobiel(e)?( nummer|nummer)?'),
  },
  it: {
    bday: words('data di nascita'),
    exp: words('data di scadenza', 'scadenza'),
    tel: words('(numero di )?(telefono|cellulare)'),
  },
  pt: {
    bday: words('data d[eo] nascimento'),
    exp: words('data de (validade|vencimento|expiracao)', 'validade'),
    tel: words('(numero de )?(telefone|celular|telemovel)'),
  },
  ar: {
    bday: wordsN('تاريخ (ال)?ميلاد'),
    exp: wordsN('تاريخ (ال)?انتهاء( (ال)?صلاحية)?'),
    tel: wordsN('(رقم )?(ال)?هاتف', '(رقم )?(ال)?جوال'),
  },
  he: {
    bday: wordsN('תאריך (ה)?לידה'),
    exp: wordsN('(תאריך )?תוקף', 'תאריך תפוגה'),
    tel: wordsN('(מספר )?טלפון', 'נייד'),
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
    // Benefit and claim forms: "Claimant's surname" is about the person claiming, often not the
    // user filling the form in (an appointee or adviser).
    'claimants?',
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
  nl: words(
    'ontvanger',
    'vriend(in)?',
    'cadeau',
    'collega',
    'medewerker',
    'kind',
    'partner',
    'patient',
    'noodcontact',
  ),
  it: words(
    'destinatari(o|a)',
    'amic(o|a|i|he)',
    'regalo',
    'colleg(a|hi|he)',
    'dipendente',
    'figli(o|a)',
    'coniuge',
    'partner',
    'paziente',
    'beneficiari(o|a)',
    'contatto di emergenza',
  ),
  pt: words(
    'destinatari(o|a)',
    'amig(o|a)',
    'colega',
    'funcionari(o|a)',
    'filh(o|a)',
    'conjuge',
    'parceir(o|a)',
    'paciente',
    'beneficiari(o|a)',
    'conta(c)?to de emergencia',
  ),
  ar: wordsN(
    '(ال)?مستلم',
    '(ال)?صديق(ة)?',
    '(ال)?هدية',
    '(ال)?زميل(ة)?',
    '(ال)?موظف(ة)?',
    '(ال)?طفل',
    '(ال)?زوج(ة)?',
    '(ال)?مريض(ة)?',
    'جهة (ال)?اتصال (في حالات |لل)طوارئ',
  ),
  he: wordsN(
    '(ה)?נמען',
    '(ה)?מתנה',
    '(ה)?עמית(ה)?',
    '(ה)?עובד(ת)?',
    '(ה)?ילד(ה)?',
    'בן (ה)?זוג',
    'בת (ה)?זוג',
    '(ה)?מטופל(ת)?',
    'איש קשר (ל|ב)חירום',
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
  'cerca',
  'ricerca',
  'pesquisa(r)?',
  'procurar',
  'codice (sconto|promozionale)',
  'buono sconto',
  'cupom',
  'codigo promocional',
);

/**
 * Words that put an expiry date on a payment card: the label or group names the card or the
 * payment ("Card expiry date", "Payment details", "Kreditkarte", "Carte bancaire", "Tarjeta").
 * Matched on normalized text (no accents).
 */
export const CARD_WORDS = words(
  'card',
  'credit',
  'debit',
  'payment',
  'pay',
  '(kredit|debit|bank|ec|zahlungs)?karte',
  'zahlung(sdaten)?',
  'carte( bancaire)?',
  'paiement',
  'tarjeta',
  'pago',
  '(bank|credit|betaal)?kaart',
  'betaling',
  'carta( di credito| di debito)?',
  'pagamento',
  'cartao( de credito| de debito)?',
  ...['(ال)?بطاقة', '(ال)?دفع', '(ה)?כרטיס', '(ה)?אשראי', '(ה)?תשלום'].map(unmarked),
);

/**
 * Documents with an expiry date that is not a card's: a passport, a licence, a visa, an ID card,
 * a permit, a policy or a membership ("Date of expiry" on a passport form is not cc-exp).
 * Checked before `CARD_WORDS`, so "ID card" and "carte d'identite" are documents.
 */
export const DOCUMENT_WORDS = words(
  'passport',
  'licen[cs]e',
  'visa',
  'id( card)?',
  'identity( card)?',
  'permit',
  'residence',
  'insurance',
  'policy',
  'membership',
  'subscription',
  'certificate',
  'warranty',
  'contract',
  'document',
  '(reise)?pass',
  '(personal)?ausweis',
  'fuhrerschein',
  'visum',
  'aufenthalts(titel|erlaubnis)',
  'versicherung',
  'passeport',
  'permis( de conduire)?',
  "carte d'identite",
  'titre de sejour',
  'pasaporte',
  'licencia',
  'permiso',
  'dni',
  'documento',
  'paspoort',
  'rijbewijs',
  'identiteitskaart',
  'verblijfs(vergunning|document)',
  'passaporto',
  'patente',
  "carta d'identita",
  'permesso di soggiorno',
  'tessera sanitaria',
  'passaporte',
  'carteira de (motorista|identidade)',
  'carta de conducao',
  'cartao de cidadao',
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
  'sig',
  'sig.ra',
  'dott',
  'dott.ssa',
  'signor',
  'signora',
  'dra',
]);
