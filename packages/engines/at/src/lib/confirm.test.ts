import type { Finding } from '@clear-a11y/core';
import {
  confirmedSpeech,
  confirmFindings,
  expectedSpeech,
  matchSpoken,
  MAX_CONFIRMED_SPEECH_CHARS,
  MAX_CONFIRMED_SPEECH_LINES,
  spokenInOrder,
} from './confirm.js';
import type { VirtualReading } from './spoken.js';
import { virtualFindings } from './virtual-checks.js';

const ctx = {
  url: 'http://x/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};
const rect = (x: number, y: number) => ({ x, y, width: 50, height: 20 });

/** One finding per confirmable rule, from the same pure function the engine uses. */
function sampleFindings(): Finding[] {
  const reading: VirtualReading = {
    items: [
      { index: 0, phrase: 'link, Cart Cart', selector: '#basket-link' },
      {
        index: 1,
        phrase: 'Step 3: Post it',
        selector: '#steps',
        text: true,
        rect: rect(0, 60),
        reorder: {
          item: '#s3',
          container: '#return-steps',
          kind: 'flex-direction: column-reverse',
        },
      },
      {
        index: 2,
        phrase: 'Step 1: Pack it',
        selector: '#steps',
        text: true,
        rect: rect(0, 0),
        reorder: {
          item: '#s1',
          container: '#return-steps',
          kind: 'flex-direction: column-reverse',
        },
      },
      {
        index: 3,
        phrase: 'button, Qty 2 Desk lamp',
        selector: '#deal-lamp',
        nameParts: [
          { text: 'Qty 2', rect: rect(100, 0) },
          { text: 'Desk lamp', rect: rect(0, 0) },
        ],
      },
    ],
    headings: [
      { phrase: 'heading, Shop, level 1', selector: '#h1' },
      { phrase: 'heading, Reviews, level 3', selector: '#reviews' },
      // A second heading under the h1, so the h1 -> h3 skip is not a lone skip (which no longer asks).
      { phrase: 'heading, Delivery, level 2', selector: '#delivery' },
    ],
    landmarks: [],
    truncated: false,
  };
  return virtualFindings(ctx, reading);
}

describe('real screen reader confirmation', () => {
  it('knows what a real reader must say for each linear-reading rule', () => {
    const byRule = new Map(sampleFindings().map((f) => [f.ruleId, f]));
    expect(expectedSpeech(byRule.get('at/announcement-redundant')!)).toEqual(['cart cart']);
    expect(expectedSpeech(byRule.get('at/reading-order')!)).toEqual([
      'step 3 post it',
      'step 1 pack it',
    ]);
    expect(expectedSpeech(byRule.get('at/announcement-order')!)).toEqual(['qty 2 desk lamp']);
    // Heading navigation needs the reader's heading key: not confirmable from a linear read.
    expect(expectedSpeech(byRule.get('at/heading-outline')!)).toBeUndefined();
  });

  it('ignores findings that did not come from the virtual screen reader', () => {
    const [f] = sampleFindings();
    expect(expectedSpeech({ ...f!, evidence: { announcement: 'Cart Cart' } })).toBeUndefined();
  });

  it('matches whole words, in order, across phrases', () => {
    const log = ['Cart Cart, link', 'Step 3: Post it', 'Step 1: Pack it'];
    expect(spokenInOrder(log, ['step 3 post it', 'step 1 pack it'])).toBe(true);
    expect(spokenInOrder(log, ['step 1 pack it', 'step 3 post it'])).toBe(false);
    expect(spokenInOrder(log, ['cart cart'])).toBe(true);
    expect(spokenInOrder(['Cartoon Cart'], ['cart cart'])).toBe(false);
    expect(spokenInOrder(log, [])).toBe(false);
  });

  it('only raises confidence: never adds, removes or re-tiers a finding', () => {
    const findings = sampleFindings();
    const log = [
      'Cart Cart, link',
      'Step 3: Post it',
      'Step 1: Pack it',
      'Qty 2 Desk lamp, button',
    ];
    const out = confirmFindings(findings, log, 'voiceover');
    expect(out).toHaveLength(findings.length);
    out.forEach((f, i) => {
      expect(f.id).toBe(findings[i]!.id);
      expect(f.tier).toBe(findings[i]!.tier);
      expect(f.confidence).toBeGreaterThanOrEqual(findings[i]!.confidence);
    });
    const confirmed = out.filter((f) => f.evidence.data?.['confirmedBy'] === 'voiceover');
    expect(confirmed.map((f) => f.ruleId).sort()).toEqual([
      'at/announcement-order',
      'at/announcement-redundant',
      'at/reading-order',
    ]);
    const redundant = out.find((f) => f.ruleId === 'at/announcement-redundant')!;
    expect(redundant.confidence).toBe(0.8);
    expect(redundant.tier).toBe('needs-review');
  });

  it('changes nothing when the real reader said something else (or nothing)', () => {
    const findings = sampleFindings();
    expect(confirmFindings(findings, [], 'nvda')).toEqual(findings);
    expect(confirmFindings(findings, ['Cart, link', 'Step 1: Pack it'], 'nvda')).toEqual(findings);
  });

  it('keeps the phrases the real reader said for each confirmed finding, apart from the virtual reading', () => {
    const findings = sampleFindings();
    // Recorded VoiceOver output for the sample page (phrasing and order as a real reader logs it).
    const log = [
      'Shop, heading level 1',
      'link, Cart Cart',
      'Step 3: Post it',
      'Step 1: Pack it',
      'Qty 2 Desk lamp, button',
      'end of web content',
    ];
    const out = confirmFindings(findings, log, 'voiceover');
    const said = (rule: string) =>
      out.find((f) => f.ruleId === rule)!.evidence.data?.['confirmedSpeech'];
    expect(said('at/announcement-redundant')).toBe('link, Cart Cart');
    expect(said('at/reading-order')).toBe('Step 3: Post it\nStep 1: Pack it');
    expect(said('at/announcement-order')).toBe('Qty 2 Desk lamp, button');
    // The virtual reader's own text is left as it was.
    out.forEach((f, i) => expect(f.evidence.announcement).toBe(findings[i]!.evidence.announcement));
    // Findings the reader did not confirm get neither key.
    const outline = out.find((f) => f.ruleId === 'at/heading-outline')!;
    expect(outline.evidence.data?.['confirmedBy']).toBeUndefined();
    expect(outline.evidence.data?.['confirmedSpeech']).toBeUndefined();
  });

  it('finds the phrases that hold the matched words, also when a part spans two phrases', () => {
    const log = ['Main', 'Step 3:', 'Post it', 'Other', 'Step 1: Pack it'];
    expect(matchSpoken(log, ['step 3 post it', 'step 1 pack it'])).toEqual([1, 2, 4]);
    expect(matchSpoken(log, ['step 1 pack it', 'step 3 post it'])).toBeUndefined();
    expect(matchSpoken(log, [])).toBeUndefined();
    // Phrases with no words (punctuation only) are skipped without shifting the indexes.
    expect(matchSpoken(['…', 'Cart Cart'], ['cart cart'])).toEqual([1]);
  });

  it('clips what the real reader said to the same limits as the virtual reading', () => {
    const many = Array.from({ length: 30 }, (_, i) => `phrase ${i}`);
    const lines = confirmedSpeech(
      many,
      many.map((_, i) => i),
    )!.split('\n');
    expect(lines).toHaveLength(MAX_CONFIRMED_SPEECH_LINES + 1);
    expect(lines.at(-1)).toBe('… (10 more phrases)');

    const long = Array.from({ length: 15 }, () => 'word '.repeat(100));
    const text = confirmedSpeech(
      long,
      long.map((_, i) => i),
    )!;
    expect(text.length).toBeLessThanOrEqual(MAX_CONFIRMED_SPEECH_CHARS + 40);
    expect(text.split('\n')[0]!.length).toBeLessThanOrEqual(300);
    expect(text.split('\n')[0]!.endsWith('…')).toBe(true);

    expect(confirmedSpeech(['  ', '\n'], [0, 1, 7])).toBeUndefined();
  });

  it('stays fast on a long adversarial log', () => {
    const log = [`${'a '.repeat(50_000)}!`, ' \t'.repeat(50_000), 'x'.repeat(100_000)];
    const start = Date.now();
    expect(matchSpoken(log, ['a a b'])).toBeUndefined();
    expect(confirmedSpeech(log, [0, 1, 2])!.length).toBeLessThanOrEqual(MAX_CONFIRMED_SPEECH_CHARS);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
