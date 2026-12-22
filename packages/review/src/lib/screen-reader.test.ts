import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import { toOverlayItem } from './live.js';
import { createManualFinding } from './manual.js';
import { MAX_ANNOUNCEMENT_LINES } from './evidence.js';
import {
  confirmedSentence,
  confirmedSpeechLines,
  LIVE_READING_NOTE,
  liveReading,
  MAX_ORDER_ITEMS,
  MAX_SPEECH_LINES,
  screenReaderView,
  speechLines,
  VIRTUAL_READER_SOURCE,
} from './screen-reader.js';
import { addManualFinding, applyVerdict, createSession } from './session.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2026-12-21T10:00:00.000Z');

/** engine-at's reading-order question from the virtual screen reader, as it writes it. */
const readingOrder = (data: Record<string, unknown> = {}) =>
  finding({
    ruleId: 'at/reading-order',
    engine: 'engine-at',
    wcag: ['1.3.2'],
    tier: 'needs-review',
    selector: '.steps',
    message:
      'A screen reader reads these items as "Pay", "Ship", but the page shows them as "Ship", "Pay".',
    question: 'Does reading these items in the order "Pay", "Ship" change their meaning?',
    evidence: {
      announcement: 'Pay / Ship',
      data: {
        source: VIRTUAL_READER_SOURCE,
        reorderedBy: 'flex order',
        spokenOrder: ['Pay', 'Ship'],
        visualOrder: ['Ship', 'Pay'],
        ...data,
      },
    },
  });

/** A status message question: the announcement recorder's lines, not the virtual reader. */
const statusMessage = finding({
  ruleId: 'at/status-message-politeness',
  engine: 'engine-at',
  wcag: ['4.1.3'],
  tier: 'needs-review',
  selector: '#basket',
  message: 'The basket count is announced assertively.',
  evidence: {
    announcement: 'assertive: "3 items in your basket"\npolite: "Saved"',
    axTree: '- status:\n  - text: 3 items in your basket',
  },
});

