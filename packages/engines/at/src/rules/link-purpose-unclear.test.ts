import { judgeLinkPurpose, linkPurposeUnclearRule } from './link-purpose-unclear.js';
import type { LinkInfo } from './link-text-generic.js';

const link = (name: string, extra: Partial<LinkInfo> = {}): LinkInfo => ({
  selector: '#a',
  name,
  href: 'https://example.com/a',
  blockText: '',
  heading: '',
  description: '',
  ...extra,
});

describe('at/link-purpose-unclear', () => {
  it('has rule metadata', () => {
    expect(linkPurposeUnclearRule.id).toBe('at/link-purpose-unclear');
    expect(linkPurposeUnclearRule.wcag).toEqual(['2.4.4']);
    expect(linkPurposeUnclearRule.tier).toBe('likely');
  });

  describe('names with no letters or digits', () => {
    it('is likely with no context at all', () => {
      for (const name of ['.', '»', '→', '…', '>>']) {
        expect(judgeLinkPurpose(link(name))).toEqual({
          reason: 'symbols',
          tier: 'likely',
          context: '',
        });
      }
    });

    it('asks when the link has some context', () => {
      expect(judgeLinkPurpose(link('»', { blockText: 'Next page of results' }))).toMatchObject({
        reason: 'symbols',
        tier: 'needs-review',
      });
      expect(judgeLinkPurpose(link('→', { heading: 'Football' }))).toMatchObject({
        reason: 'symbols',
        tier: 'needs-review',
        context: 'football',
      });
    });

    it('leaves names with letters or digits, and empty names (static/link-name), alone', () => {
      expect(judgeLinkPurpose(link('2'))).toBeNull();
      expect(judgeLinkPurpose(link('Annual report'))).toBeNull();
      expect(judgeLinkPurpose(link(''))).toBeNull();
      expect(judgeLinkPurpose(link('  '))).toBeNull();
    });
  });

  describe('a generic link alone', () => {
    it('is likely with no sentence, table header, description or heading', () => {
      expect(judgeLinkPurpose(link('More'))).toEqual({
        reason: 'generic-alone',
        tier: 'likely',
        context: '',
      });
      expect(judgeLinkPurpose(link('Click here!'))?.reason).toBe('generic-alone');
    });

    it('has no finding with any context: the heading before it (H80) or a closer one', () => {
      expect(judgeLinkPurpose(link('More', { heading: 'Shipping' }))).toBeNull();
      expect(judgeLinkPurpose(link('More', { blockText: 'Shipping policy:' }))).toBeNull();
      expect(judgeLinkPurpose(link('More', { description: 'Shipping policy' }))).toBeNull();
      expect(judgeLinkPurpose(link('More', { tableHeaders: 'Shipping policy' }))).toBeNull();
      expect(judgeLinkPurpose(link('More', { parentItems: 'Shipping' }))).toBeNull();
    });

    it('is not reported twice when at/link-text-generic already groups it', () => {
      expect(judgeLinkPurpose(link('More'), true)).toBeNull();
    });

    it('leaves specific link text alone', () => {
      expect(judgeLinkPurpose(link('Workshop report'))).toBeNull();
    });

    it('reads the phrase list for the link language', () => {
      expect(judgeLinkPurpose(link('Leer más', { lang: 'es' }))?.reason).toBe('generic-alone');
      expect(judgeLinkPurpose(link('En savoir plus', { lang: 'fr' }))?.reason).toBe(
        'generic-alone',
      );
      expect(judgeLinkPurpose(link('Hier klicken', { lang: 'de-DE' }))?.reason).toBe(
        'generic-alone',
      );
      // French "Hier" means "yesterday": not generic in French.
      expect(judgeLinkPurpose(link('Hier', { lang: 'fr' }))).toBeNull();
      expect(judgeLinkPurpose(link('Leer más'))).toBeNull();
      expect(
        judgeLinkPurpose(link('En savoir plus', { lang: 'fr', heading: 'Horaires' })),
      ).toBeNull();
    });
  });

  describe('words that would explain the link, hidden from everyone', () => {
    it('is likely with no context and asks with some', () => {
      expect(judgeLinkPurpose(link('Read more', { hiddenText: 'about football' }))).toEqual({
        reason: 'hidden-text',
        tier: 'likely',
        context: '',
      });
      expect(
        judgeLinkPurpose(link('Read more', { hiddenText: 'about football', heading: 'Sport' })),
      ).toMatchObject({ reason: 'hidden-text', tier: 'needs-review' });
      expect(judgeLinkPurpose(link('»', { hiddenText: 'Next page' }))?.reason).toBe('hidden-text');
    });

    it('leaves alone specific names, aria-label names, symbols and text already in the name', () => {
      expect(judgeLinkPurpose(link('Football news', { hiddenText: '(3 new)' }))).toBeNull();
      expect(
        judgeLinkPurpose(
          link('Read more', { hiddenText: 'about football', nameFrom: 'attribute', heading: 'X' }),
        ),
      ).toBeNull();
      expect(judgeLinkPurpose(link('Read more', { hiddenText: '»', heading: 'Sport' }))).toBeNull();
      expect(judgeLinkPurpose(link('More', { hiddenText: 'more', heading: 'Sport' }))).toBeNull();
    });
  });
});
