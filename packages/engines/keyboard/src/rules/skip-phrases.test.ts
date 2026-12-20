import {
  containsPhrase,
  isContentSkip,
  namesContentSkip,
  normalizeName,
  pointsAtContent,
  SKIP_PHRASES,
} from './skip-phrases.js';

describe('skip phrases', () => {
  it('has phrases for at least fr, de, es, it, nl, pt and ja', () => {
    for (const lang of ['fr', 'de', 'es', 'it', 'nl', 'pt', 'ja']) {
      expect(SKIP_PHRASES[lang]?.phrases.length).toBeGreaterThan(0);
    }
  });

  it('keeps every phrase normalized, so it can match a normalized name', () => {
    for (const lang of Object.values(SKIP_PHRASES)) {
      for (const p of [...lang.phrases, ...lang.exact]) expect(normalizeName(p)).toBe(p);
    }
  });

  it.each([
    'Aller au contenu',
    'Passer au contenu principal',
    'Accéder au contenu',
    'Zum Inhalt springen',
    'Direkt zum Hauptinhalt',
    'Navigation überspringen',
    'Saltar al contenido principal',
    'Ir al contenido',
    'Vai al contenuto',
    'Salta al contenuto principale',
    'Naar de inhoud',
    'Direct naar inhoud',
    'Ir para o conteúdo',
    'Pular para o conteúdo principal',
    '本文へスキップ',
    'メインコンテンツへ移動',
    'Contenu principal',
    'Skip navigation',
  ])('recognizes "%s"', (name) => {
    expect(namesContentSkip(name)).toBe(true);
    expect(isContentSkip(name)).toBe(true);
    expect(pointsAtContent(name)).toBe(true);
  });

  it.each([
    'Zum Inhaltsverzeichnis', // to the table of contents
    'Inhalt', // also "table of contents" in German
    'Inhoud',
    'Contenu',
    'Voir le contenu principal de cette offre',
    'Accueil',
    'Startseite',
    'Ayuda',
    'Skip to navigation',
  ])('does not take "%s" for a skip to the content', (name) => {
    expect(namesContentSkip(name)).toBe(false);
  });

  it('matches whole words only', () => {
    expect(containsPhrase('zum inhalt springen', 'zum inhalt')).toBe(true);
    expect(containsPhrase('zum inhaltsverzeichnis', 'zum inhalt')).toBe(false);
    expect(containsPhrase('xaller au contenu', 'aller au contenu')).toBe(false);
    // No spaces between words in Japanese: no boundary to check.
    expect(containsPhrase('本文へスキップ', '本文へ')).toBe(true);
    expect(containsPhrase('anything', '')).toBe(false);
  });

  it('normalizes case, spaces and typographic apostrophes', () => {
    expect(normalizeName('  Aller   AU\ncontenu ')).toBe('aller au contenu');
    expect(normalizeName('l’accueil')).toBe("l'accueil");
  });

  it('tells skip controls to the content from ones that go elsewhere', () => {
    expect(isContentSkip('Skip to main content')).toBe(true);
    expect(isContentSkip('Skip to footer')).toBe(false);
    expect(isContentSkip('Skip to search')).toBe(false);
    expect(isContentSkip('Skip to navigation')).toBe(false);
    expect(isContentSkip('Skip navigation')).toBe(true);
  });

  it('names the content only when it says so', () => {
    expect(pointsAtContent('Skip to main content')).toBe(true);
    expect(pointsAtContent('Jump to content')).toBe(true);
    expect(pointsAtContent('Jump to comments')).toBe(false);
  });

  it('stays fast on a long adversarial name', () => {
    const name = 'aller au '.repeat(50_000) + 'x';
    const t = Date.now();
    expect(namesContentSkip(name)).toBe(false);
    expect(isContentSkip(name)).toBe(true);
    expect(Date.now() - t).toBeLessThan(200);
  });
});
