import {
  findMixedDirectionBreaks,
  isRtlLanguage,
  mixedDirectionTextRule,
  type BidiParagraph,
} from './mixed-direction-text.js';

/** A left-to-right English block, with optional inline elements given by their text. */
function block(
  text: string,
  spans: Array<{ selector: string; text: string; lang?: string; resolved?: boolean }> = [],
  extra: Partial<BidiParagraph> = {},
): BidiParagraph {
  return {
    selector: '#block',
    text,
    direction: 'ltr',
    lang: 'en',
    spans: spans.map((s) => {
      const start = text.indexOf(s.text);
      if (start < 0) throw new Error(`no "${s.text}" in "${text}"`);
      return {
        selector: s.selector,
        start,
        end: start + s.text.length,
        ...(s.lang ? { lang: s.lang } : {}),
        resolved: s.resolved ?? false,
      };
    }),
    ...extra,
  };
}

describe('at/mixed-direction-text', () => {
  it('has rule metadata', () => {
    expect(mixedDirectionTextRule.id).toBe('at/mixed-direction-text');
    expect(mixedDirectionTextRule.wcag).toEqual(['1.3.2']);
    expect(mixedDirectionTextRule.tier).toBe('needs-review');
  });

  it('finds Latin text in a Hebrew passage marked with lang but no dir (H56)', () => {
    const p = block('The title says "פעילות הבינאום, W3C" in Hebrew.', [
      { selector: '#title-he', text: 'פעילות הבינאום, W3C', lang: 'he' },
    ]);
    expect(findMixedDirectionBreaks(p)).toEqual([
      {
        selector: '#title-he',
        kind: 'element',
        text: 'פעילות הבינאום, W3C',
        // Read from right to left, the page shows ", W3C" first: it should come last.
        shownRightToLeft: [', W3C', 'פעילות הבינאום'],
        writtenRightToLeft: ['פעילות הבינאום,', 'W3C'],
        moves: 'latin',
        lang: 'he',
      },
    ]);
  });

  it('finds punctuation that ends a quoted Arabic title drawn on the wrong side (H34)', () => {
    const p = block('The title is "مفتاح معايير الويب!" in Arabic.', [], {
      selector: '#arabic-title',
    });
    expect(findMixedDirectionBreaks(p)).toEqual([
      {
        selector: '#arabic-title',
        kind: 'quote',
        text: 'مفتاح معايير الويب!',
        shownRightToLeft: ['!', 'مفتاح معايير الويب'],
        writtenRightToLeft: ['مفتاح معايير الويب!'],
        moves: 'punctuation',
        lang: 'en',
      },
    ]);
  });

  it('finds a number that starts a Hebrew price drawn on the wrong side of it', () => {
    const p = block('The landlord\'s sign gives the rent as "4500 ₪ לחודש" in Hebrew.', [
      { selector: '#rent-he', text: '4500 ₪ לחודש', lang: 'he' },
    ]);
    expect(findMixedDirectionBreaks(p)).toEqual([
      {
        selector: '#rent-he',
        kind: 'element',
        text: '4500 ₪ לחודש',
        // The number follows the English before it (W7) and is drawn on the left of the Hebrew:
        // read from right to left, "a month" comes first and the price last.
        shownRightToLeft: ['לחודש', '4500 ₪'],
        writtenRightToLeft: ['4500', '₪ לחודש'],
        moves: 'number',
        lang: 'he',
      },
    ]);
    // The fix: dir="rtl" lays the price out on its own.
    expect(
      findMixedDirectionBreaks(
        block('The landlord\'s sign gives the rent as "4500 ₪ לחודש" in Hebrew.', [
          { selector: '#rent-he', text: '4500 ₪ לחודש', lang: 'he', resolved: true },
        ]),
      ),
    ).toEqual([]);
  });

  it('finds a right-to-left block on a left-to-right page', () => {
    const p = block('שלום עולם!', [], { selector: '#greeting' });
    const [found] = findMixedDirectionBreaks(p);
    expect(found).toMatchObject({
      selector: '#greeting',
      kind: 'paragraph',
      shownRightToLeft: ['!', 'שלום עולם'],
      writtenRightToLeft: ['שלום עולם!'],
    });
  });

  it('reads each line after a <br> as its own paragraph', () => {
    const p = block('Greeting:\n"שלום!"');
    expect(findMixedDirectionBreaks(p).map((b) => b.text)).toEqual(['שלום!']);
  });

  it('leaves the fixes alone: a right-to-left mark (H34), dir (H56), <bdi>', () => {
    expect(
      findMixedDirectionBreaks(block('The title is "مفتاح معايير الويب!\u200f" in Arabic.')),
    ).toEqual([]);
    expect(
      findMixedDirectionBreaks(
        block('The title says "פעילות הבינאום, W3C" in Hebrew.', [
          { selector: '#title-he', text: 'פעילות הבינאום, W3C', lang: 'he', resolved: true },
        ]),
      ),
    ).toEqual([]);
    expect(
      findMixedDirectionBreaks(
        block('Posted by إيان: 3 posts', [{ selector: 'bdi', text: 'إيان', resolved: true }]),
      ),
    ).toEqual([]);
  });

  it('leaves text that shows in its written order alone', () => {
    // A Hebrew word inside an English sentence is part of the sentence.
    expect(
      findMixedDirectionBreaks(
        block('The Hebrew word שלום means peace.', [
          { selector: '#shalom', text: 'שלום', lang: 'he' },
        ]),
      ),
    ).toEqual([]);
    expect(findMixedDirectionBreaks(block('The word שלום means peace, and so does سلام.'))).toEqual(
      [],
    );
    // Numbers inside right-to-left text stay with it.
    expect(findMixedDirectionBreaks(block('He wrote "שלום 123" on the card.'))).toEqual([]);
    // Brackets are drawn mirrored, so they still hold the Hebrew.
    expect(findMixedDirectionBreaks(block('She signed it "(שלום)" twice.'))).toEqual([]);
    // Mostly Latin: not a right-to-left passage.
    expect(
      findMixedDirectionBreaks(
        block('Choose עברית (Hebrew) here', [{ selector: '#lang', text: 'עברית (Hebrew)' }]),
      ),
    ).toEqual([]);
  });

  it('leaves right-to-left blocks, explicit controls and text with no right-to-left letters alone', () => {
    expect(findMixedDirectionBreaks(block('שלום עולם!', [], { direction: 'rtl' }))).toEqual([]);
    expect(findMixedDirectionBreaks(block('He said "\u2067שלום!\u2069" and left.'))).toEqual([]);
    expect(findMixedDirectionBreaks(block('Hello "world!" again.'))).toEqual([]);
    expect(findMixedDirectionBreaks(block(''))).toEqual([]);
  });

  it('stays fast on long and adversarial text', () => {
    const start = Date.now();
    findMixedDirectionBreaks(block(`${'«'.repeat(50_000)}${'ש!'.repeat(50_000)}`));
    findMixedDirectionBreaks(block(`${'"ש!'.repeat(50_000)}`));
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('isRtlLanguage', () => {
  it('reads the language and the script subtag', () => {
    expect(isRtlLanguage('he')).toBe(true);
    expect(isRtlLanguage('ar-EG')).toBe(true);
    expect(isRtlLanguage('fa_IR')).toBe(true);
    expect(isRtlLanguage('ku-Arab')).toBe(true);
    expect(isRtlLanguage('pa-Arab')).toBe(true);
    expect(isRtlLanguage('az-Latn')).toBe(false);
    expect(isRtlLanguage('pa')).toBe(false);
    expect(isRtlLanguage('en')).toBe(false);
    expect(isRtlLanguage(undefined)).toBe(false);
  });
});