describe('screen reader panel (#182 item 3)', () => {
  it("shows the virtual screen reader's phrases and the order read next to the order shown", () => {
    const view = screenReaderView(readingOrder());
    expect(view).toEqual({
      source: 'virtual',
      note: expect.stringContaining('not a specific screen reader'),
      speech: { items: ['Pay', 'Ship'], more: 0 },
      order: {
        read: { items: ['Pay', 'Ship'], more: 0 },
        shown: { items: ['Ship', 'Pay'], more: 0 },
      },
    });
    expect(view?.note).toContain('virtual screen reader');
  });

  it('shows recorded live-region announcements one per line, and the accessibility tree', () => {
    const view = screenReaderView(statusMessage);
    expect(view?.source).toBe('recorded');
    expect(view?.note).toContain('Not the output of a specific screen reader');
    // Not split on " / ": only the virtual reader joins phrases that way.
    expect(view?.speech?.items).toEqual(['assertive: "3 items in your basket"', 'polite: "Saved"']);
    expect(view?.axTree).toBe('- status:\n  - text: 3 items in your basket');
    expect(screenReaderView(statusMessage, { axTree: false })?.axTree).toBeUndefined();
  });

  it('splits a reading order announcement into phrases even outside the virtual reader', () => {
    // engine-at's float-column check writes the reading as phrases joined with " / ".
    const f = finding({
      ruleId: 'at/reading-order',
      evidence: {
        announcement: 'Plants / Delivery / We sell plants',
        data: { spokenOrder: ['Plants', 'Delivery'], visualOrder: ['Plants', 'We sell plants'] },
      },
    });
    const view = screenReaderView(f);
    expect(view?.source).toBe('recorded');
    expect(view?.speech?.items).toEqual(['Plants', 'Delivery', 'We sell plants']);
    expect(view?.order?.shown.items).toEqual(['Plants', 'We sell plants']);
  });

  it('shows the landmark list and the parts of a name read out of order', () => {
    const landmark = finding({
      ruleId: 'at/landmark-navigation',
      evidence: {
        announcement: 'navigation',
        data: { source: VIRTUAL_READER_SOURCE, landmarks: ['banner', 'navigation', 'navigation'] },
      },
    });
    expect(screenReaderView(landmark)?.landmarks).toEqual({
      items: ['banner', 'navigation', 'navigation'],
      more: 0,
    });
    const parts = finding({
      ruleId: 'at/announcement-order',
      evidence: {
        announcement: 'link, Read more Pricing',
        data: {
          source: VIRTUAL_READER_SOURCE,
          spokenParts: ['Read more', 'Pricing'],
          visualParts: ['Pricing', 'Read more'],
        },
      },
    });
    expect(screenReaderView(parts)?.order).toEqual({
      read: { items: ['Read more', 'Pricing'], more: 0 },
      shown: { items: ['Pricing', 'Read more'], more: 0 },
    });
  });

  it('says when the real screen reader confirmed a virtual finding, and only then', () => {
    const view = screenReaderView(readingOrder({ confirmedBy: 'voiceover' }));
    expect(view?.confirmedBy).toBe('VoiceOver');
    expect(view?.confirmed).toBe(confirmedSentence('VoiceOver'));
    expect(screenReaderView(readingOrder({ confirmedBy: 'nvda' }))?.confirmedBy).toBe('NVDA');
    // Unknown readers, and findings the virtual reader didn't produce, are not confirmed.
    expect(screenReaderView(readingOrder({ confirmedBy: 'jaws' }))?.confirmedBy).toBeUndefined();
    expect(
      screenReaderView(readingOrder({ confirmedBy: 'toString' }))?.confirmedBy,
    ).toBeUndefined();
    const notVirtual = finding({
      evidence: { announcement: 'polite: "Saved"', data: { confirmedBy: 'voiceover' } },
    });
    expect(screenReaderView(notVirtual)?.confirmedBy).toBeUndefined();
  });

  it('shows what the real screen reader said, named and apart from the virtual reading', () => {
    // Recorded NVDA output stored by engine-at's confirmFindings.
    const view = screenReaderView(
      readingOrder({ confirmedBy: 'nvda', confirmedSpeech: 'Pay  link\nShip, clickable' }),
    );
    expect(view?.confirmedSpeechLabel).toBe('What NVDA said');
    expect(view?.confirmedSpeech).toEqual({ items: ['Pay link', 'Ship, clickable'], more: 0 });
    // The virtual screen reader's lines stay as they were.
    expect(view?.speech?.items).toEqual(['Pay', 'Ship']);
    // Without a known reader, or with no text, nothing is shown.
    expect(
      screenReaderView(readingOrder({ confirmedSpeech: 'Pay' }))?.confirmedSpeech,
    ).toBeUndefined();
    expect(
      screenReaderView(readingOrder({ confirmedBy: 'jaws', confirmedSpeech: 'Pay' }))
        ?.confirmedSpeech,
    ).toBeUndefined();
    const empty = screenReaderView(readingOrder({ confirmedBy: 'nvda', confirmedSpeech: ' \n ' }));
    expect(empty?.confirmedSpeech).toBeUndefined();
    expect(empty?.confirmedSpeechLabel).toBeUndefined();
    expect(
      screenReaderView(readingOrder({ confirmedBy: 'nvda', confirmedSpeech: ['Pay'] }))
        ?.confirmedSpeech,
    ).toBeUndefined();
  });

  it('clips what the real screen reader said as a logged reading is clipped', () => {
    const long = Array.from({ length: 50 }, (_, i) => `phrase ${i}`).join('\n');
    const lines = confirmedSpeechLines(long)!;
    // MAX_ANNOUNCEMENT_LINES phrases and the line that counts the rest.
    expect(lines.items).toHaveLength(MAX_ANNOUNCEMENT_LINES + 1);
    expect(lines.items.at(-1)).toBe('… (30 more lines)');
    // Bounded on a long adversarial string.
    const start = Date.now();
    expect(confirmedSpeechLines(' \n'.repeat(200_000))).toBeUndefined();
    expect(confirmedSpeechLines('a'.repeat(500_000))!.items[0]!.length).toBeLessThanOrEqual(300);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('has only the tree when that is all the finding carries, and nothing without evidence', () => {
    const tree = screenReaderView(finding({ evidence: { axTree: '- button "Pay now"' } }));
    expect(tree).toEqual({
      source: 'tree',
      note: expect.stringContaining('accessibility tree'),
      axTree: '- button "Pay now"',
    });
    expect(screenReaderView(finding())).toBeUndefined();
    expect(screenReaderView(finding({ evidence: { announcement: '  \n ' } }))).toBeUndefined();
    // One order list without the other shows nothing.
    expect(
      screenReaderView(finding({ evidence: { data: { spokenOrder: ['a', 'b'] } } })),
    ).toBeUndefined();
  });

  it('reads evidence defensively and caps what it shows', () => {
    const many = Array.from({ length: MAX_ORDER_ITEMS + 5 }, (_, i) => `Step ${i + 1}`);
    const view = screenReaderView(
      readingOrder({ spokenOrder: [...many, 7, null, ''], visualOrder: 'not a list' }),
    );
    expect(view?.order).toBeUndefined();
    const capped = screenReaderView(readingOrder({ spokenOrder: many, visualOrder: many }));
    expect(capped?.order?.read.items).toHaveLength(MAX_ORDER_ITEMS);
    expect(capped?.order?.read.more).toBe(5);
    const lines = speechLines(
      Array.from({ length: MAX_SPEECH_LINES + 3 }, (_, i) => `p${i}`).join(' / '),
      true,
    );
    expect(lines.items).toHaveLength(MAX_SPEECH_LINES);
    expect(lines.more).toBe(3);
    const long = speechLines('x'.repeat(5000), false);
    expect(long.items[0]?.length).toBeLessThanOrEqual(300);
    expect(long.items[0]?.endsWith('…')).toBe(true);
  });

  it('handles long adversarial announcements quickly', () => {
    const evil = `${' / '.repeat(50_000)}${'\n \t'.repeat(50_000)}a`;
    const start = Date.now();
    const view = screenReaderView(
      finding({ evidence: { announcement: evil, data: { source: VIRTUAL_READER_SOURCE } } }),
    );
    expect(Date.now() - start).toBeLessThan(1000);
    expect(view?.speech?.items.length ?? 0).toBeLessThanOrEqual(MAX_SPEECH_LINES);
  });

  it("says a logged issue's reading is the virtual screen reader's, when the issue was logged", () => {
    const logged = createManualFinding({
      page: { url: 'http://127.0.0.1:4173/a.html', state: 'default', viewport: 'desktop' },
      selector: '#menu',
      sc: '4.1.2',
      note: 'The menu button does not say whether it is open.',
      tester: 'Sam Tester',
      evidence: {
        announcement:
          'Before: link, Shop / Sale\nThis element: button, Menu\nAfter: heading, Socks, level 1',
        axTree: '- button "Menu"',
      },
      now: NOW,
    });
    const view = screenReaderView(logged, { axTree: false });
    expect(view?.source).toBe('logged');
    expect(view?.note).toMatch(/virtual screen reader when the issue was logged/);
    expect(view?.note).toMatch(/not a specific screen reader/);
    // One stop a line: a phrase with " / " in it stays whole.
    expect(view?.speech?.items).toEqual([
      'Before: link, Shop / Sale',
      'This element: button, Menu',
      'After: heading, Socks, level 1',
    ]);
    expect(view?.axTree).toBeUndefined();
    // Without the announcement, a logged issue has only its tree, as before.
    const treeOnly = createManualFinding({
      page: logged.page,
      selector: '#menu',
      sc: '4.1.2',
      note: 'The menu button does not say whether it is open.',
      tester: 'Sam Tester',
      evidence: { axTree: '- button "Menu"' },
      now: NOW,
    });
    expect(screenReaderView(treeOnly)?.source).toBe('tree');
    // The same text on a scan finding is a recorded announcement, not a logged reading.
    expect(screenReaderView({ evidence: logged.evidence })?.source).toBe('recorded');
  });

  it('is in the overlay item when the evidence has it', () => {
    const item = toOverlayItem({ finding: readingOrder() }, 1, 1, 1);
    expect(item.screenReader?.order?.read.items).toEqual(['Pay', 'Ship']);
    expect(toOverlayItem({ finding: finding() }, 1, 1, 1).screenReader).toBeUndefined();
  });

  it('is in the audit report, escaped, and a logged issue shows its tree once', () => {
    const hostile = readingOrder({
      spokenOrder: ['<img src=x onerror=alert(1)>', 'Ship'],
      confirmedBy: 'nvda',
      confirmedSpeech: '<b>Pay</b>\nShip',
    });
    let s = createSession({
      result: scanResult([hostile, statusMessage]),
      reportPath: 'report.json',
      tester: 'Sam Tester',
      now: NOW,
    });
    s = applyVerdict(s, {
      findingId: hostile.id,
      verdict: 'confirmed',
      timeSpentMs: 1000,
      now: NOW,
    });
    s = addManualFinding(
      s,
      createManualFinding({
        page: hostile.page,
        selector: '#more',
        sc: '2.4.4',
        note: 'The link says only "More".',
        tester: 'Sam Tester',
        evidence: { axTree: '- link "More"' },
        now: NOW,
      }),
      NOW,
    );
    const html = renderAuditHtml(
      buildAuditReport(s, { name: 'clear-a11y', version: '0.1.0' }, NOW),
    );
    expect(html).toContain('<dt>Screen reader</dt>');
    expect(html).toContain('<p><strong>Read in this order:</strong></p>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain(confirmedSentence('NVDA'));
    expect(html).toContain(
      '<p><strong>What NVDA said:</strong></p><ol><li>&lt;b&gt;Pay&lt;/b&gt;</li><li>Ship</li></ol>',
    );
    expect(html).toContain('<li>polite: &quot;Saved&quot;</li>');
    expect(html).toContain('<pre class="ax">- status:');
    expect(html.match(/<pre class="ax">- link &quot;More&quot;<\/pre>/g)).toHaveLength(1);
  });
});

describe('live reading in the overlay (#398)', () => {
  const READING = [
    'Before: link, Shoes',
    'Before: end of navigation, Main',
    'This element: link, Trail Shop',
    'After: heading, Trail shoes, level 1',
  ].join('\n');

  it("shows the virtual screen reader's lines, labelled as the offline model", () => {
    const r = liveReading('read', READING);
    expect(r.status).toBe('read');
    expect(r.speech).toEqual({ items: READING.split('\n'), more: 0 });
    expect(r.note).toBe(LIVE_READING_NOTE);
    expect(r.note).toContain('virtual screen reader');
    expect(r.note).toContain('not a real screen reader');
    expect(r.message).toBe('Read 4 lines: the element and the items just before and after it.');
  });

  it("keeps a phrase that contains ' / ' whole: one stop per line", () => {
    const r = liveReading('read', 'This element: button, Save / Send');
    expect(r.speech?.items).toEqual(['This element: button, Save / Send']);
    expect(r.message).toBe('Read 1 line: the element and the items just before and after it.');
  });

  it("clips the reading as a logged issue's: lines, then characters", () => {
    const many = Array.from({ length: 50 }, (_, i) => `After: link, Item ${i}`).join('\n');
    const r = liveReading('read', many);
    expect(r.speech?.items).toHaveLength(MAX_ANNOUNCEMENT_LINES + 1);
    expect(r.speech?.items.at(-1)).toBe('… (30 more lines)');
    const wide = liveReading('read', `This element: ${'x'.repeat(5000)}`);
    const joined = (wide.speech?.items ?? []).join('\n');
    expect(joined.length).toBeLessThan(3100);
  });

  it('handles a long adversarial reading quickly', () => {
    const hostile = `${' \t'.repeat(1000)}This element: ${'a '.repeat(100_000)}\n`.repeat(3);
    const started = performance.now();
    const r = liveReading('read', hostile);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(r.speech?.items[0]).toMatch(/^This element: a a/);
    for (const line of r.speech?.items ?? []) expect(line.length).toBeLessThanOrEqual(300);
  });

  it('says when the element was never reached, also for a reading with no text', () => {
    for (const r of [liveReading('not-reached'), liveReading('read', ' \n \n')]) {
      expect(r.status).toBe('not-reached');
      expect(r.message).toContain('never reached this element');
      expect(r.message).toContain('hidden from screen readers');
      expect(r.speech).toBeUndefined();
      expect(r.note).toBeUndefined();
    }
  });

  it('says what happened when there is no reading', () => {
    expect(liveReading('timeout').message).toContain('within 15 seconds');
    expect(liveReading('timeout', undefined, 1000).message).toContain('within 1 second.');
    expect(liveReading('failed').message).toBe(
      'The virtual screen reader could not run on this page.',
    );
    expect(liveReading('busy').message).toContain('still running');
    expect(liveReading('none').message).toContain('No element to read');
    for (const status of ['timeout', 'failed', 'busy', 'none'] as const) {
      const r = liveReading(status, READING);
      expect(r.status).toBe(status);
      expect(r.speech).toBeUndefined();
    }
  });
});
