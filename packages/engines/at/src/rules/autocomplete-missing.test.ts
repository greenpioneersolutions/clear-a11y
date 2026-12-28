import {
  attrPurpose,
  autocompleteMissingRule,
  detectAutocompleteMissing,
  formPurposes,
  hasHonorificOptions,
  hasPurposeToken,
  inferPurpose,
  inferPurposeDetail,
  inferSplitPart,
  missingTokenTier,
  purposeLanguages,
  purposeToken,
  tokenNotForwarded,
  type AutocompleteInput,
} from './autocomplete-missing.js';

const field = (over: Partial<AutocompleteInput> = {}): AutocompleteInput => ({
  type: 'text',
  label: '',
  name: '',
  id: '',
  autocomplete: null,
  ...over,
});

describe('at/autocomplete-missing', () => {
  it('has rule metadata', () => {
    expect(autocompleteMissingRule.id).toBe('at/autocomplete-missing');
    expect(autocompleteMissingRule.wcag).toEqual(['1.3.5']);
    expect(autocompleteMissingRule.tier).toBe('likely');
  });

  it('infers purposes from labels, types and names', () => {
    expect(inferPurpose(field({ label: 'Full name' }))).toBe('name');
    expect(inferPurpose(field({ label: 'First name *' }))).toBe('given-name');
    expect(inferPurpose(field({ label: 'Surname' }))).toBe('family-name');
    expect(inferPurpose(field({ type: 'email', label: 'Where should we write?' }))).toBe('email');
    expect(inferPurpose(field({ label: 'Phone number' }))).toBe('tel');
    expect(inferPurpose(field({ label: 'Postcode' }))).toBe('postal-code');
    expect(inferPurpose(field({ label: 'Name on card' }))).toBe('cc-name');
    expect(inferPurpose(field({ label: 'Card number' }))).toBe('cc-number');
    expect(inferPurpose(field({ label: 'Street address' }))).toBe('street-address');
    expect(inferPurpose(field({ name: 'zip' }))).toBe('postal-code');
    expect(inferPurpose(field({ label: 'Company name' }))).toBe('organization');
  });

  it('ignores fields that are not about the user or have no known purpose', () => {
    expect(inferPurpose(field({ label: "Recipient's name" }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Gift message' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Search products' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Product name' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Quantity' }))).toBeUndefined();
  });

  it('ignores claimant fields: they ask about the person claiming, not the user (GDS)', () => {
    expect(inferPurpose(field({ label: "Claimant's surname" }))).toBeUndefined();
    expect(detectAutocompleteMissing(field({ label: "Claimant's surname" }))).toBeUndefined();
    expect(
      inferPurpose(field({ label: 'Day', group: "Claimant's date of birth" })),
    ).toBeUndefined();
    expect(
      inferPurpose(field({ label: 'Year', group: "Claimant's date of birth" })),
    ).toBeUndefined();
    expect(inferPurpose(field({ label: 'Claimant name' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Email', group: 'Claimants' }))).toBeUndefined();
    expect(inferPurpose(field({ label: "Claimants' postcode" }))).toBeUndefined();
    // Your own surname and date of birth still need their tokens.
    expect(inferPurpose(field({ label: 'Surname' }))).toBe('family-name');
    expect(inferPurpose(field({ label: 'Day', group: 'Date of birth' }))).toBe('bday-day');
  });

  it('detects personal data fields without a purpose token', () => {
    expect(detectAutocompleteMissing(field({ label: 'Email', type: 'email' }))).toBe('email');
    expect(detectAutocompleteMissing(field({ label: 'Email', autocomplete: 'off' }))).toBe('email');
    expect(detectAutocompleteMissing(field({ label: 'Email', autocomplete: 'on' }))).toBe('email');
  });

  it('does not flag the correct pattern', () => {
    expect(detectAutocompleteMissing(field({ label: 'Email', autocomplete: 'email' }))).toBe(
      undefined,
    );
    expect(
      detectAutocompleteMissing(field({ label: 'Postcode', autocomplete: 'shipping postal-code' })),
    ).toBeUndefined();
    // An invalid token is axe's autocomplete-valid finding; not reported twice.
    expect(detectAutocompleteMissing(field({ label: 'Email', autocomplete: 'mail' }))).toBe(
      undefined,
    );
    expect(hasPurposeToken('section-a billing tel webauthn')).toBe(true);
    expect(hasPurposeToken('nope')).toBe(false);
    expect(purposeToken('Section-A Shipping Street-Address')).toBe('street-address');
  });

  it('infers more purposes: state, title, job title, nickname, website, middle name', () => {
    expect(inferPurpose(field({ label: 'State' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Job title' }))).toBe('organization-title');
    expect(inferPurpose(field({ label: 'Nickname' }))).toBe('nickname');
    expect(inferPurpose(field({ label: 'Preferred name' }))).toBe('nickname');
    expect(inferPurpose(field({ label: 'Website' }))).toBe('url');
    expect(inferPurpose(field({ label: 'Web address' }))).toBe('url');
    expect(inferPurpose(field({ label: 'Middle name' }))).toBe('additional-name');
    expect(inferPurpose(field({ label: 'Salutation' }))).toBe('honorific-prefix');
    expect(
      inferPurpose(
        field({ type: 'select', label: 'Title', options: ['Choose', 'Mr', 'Mrs', 'Ms', 'Dr.'] }),
      ),
    ).toBe('honorific-prefix');
    // "Title" on its own could be a post title: no guess without title options.
    expect(inferPurpose(field({ label: 'Title' }))).toBeUndefined();
    expect(hasHonorificOptions(['Herr', 'Frau'])).toBe(true);
    expect(hasHonorificOptions(['Small', 'Medium', 'Large'])).toBe(false);
  });

  it('gives a bare county no purpose: address-level1 is the state, province or UK post town', () => {
    // GOV.UK's address pattern: "County (optional)" with no autocomplete.
    expect(inferPurpose(field({ label: 'County (optional)' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'County' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Your county' }))).toBeUndefined();
    expect(
      detectAutocompleteMissing(
        field({ label: 'County (optional)', id: 'address-county', name: 'addressCounty' }),
      ),
    ).toBeUndefined();
    // With no label, a county name or id is not a street address either.
    expect(attrPurpose(field({ id: 'address-county', name: 'addressCounty' }))).toBeUndefined();
    expect(inferPurpose(field({ id: 'address-county', name: 'addressCounty' }))).toBeUndefined();
    expect(attrPurpose(field({ name: 'billing_state' }))).toBe('address-level1');
    // The top-level area keeps its token, also when county is one of two choices.
    expect(inferPurpose(field({ label: 'State' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Province' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Region' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Prefecture' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'State / County' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'County or state' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'County/Province' }))).toBe('address-level1');
    // Other languages' top-level words are unchanged (none of the lists has a word for county).
    expect(inferPurpose(field({ label: 'Bundesland', lang: 'de' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Provincia', lang: 'es' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Regione', lang: 'it' }))).toBe('address-level1');
    expect(inferPurpose(field({ label: 'Distrito', lang: 'pt' }))).toBe('address-level1');
    // A field that has the token anyway is left alone: no missing or wrong-purpose finding.
    expect(
      detectAutocompleteMissing(field({ label: 'County', autocomplete: 'address-level1' })),
    ).toBeUndefined();
  });

  it('reads password, number and month fields', () => {
    expect(inferPurpose(field({ type: 'password', label: 'Password' }))).toBe('current-password');
    expect(inferPurpose(field({ type: 'password', label: 'Password', passwordFields: 2 }))).toBe(
      'new-password',
    );
    expect(inferPurpose(field({ type: 'password', label: 'Confirm password' }))).toBe(
      'new-password',
    );
    expect(inferPurpose(field({ type: 'password', label: 'Current password' }))).toBe(
      'current-password',
    );
    expect(inferPurpose(field({ type: 'password', name: 'new_password' }))).toBe('new-password');
    // A "Password hint" text field is not a password.
    expect(inferPurpose(field({ label: 'Password hint' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'number', label: 'Card number' }))).toBe('cc-number');
    expect(inferPurpose(field({ type: 'number', label: 'Security code (CVC)' }))).toBe('cc-csc');
    expect(inferPurpose(field({ type: 'month', label: 'Expiry date' }))).toBe('cc-exp');
    expect(inferPurpose(field({ type: 'number', label: 'Quantity' }))).toBeUndefined();
    // Card numbers often use type="tel" for the number keypad: the label wins.
    expect(inferPurpose(field({ type: 'tel', label: 'Card number' }))).toBe('cc-number');
  });

  it("doesn't infer a purpose the field's type can't hold", () => {
    // A settings field: "website" names what is scanned, and a number field can't hold a URL.
    const maxPages = field({
      type: 'number',
      label: 'Most pages per website scan',
      id: 'max-pages',
    });
    expect(inferPurpose(maxPages)).toBeUndefined();
    expect(detectAutocompleteMissing(maxPages)).toBeUndefined();
    expect(inferPurpose(field({ type: 'number', label: 'Website' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'number', name: 'website_count' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'date', label: 'Website launch date' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'month', label: 'Phone contract start' }))).toBeUndefined();
    // A URL field takes the purpose that fits it, not the first word ("company").
    expect(inferPurpose(field({ type: 'url', label: 'Company website' }))).toBe('url');
    // Numeric purposes still fit a number field.
    expect(inferPurpose(field({ type: 'number', label: 'Postal code' }))).toBe('postal-code');
    expect(inferPurpose(field({ type: 'number', label: 'Year', group: 'Date of birth' }))).toBe(
      'bday-year',
    );
    expect(inferPurpose(field({ type: 'date', label: 'Date of birth' }))).toBe('bday');
  });

  it('skips fields for service credentials and settings, which are not about the user', () => {
    expect(inferPurpose(field({ type: 'password', label: 'API key' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'password', label: 'Access token' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'password', label: 'Client secret' }))).toBeUndefined();
    expect(inferPurpose(field({ type: 'url', label: 'Server URL' }))).toBeUndefined();
    expect(inferPurpose(field({ label: 'Model name' }))).toBeUndefined();
    // A real password field is still read.
    expect(inferPurpose(field({ type: 'password', label: 'Password' }))).toBe('current-password');
  });

  it('infers the parts of split fields from their group', () => {
    const dob = { group: 'Date of birth' };
    expect(inferPurpose(field({ ...dob, label: 'Day' }))).toBe('bday-day');
    expect(inferPurpose(field({ ...dob, label: 'Month' }))).toBe('bday-month');
    expect(inferPurpose(field({ ...dob, label: 'Year' }))).toBe('bday-year');
    expect(inferPurpose(field({ group: 'Expiry date', label: 'Month' }))).toBe('cc-exp-month');
    expect(inferPurpose(field({ group: 'Expiry date', label: 'MM/YY' }))).toBe('cc-exp');
    expect(inferPurpose(field({ group: 'Phone number', label: 'Country code' }))).toBe(
      'tel-country-code',
    );
    expect(inferPurpose(field({ group: 'Phone number', label: 'Area code' }))).toBe(
      'tel-area-code',
    );
    expect(inferPurpose(field({ group: 'Phone number', label: 'Extension' }))).toBe(
      'tel-extension',
    );
    expect(inferPurpose(field({ group: 'Geburtsdatum', label: 'Tag', lang: 'de' }))).toBe(
      'bday-day',
    );
    expect(inferPurpose(field({ label: 'Expiry month' }))).toBe('cc-exp-month');
    expect(inferPurpose(field({ label: 'Year of birth' }))).toBe('bday-year');
    // Not a split question: a "Month" field in another group.
    expect(inferSplitPart({ type: 'text', group: 'Delivery', label: 'Month' })).toBeUndefined();
    expect(inferPurposeDetail(field({ ...dob, label: 'Day' }))?.source).toBe('group');
  });

  it('skips one-time codes, which are not in the WCAG list of input purposes', () => {
    expect(inferPurpose(field({ label: 'Verification code' }))).toBe('one-time-code');
    expect(detectAutocompleteMissing(field({ label: 'Verification code' }))).toBeUndefined();
    expect(detectAutocompleteMissing(field({ label: 'One-time code', autocomplete: 'off' }))).toBe(
      undefined,
    );
  });

  it('skips staff and admin forms about other people', () => {
    expect(inferPurpose(field({ label: 'Employee email', type: 'email' }))).toBeUndefined();
    expect(inferPurpose(field({ group: 'Emergency contact', label: 'Phone number' }))).toBe(
      undefined,
    );
    expect(inferPurpose(field({ group: "Child's details", label: 'First name' }))).toBe(undefined);
    expect(inferPurpose(field({ label: 'IP address' }))).toBeUndefined();
  });

  it('reads German labels', () => {
    const de = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'de-DE', label, ...over }));
    expect(de('Vorname')).toBe('given-name');
    expect(de('Nachname')).toBe('family-name');
    expect(de('E-Mail-Adresse')).toBe('email');
    expect(de('Telefonnummer')).toBe('tel');
    expect(de('Straße und Hausnummer')).toBe('street-address');
    expect(de('PLZ')).toBe('postal-code');
    expect(de('Ort')).toBe('address-level2');
    expect(de('Bundesland')).toBe('address-level1');
    expect(de('Land')).toBe('country');
    expect(de('Geburtsdatum')).toBe('bday');
    expect(de('Anrede')).toBe('honorific-prefix');
    expect(de('Firma')).toBe('organization');
    expect(de('Passwort', { type: 'password' })).toBe('current-password');
    expect(de('Empfänger')).toBeUndefined();
  });

  it('reads French labels', () => {
    const fr = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'fr', label, ...over }));
    expect(fr('Prénom')).toBe('given-name');
    expect(fr('Nom')).toBe('family-name');
    expect(fr('Nom de famille')).toBe('family-name');
    expect(fr('Nom et prénom')).toBe('name');
    expect(fr('Courriel')).toBe('email');
    expect(fr('Adresse e-mail')).toBe('email');
    expect(fr('Téléphone')).toBe('tel');
    expect(fr('Adresse')).toBe('street-address');
    expect(fr("Complément d'adresse")).toBe('address-line2');
    expect(fr('Code postal')).toBe('postal-code');
    expect(fr('Ville')).toBe('address-level2');
    expect(fr('Pays')).toBe('country');
    expect(fr('Date de naissance')).toBe('bday');
    expect(fr('Civilité')).toBe('honorific-prefix');
    expect(fr('Nom d’utilisateur')).toBe('username');
    expect(fr('Mot de passe', { type: 'password' })).toBe('current-password');
    expect(fr('Nom du projet')).toBeUndefined();
    expect(fr('Nom du destinataire')).toBeUndefined();
  });

  it('reads Spanish labels', () => {
    const es = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'es-MX', label, ...over }));
    expect(es('Nombre')).toBe('given-name');
    expect(es('Apellidos')).toBe('family-name');
    expect(es('Nombre completo')).toBe('name');
    expect(es('Correo electrónico')).toBe('email');
    expect(es('Teléfono')).toBe('tel');
    expect(es('Dirección')).toBe('street-address');
    expect(es('Código postal')).toBe('postal-code');
    expect(es('Ciudad')).toBe('address-level2');
    expect(es('Provincia')).toBe('address-level1');
    expect(es('País')).toBe('country');
    expect(es('Fecha de nacimiento')).toBe('bday');
    expect(es('Contraseña', { type: 'password' })).toBe('current-password');
    expect(es('Nombre del destinatario')).toBeUndefined();
  });

  // Part of #208.
  it('reads Dutch labels', () => {
    const nl = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'nl-NL', label, ...over }));
    expect(nl('Voornaam')).toBe('given-name');
    expect(nl('Achternaam')).toBe('family-name');
    expect(nl('Volledige naam')).toBe('name');
    expect(nl('E-mailadres')).toBe('email');
    expect(nl('Telefoonnummer')).toBe('tel');
    expect(nl('Straat en huisnummer')).toBe('street-address');
    expect(nl('Postcode')).toBe('postal-code');
    expect(nl('Woonplaats')).toBe('address-level2');
    expect(nl('Land')).toBe('country');
    expect(nl('Geboortedatum')).toBe('bday');
    expect(nl('Wachtwoord', { type: 'password' })).toBe('current-password');
    expect(nl('Naam van de ontvanger')).toBeUndefined();
    expect(nl('Dag', { group: 'Geboortedatum' })).toBe('bday-day');
  });

  // Part of #208.
  it('reads Italian labels', () => {
    const it_ = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'it-IT', label, ...over }));
    expect(it_('Nome')).toBe('given-name');
    expect(it_('Cognome')).toBe('family-name');
    expect(it_('Nome e cognome')).toBe('name');
    expect(it_('Indirizzo e-mail')).toBe('email');
    expect(it_('Posta elettronica')).toBe('email');
    expect(it_('Telefono')).toBe('tel');
    expect(it_('Numero di cellulare')).toBe('tel');
    expect(it_('Indirizzo')).toBe('street-address');
    expect(it_('CAP')).toBe('postal-code');
    expect(it_('Città')).toBe('address-level2');
    expect(it_('Provincia')).toBe('address-level1');
    expect(it_('Paese')).toBe('country');
    expect(it_('Data di nascita')).toBe('bday');
    expect(it_('Azienda')).toBe('organization');
    expect(it_('Nome utente')).toBe('username');
    expect(it_('Password', { type: 'password' })).toBe('current-password');
    expect(it_('Nuova password', { type: 'password' })).toBe('new-password');
    expect(it_('Numero della carta')).toBe('cc-number');
    expect(it_('Data di scadenza della carta')).toBe('cc-exp');
    expect(it_('Nome del destinatario')).toBeUndefined();
    expect(it_('Cerca')).toBeUndefined();
    expect(it_('Giorno', { group: 'Data di nascita' })).toBe('bday-day');
    expect(it_('Prefisso internazionale', { group: 'Numero di telefono' })).toBe(
      'tel-country-code',
    );
    // "(facoltativo)" is not part of the label.
    expect(it_('Telefono (facoltativo)')).toBe('tel');
  });

  // Part of #208.
  it('reads Portuguese labels, from Brazil and Portugal', () => {
    const pt = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'pt-BR', label, ...over }));
    expect(pt('Nome')).toBe('name');
    expect(pt('Nome completo')).toBe('name');
    expect(pt('Primeiro nome')).toBe('given-name');
    expect(pt('Sobrenome')).toBe('family-name');
    expect(pt('E-mail')).toBe('email');
    expect(pt('Endereço de e-mail')).toBe('email');
    expect(pt('Telefone')).toBe('tel');
    expect(pt('Celular')).toBe('tel');
    expect(pt('Telemóvel', { lang: 'pt-PT' })).toBe('tel');
    expect(pt('Endereço')).toBe('street-address');
    expect(pt('Morada', { lang: 'pt-PT' })).toBe('street-address');
    expect(pt('Complemento')).toBe('address-line2');
    expect(pt('CEP')).toBe('postal-code');
    expect(pt('Código postal', { lang: 'pt-PT' })).toBe('postal-code');
    expect(pt('Cidade')).toBe('address-level2');
    expect(pt('Estado')).toBe('address-level1');
    expect(pt('País')).toBe('country');
    expect(pt('Data de nascimento')).toBe('bday');
    expect(pt('Empresa')).toBe('organization');
    expect(pt('Senha', { type: 'password' })).toBe('current-password');
    expect(pt('Palavra-passe', { type: 'password', lang: 'pt-PT' })).toBe('current-password');
    expect(pt('Confirme a senha', { type: 'password' })).toBe('new-password');
    expect(pt('Número do cartão')).toBe('cc-number');
    expect(pt('Nome do destinatário')).toBeUndefined();
    expect(pt('Pesquisar')).toBeUndefined();
    // "Apelido" is a surname in Portugal and a nickname in Brazil: no guess either way.
    expect(pt('Apelido')).toBeUndefined();
    expect(pt('Dia', { group: 'Data de nascimento' })).toBe('bday-day');
    expect(pt('DDD', { group: 'Telefone' })).toBe('tel-area-code');
    expect(pt('Telefone (opcional)')).toBe('tel');
  });

  it('reads Italian and Portuguese labels only on Italian and Portuguese fields', () => {
    expect(purposeLanguages('it')).toEqual(['it', 'en']);
    expect(purposeLanguages('pt-BR')).toEqual(['pt', 'en']);
    // "Cognome" on an English page is not an English word.
    expect(inferPurpose(field({ lang: 'en', label: 'Cognome' }))).toBeUndefined();
  });

  it('reads Arabic labels, with or without the article and hamza', () => {
    const ar = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'ar', label, ...over }));
    expect(ar('الاسم الأول')).toBe('given-name');
    expect(ar('الاسم الاول')).toBe('given-name');
    expect(ar('اسم العائلة')).toBe('family-name');
    expect(ar('الاسم الكامل')).toBe('name');
    expect(ar('البريد الإلكتروني')).toBe('email');
    expect(ar('رقم الهاتف')).toBe('tel');
    expect(ar('رقم الجوال')).toBe('tel');
    expect(ar('العنوان')).toBe('street-address');
    expect(ar('الرمز البريدي')).toBe('postal-code');
    expect(ar('المدينة')).toBe('address-level2');
    expect(ar('الدولة')).toBe('country');
    expect(ar('تاريخ الميلاد')).toBe('bday');
    expect(ar('رقم البطاقة')).toBe('cc-number');
    expect(ar('كلمة المرور', { type: 'password' })).toBe('current-password');
    expect(ar('اسم المستلم')).toBeUndefined();
    // Optional and required markers are not part of the label.
    expect(ar('رقم الهاتف (اختياري)')).toBe('tel');
  });

  it('reads Hebrew labels', () => {
    const he = (label: string, over: Partial<AutocompleteInput> = {}) =>
      inferPurpose(field({ lang: 'he', label, ...over }));
    expect(he('שם פרטי')).toBe('given-name');
    expect(he('שם משפחה')).toBe('family-name');
    expect(he('שם מלא')).toBe('name');
    expect(he('דוא"ל')).toBe('email');
    expect(he('דוא״ל')).toBe('email');
    expect(he('כתובת אימייל')).toBe('email');
    expect(he('מספר טלפון')).toBe('tel');
    expect(he('כתובת')).toBe('street-address');
    expect(he('מיקוד')).toBe('postal-code');
    expect(he('עיר')).toBe('address-level2');
    expect(he('תאריך לידה')).toBe('bday');
    expect(he('סיסמה', { type: 'password' })).toBe('current-password');
    expect(he('שם הנמען')).toBeUndefined();
  });

  it('reads an Arabic or Hebrew label by its script when the field has no language', () => {
    expect(purposeLanguages(undefined, 'الرمز البريدي')).toEqual(['ar', 'en']);
    expect(purposeLanguages('en', 'מיקוד')).toEqual(['he', 'en']);
    expect(purposeLanguages('fa', 'کد پستی')).toEqual(['en']);
    expect(inferPurpose(field({ label: 'الرمز البريدي' }))).toBe('postal-code');
  });

  it('stays fast on long adversarial labels', () => {
    const start = Date.now();
    for (const label of [
      'ال'.repeat(5_000),
      'الاسم '.repeat(2_000),
      'שם '.repeat(3_000),
      'e-mail-'.repeat(3_000),
    ]) {
      inferPurpose(field({ lang: 'ar', label }));
      inferPurpose(field({ lang: 'he', label }));
      inferPurpose(field({ lang: 'nl', label }));
    }
    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it('reads the language from the field and falls back to English', () => {
    expect(purposeLanguages('de-CH')).toEqual(['de', 'en']);
    expect(purposeLanguages('en-GB')).toEqual(['en']);
    expect(purposeLanguages('ja')).toEqual(['en']);
    expect(purposeLanguages(undefined)).toEqual(['en']);
    // English words still count on a German page (labels like "E-Mail" or "Website").
    expect(inferPurpose(field({ lang: 'de', label: 'Website' }))).toBe('url');
    // A language without a word list gets no guess from its label...
    expect(inferPurpose(field({ lang: 'ja', label: 'お名前' }))).toBeUndefined();
    // ...but the field type still says what it is.
    expect(inferPurpose(field({ lang: 'ja', label: 'メール', type: 'email' }))).toBe('email');
  });

  it('asks about autocomplete="off" instead of reporting it as likely', () => {
    expect(missingTokenTier('off')).toBe('needs-review');
    expect(missingTokenTier(' OFF ')).toBe('needs-review');
    expect(missingTokenTier(null)).toBe('likely');
    expect(missingTokenTier('on')).toBe('likely');
    expect(missingTokenTier('')).toBe('likely');
  });

  describe('fields inside web components', () => {
    it('reports a token on the component that never reaches its field', () => {
      // <my-email autocomplete="email"> whose inner <input> has no token and a vague label.
      const inner = field({ label: 'Contact', hostAutocomplete: 'email' });
      expect(tokenNotForwarded(inner)).toBe(true);
      expect(detectAutocompleteMissing(inner)).toBe('email');
      expect(missingTokenTier(inner.autocomplete, inner.hostAutocomplete)).toBe('likely');
    });

    it('prefers what the field asks over the component token', () => {
      expect(
        detectAutocompleteMissing(field({ label: 'Phone number', hostAutocomplete: 'email' })),
      ).toBe('tel');
    });

    it('treats "off" inside a component that names a purpose as likely', () => {
      expect(missingTokenTier('off', 'shipping postal-code')).toBe('likely');
      expect(missingTokenTier('off', 'off')).toBe('needs-review');
      expect(missingTokenTier('off', null)).toBe('needs-review');
    });

    it('accepts a token that reached the field, and components with no token', () => {
      expect(tokenNotForwarded(field({ autocomplete: 'email', hostAutocomplete: 'email' }))).toBe(
        false,
      );
      expect(tokenNotForwarded(field({ hostAutocomplete: null }))).toBe(false);
      expect(tokenNotForwarded(field({ hostAutocomplete: 'on' }))).toBe(false);
      expect(
        detectAutocompleteMissing(field({ label: 'Contact', hostAutocomplete: 'on' })),
      ).toBeUndefined();
      expect(
        detectAutocompleteMissing(
          field({ label: 'Email', autocomplete: 'email', hostAutocomplete: 'email' }),
        ),
      ).toBeUndefined();
    });
  });

  describe('purposes that depend on the form', () => {
    it("doesn't read a passport's date of expiry as a card expiry (GDS forms-errors pages)", () => {
      // GDS: "Passport number", "Name on passport", "Date of expiry" (name="date-of-birth").
      const expiry = field({ label: 'Date of expiry', name: 'date-of-birth', formPurposes: [] });
      expect(inferPurpose(expiry)).toBeUndefined();
      expect(detectAutocompleteMissing(expiry)).toBeUndefined();
      // A label or group that names a document is never a card, even with no form known.
      expect(inferPurpose(field({ label: 'Passport expiry date' }))).toBeUndefined();
      expect(inferPurpose(field({ label: 'Driving licence expiry' }))).toBeUndefined();
      expect(inferPurpose(field({ group: 'ID card expiry date', label: 'Month' }))).toBeUndefined();
      expect(
        inferPurpose(field({ lang: 'de', label: 'Reisepass gültig bis', formPurposes: [] })),
      ).toBeUndefined();
    });

    it('reads an expiry date as the card expiry next to card fields or card words', () => {
      expect(inferPurpose(field({ label: 'Date of expiry', formPurposes: ['cc-number'] }))).toBe(
        'cc-exp',
      );
      expect(inferPurpose(field({ label: 'Card expiry date', formPurposes: [] }))).toBe('cc-exp');
      expect(
        inferPurpose(
          field({ group: 'Expiry date', label: 'Month', formPurposes: ['cc-number', 'cc-csc'] }),
        ),
      ).toBe('cc-exp-month');
      expect(
        inferPurpose(field({ group: 'Payment card expiry', label: 'Year', formPurposes: [] })),
      ).toBe('cc-exp-year');
      expect(
        inferPurpose(field({ group: 'Expiry date', label: 'Month', formPurposes: ['email'] })),
      ).toBeUndefined();
      // With no form known (the repo layer), an expiry date is still read as the card's.
      expect(inferPurpose(field({ label: 'Date of expiry' }))).toBe('cc-exp');
    });

    it("doesn't read a store finder's lone Country select as the user's country", () => {
      const finder = field({
        type: 'select',
        label: 'Country',
        name: 'country',
        id: 'country',
        options: ['Belgium', 'Netherlands', 'Luxembourg'],
        formPurposes: [],
      });
      expect(inferPurpose(finder)).toBeUndefined();
      expect(detectAutocompleteMissing(finder)).toBeUndefined();
      expect(
        detectAutocompleteMissing({ ...finder, formPurposes: ['one-time-code', 'cc-exp'] }),
      ).toBeUndefined();
      expect(detectAutocompleteMissing({ ...finder, lang: 'de', label: 'Land' })).toBeUndefined();
    });

    it('still reads Country as the address country beside personal data, or as a question', () => {
      const country = field({ type: 'select', label: 'Country', formPurposes: ['postal-code'] });
      expect(detectAutocompleteMissing(country)).toBe('country');
      expect(
        detectAutocompleteMissing(
          field({ type: 'select', label: 'Which country do you live in?', formPurposes: [] }),
        ),
      ).toBe('country');
      expect(detectAutocompleteMissing(field({ type: 'select', label: 'Country' }))).toBe(
        'country',
      );
    });

    it('lists the purposes of the other fields in each form', () => {
      const fields = [
        { ...field({ label: 'Card number' }), formKey: '1' },
        { ...field({ label: 'Date of expiry' }), formKey: '1' },
        { ...field({ label: 'Nickname', autocomplete: 'nickname' }), formKey: '1' },
        { ...field({ type: 'select', label: 'Country' }), formKey: '2' },
        { ...field({ label: 'Search' }), formKey: '2' },
      ];
      expect(formPurposes(fields)).toEqual([
        ['cc-exp', 'nickname'],
        ['cc-number', 'nickname'],
        ['cc-number', 'cc-exp'],
        [],
        ['country'],
      ]);
    });
  });
});
