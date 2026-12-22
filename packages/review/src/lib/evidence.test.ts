import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import {
  assembleEvidence,
  clipAxSnapshot,
  imageDataUri,
  isEvidenceImage,
  keyboardPathStart,
  MAX_ANNOUNCEMENT_CHARS,
  MAX_ANNOUNCEMENT_LINES,
  MAX_EVIDENCE_IMAGE_BYTES,
  MAX_LOGGED_FOCUS_STOPS,
  toFocusStops,
} from './evidence.js';
import { createManualFinding } from './manual.js';
import { addManualFinding, createSession } from './session.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2026-12-04T10:00:00.000Z');
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgK';

describe('logged-issue evidence: images', () => {
  it('accepts PNG and JPEG data URIs within the size limit only', () => {
    expect(isEvidenceImage(PNG)).toBe(true);
    expect(isEvidenceImage(JPEG)).toBe(true);
    expect(isEvidenceImage('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isEvidenceImage('data:image/png;base64,<script>')).toBe(false);
    expect(isEvidenceImage('artifacts/crop.png')).toBe(false);
    expect(isEvidenceImage('https://example.com/a.png')).toBe(false);
    expect(isEvidenceImage(42)).toBe(false);
    const big = `data:image/png;base64,${'A'.repeat(Math.ceil((MAX_EVIDENCE_IMAGE_BYTES * 4) / 3) + 8)}`;
    expect(isEvidenceImage(big)).toBe(false);
  });

  it('rejects a long adversarial string quickly', () => {
    const evil = `data:image/png;base64,${'A'.repeat(1_000_000)}!`;
    const started = Date.now();
    expect(isEvidenceImage(evil)).toBe(false);
    expect(isEvidenceImage(`data:image/png;base64,${'='.repeat(500_000)}`)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('encodes the first candidate that fits, PNG before the JPEG fallback', () => {
    const small = new Uint8Array([1, 2, 3]);
    const huge = new Uint8Array(MAX_EVIDENCE_IMAGE_BYTES + 1);
    expect(imageDataUri([{ mime: 'image/png', data: small }])).toBe('data:image/png;base64,AQID');
    expect(
      imageDataUri([
        { mime: 'image/png', data: huge },
        { mime: 'image/jpeg', data: small },
      ]),
    ).toBe('data:image/jpeg;base64,AQID');
    expect(imageDataUri([{ mime: 'image/png', data: huge }])).toBeUndefined();
    expect(imageDataUri([{ mime: 'image/png', data: new Uint8Array() }])).toBeUndefined();
  });
});

describe('logged-issue evidence: keyboard path', () => {
  it('exists only when the element itself was reached by a key', () => {
    expect(keyboardPathStart([])).toBeUndefined();
    expect(keyboardPathStart(['pointer'])).toBeUndefined();
    expect(keyboardPathStart(['key', 'key', 'other'])).toBeUndefined();
    expect(keyboardPathStart(['pointer', 'key', 'key'])).toBe(0);
    expect(keyboardPathStart(['other', 'key'])).toBe(0);
  });

  it('keeps the last stops when the trail is long', () => {
    const via = Array.from({ length: 80 }, () => 'key' as const);
    expect(keyboardPathStart(via)).toBe(80 - MAX_LOGGED_FOCUS_STOPS);
    expect(keyboardPathStart(via, 3)).toBe(77);
  });

  it('numbers stops from 0, clips page text and keeps a repeated stop once', () => {
    const stops = toFocusStops([
      {
        selector: '#a',
        name: '  Home\n  page ',
        role: 'link',
        rect: { x: 1.4, y: 2.6, width: 10, height: 20 },
      },
      { selector: '#a' },
      { selector: '  ' },
      { selector: '#b', name: 'x'.repeat(200), rect: { x: Number.NaN, y: 0, width: 1, height: 1 } },
      { selector: '#a' },
    ]);
    expect(stops).toEqual([
      {
        index: 0,
        selector: '#a',
        name: 'Home page',
        role: 'link',
        rect: { x: 1, y: 3, width: 10, height: 20 },
      },
      { index: 1, selector: '#b', name: `${'x'.repeat(79)}…` },
      { index: 2, selector: '#a' },
    ]);
  });

  it('keeps at most MAX_LOGGED_FOCUS_STOPS stops, ending at the element', () => {
    const raw = Array.from({ length: 70 }, (_, i) => ({ selector: `#s${i}` }));
    const stops = toFocusStops(raw);
    expect(stops).toHaveLength(MAX_LOGGED_FOCUS_STOPS);
    expect(stops[0]).toEqual({ index: 0, selector: '#s20' });
    expect(stops.at(-1)).toEqual({ index: MAX_LOGGED_FOCUS_STOPS - 1, selector: '#s69' });
  });
});

describe('logged-issue evidence: accessibility tree', () => {
  it('keeps short snapshots as they are', () => {
    expect(clipAxSnapshot('- link "Home":\n  - /url: "#home"\n')).toBe(
      '- link "Home":\n  - /url: "#home"',
    );
    expect(clipAxSnapshot('')).toBeUndefined();
    expect(clipAxSnapshot(undefined)).toBeUndefined();
    expect(clipAxSnapshot('\n \n')).toBeUndefined();
  });

  it('cuts long snapshots by lines and by characters and says so', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `- listitem "Item ${i}"`).join('\n');
    const cut = clipAxSnapshot(lines, 10) ?? '';
    expect(cut.split('\n')).toHaveLength(11);
    expect(cut.endsWith('… (40 more lines)')).toBe(true);
    const wide = clipAxSnapshot('x'.repeat(10_000), 40, 100) ?? '';
    expect(wide.length).toBeLessThan(120);
    expect(wide.endsWith('… (cut)')).toBe(true);
  });
});

describe('logged-issue evidence: stored with the issue', () => {
  const input = {
    page: { url: 'http://127.0.0.1:4173/a.html', state: 'default', viewport: 'desktop' },
    selector: '#site-header a',
    sc: '2.4.4',
    note: 'The site name link does not say it goes to the home page.',
    tester: 'Sam Tester',
    now: NOW,
  };
  const evidence = {
    screenshot: PNG,
    viewportScreenshot: JPEG,
    focusPath: [
      { index: 0, selector: '#site-nav a', name: 'Shoes' },
      { index: 1, selector: '#site-header a', name: 'Trail <b>Shop</b>', role: 'link' },
    ],
    axTree: '- link "Trail <b>Shop</b>":\n  - /url: "#home"',
    announcement:
      'Before: navigation, Main\nThis element: link, Trail <b>Shop</b>\nAfter: heading, Shoes, level 1',
  };

  it('puts each part in the standard evidence fields', () => {
    const f = createManualFinding({ ...input, html: '<a href="#home">', evidence });
    expect(f.evidence).toEqual({
      screenshot: PNG,
      focusPath: [
        { index: 0, selector: '#site-nav a', name: 'Shoes' },
        { index: 1, selector: '#site-header a', name: 'Trail <b>Shop</b>', role: 'link' },
      ],
      axTree: evidence.axTree,
      announcement: evidence.announcement,
      html: '<a href="#home">',
      data: { tester: 'Sam Tester', loggedAt: NOW.toISOString(), viewportScreenshot: JPEG },
    });
  });

  it('drops parts that are not valid, and stores nothing extra without evidence', () => {
    const f = createManualFinding({
      ...input,
      evidence: {
        screenshot: 'file:///etc/passwd',
        viewportScreenshot: 'data:text/html,x',
        axTree: '',
        announcement: ' \n ',
      },
    });
    expect(f.evidence).toEqual({ data: { tester: 'Sam Tester', loggedAt: NOW.toISOString() } });
    expect(assembleEvidence({})).toEqual({});
  });

  it('shows the evidence in the audit report, escaped, with fixed alt texts', () => {
    let s = createSession({
      result: scanResult([finding()]),
      reportPath: 'report.json',
      tester: 'Sam Tester',
      now: NOW,
      id: 'evidence-session',
    });
    s = addManualFinding(s, createManualFinding({ ...input, evidence }), NOW);
    const audit = buildAuditReport(s, { name: 'clear-a11y', version: '0.1.0' }, NOW);
    expect(audit.manual[0]?.evidence.screenshot).toBe(PNG);
    expect(audit.manual[0]?.evidence.focusPath).toHaveLength(2);
    const html = renderAuditHtml(audit);
    expect(html).toContain(`<img class="shot" src="${PNG}" alt="The element with the issue`);
    expect(html).toContain(`<img class="thumb" src="${JPEG}" alt="The part of the page`);
    expect(html).toContain(
      '<dt>Keyboard path</dt><dd><ol class="path"><li><code>#site-nav a</code> "Shoes"</li>',
    );
    expect(html).toContain('<code>#site-header a</code> link "Trail &lt;b&gt;Shop&lt;/b&gt;"');
    expect(html).toContain('<pre class="ax">- link &quot;Trail &lt;b&gt;Shop&lt;/b&gt;&quot;:');
    expect(html).not.toContain('<b>Shop</b>');
    // What the virtual screen reader said for the element and its neighbours, one stop a line.
    expect(html).toContain('<dt>Screen reader</dt>');
    expect(html).toContain('when the issue was logged');
    expect(html).toContain('<li>This element: link, Trail &lt;b&gt;Shop&lt;/b&gt;</li>');
    expect(html).toContain('<li>After: heading, Shoes, level 1</li>');
  });

  it("clips the virtual screen reader's reading around the element", () => {
    const long = Array.from({ length: 50 }, (_, i) => `After: item ${i}`).join('\n');
    const cut = assembleEvidence({ announcement: long }).announcement!;
    expect(cut.split('\n')).toHaveLength(MAX_ANNOUNCEMENT_LINES + 1);
    expect(cut.endsWith('more lines)')).toBe(true);
    const wide = assembleEvidence({
      announcement: 'x'.repeat(MAX_ANNOUNCEMENT_CHARS * 3),
    }).announcement!;
    expect(wide.length).toBeLessThanOrEqual(MAX_ANNOUNCEMENT_CHARS + 20);
  });

  it('never shows an image that is not a valid data URI, even from an edited session', () => {
    let s = createSession({
      result: scanResult([finding()]),
      reportPath: 'report.json',
      tester: 'Sam Tester',
      now: NOW,
      id: 'edited-session',
    });
    const f = createManualFinding(input);
    // A session file edited by hand: the stored values bypass createManualFinding's checks.
    const edited = {
      ...f,
      evidence: {
        ...f.evidence,
        screenshot: 'https://tracker.example/pixel.png',
        data: { ...f.evidence.data, viewportScreenshot: 'javascript:alert(1)' },
      },
    };
    s = addManualFinding(s, edited, NOW);
    const html = renderAuditHtml(
      buildAuditReport(s, { name: 'clear-a11y', version: '0.1.0' }, NOW),
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('tracker.example');
  });
});
