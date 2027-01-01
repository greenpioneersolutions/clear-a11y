import {
  HELP_LANGUAGES,
  HELP_TERMS,
  helpTermsFor,
  helpText,
  namesHelp,
  pathNamesHelp,
  primaryLanguage,
} from './help-words.js';

describe('help words (3.2.6)', () => {
  it('has the languages the repo has other word lists for', () => {
    expect([...HELP_LANGUAGES].sort()).toEqual(
      ['ar', 'de', 'en', 'es', 'fr', 'he', 'it', 'ja', 'nl', 'pt'].sort(),
    );
    for (const [lang, terms] of Object.entries(HELP_TERMS))
      expect(terms.names.length, lang).toBeGreaterThan(0);
  });

  it('normalizes names: lower case, no accents, words split on punctuation', () => {
    expect(helpText('  Häufige   Fragen! ')).toBe('haufige fragen');
    expect(helpText('Contactez-nous')).toBe('contactez nous');
    expect(helpText('Fragen & Antworten')).toBe('fragen antworten');
    expect(helpText('')).toBe('');
  });

  it('reads the primary language subtag', () => {
    expect(primaryLanguage('de-CH')).toBe('de');
    expect(primaryLanguage('PT_br')).toBe('pt');
    expect(primaryLanguage(' ')).toBe('');
    expect(primaryLanguage(undefined)).toBe('');
  });

  it("uses the page's language and English, or every language when it has no list", () => {
    expect(helpTermsFor('en-GB')).toEqual(['en']);
    expect(helpTermsFor('de')).toEqual(['de', 'en']);
    expect(helpTermsFor('fr-CA')).toEqual(['fr', 'en']);
    expect(helpTermsFor('sv')).toEqual(HELP_LANGUAGES);
    expect(helpTermsFor(undefined)).toEqual(HELP_LANGUAGES);
  });

  it('keeps every English help word it had before (no lost matches)', () => {
    for (const name of [
      'Help',
      'Helpdesk',
      'Contact',
      'Contacts',
      'Support',
      'FAQ',
      'FAQs',
      'Chat with us',
      'Livechat',
      'Frequently asked questions',
      'Customer service',
      'Get in touch',
      'Help and contact',
    ]) {
      expect(namesHelp(name, 'en'), name).toBe(true);
      expect(namesHelp(name, 'de'), name).toBe(true);
      expect(namesHelp(name), name).toBe(true);
    }
    expect(namesHelp('Supported browsers', 'en')).toBe(false);
    expect(namesHelp('Shoes', 'en')).toBe(false);
  });

  it('recognises help words in each language', () => {
    const cases: [string, string][] = [
      ['de', 'Hilfe'],
      ['de', 'Kontakt'],
      ['de', 'Häufige Fragen'],
      ['de', 'Fragen & Antworten'],
      ['de', 'Kundenservice'],
      ['fr', 'Aide'],
      ['fr', 'Contactez-nous'],
      ['fr', 'Foire aux questions'],
      ['fr', 'Service clientèle'],
      ['es', 'Ayuda'],
      ['es', 'Contáctanos'],
      ['es', 'Atención al cliente'],
      ['es', 'Preguntas frecuentes'],
      ['it', 'Aiuto'],
      ['it', 'Contatti'],
      ['it', 'Domande frequenti'],
      ['nl', 'Hulp'],
      ['nl', 'Klantenservice'],
      ['nl', 'Veelgestelde vragen'],
      ['pt', 'Ajuda'],
      ['pt', 'Fale conosco'],
      ['pt', 'Perguntas frequentes'],
      ['ja', 'お問い合わせはこちら'],
      ['ja', 'よくある質問'],
      ['ar', 'اتصل بنا'],
      ['ar', 'الأسئلة الشائعة'],
      ['he', 'צור קשר'],
      ['he', "צ'אט עם נציג"],
    ];
    for (const [lang, name] of cases) {
      expect(namesHelp(name, lang), `${lang}: ${name}`).toBe(true);
      expect(namesHelp(name), `no lang: ${name}`).toBe(true);
    }
  });

  it("keeps one language's help words out of another language's pages", () => {
    // "assistance" is French for support; in English it names a product.
    expect(namesHelp('Roadside assistance', 'en')).toBe(false);
    expect(namesHelp('Roadside assistance', 'fr')).toBe(true);
    expect(namesHelp('Kontakt', 'en')).toBe(false);
    expect(namesHelp('Kontakt', 'sv')).toBe(true);
  });

  it('matches whole words only', () => {
    expect(namesHelp('Hilfestellung beim Kauf', 'de')).toBe(false);
    expect(namesHelp('Aiutorium', 'it')).toBe(false);
    expect(namesHelp('Contactlenzen', 'nl')).toBe(false);
  });

  it('recognises help page addresses in each language', () => {
    expect(pathNamesHelp('/hilfe', 'de')).toBe(true);
    expect(pathNamesHelp('/de/kontakt/', 'de')).toBe(true);
    expect(pathNamesHelp('/aide.html', 'fr')).toBe(true);
    expect(pathNamesHelp('/contactez-nous', 'fr')).toBe(true);
    expect(pathNamesHelp('/fale-conosco/', 'pt')).toBe(true);
    expect(pathNamesHelp('/ayuda-en-linea', 'es')).toBe(true);
    expect(pathNamesHelp('/otoiawase/', 'ja')).toBe(true);
    // English addresses as before.
    expect(pathNamesHelp('/help-centre', 'de')).toBe(true);
    expect(pathNamesHelp('/contact-us', 'en')).toBe(true);
    expect(pathNamesHelp('/faq.html', 'en')).toBe(true);
    expect(pathNamesHelp('/helpers', 'en')).toBe(false);
    expect(pathNamesHelp('/kontakt', 'en')).toBe(false);
    expect(pathNamesHelp('/kontakt')).toBe(true);
    expect(pathNamesHelp('/', 'en')).toBe(false);
  });

  it('decodes encoded address segments', () => {
    expect(pathNamesHelp('/%61ide', 'fr')).toBe(true);
    expect(pathNamesHelp('/%E0%A4%A', 'fr')).toBe(false);
  });

  it('handles long adversarial names and addresses', () => {
    expect(namesHelp(`${'hilfe '.repeat(50_000)}x`, 'de')).toBe(true);
    expect(namesHelp(`${'a-'.repeat(100_000)}`, 'fr')).toBe(false);
    expect(pathNamesHelp(`/${'aide-'.repeat(50_000)}x`, 'fr')).toBe(true);
    expect(pathNamesHelp(`/${'x/'.repeat(100_000)}`)).toBe(false);
  });
});
