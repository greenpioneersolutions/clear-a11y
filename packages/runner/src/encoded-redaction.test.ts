import {
  createFinding,
  createRedactionSet,
  parseFlow,
  REDACTED,
  SCAN_RESULT_SCHEMA_VERSION,
  type ScanResult,
} from '@clear-a11y/core';
import {
  base64StableCore,
  encodedNeedles,
  MIN_ENCODED_NEEDLE_LENGTH,
  redactEncoded,
  withEncodedForms,
} from './encoded-redaction.js';
import { prepareFlows, redactFinding, redactScanResult } from './flows.js';

// Made-up values. `ok?>~pass-565b64` encodes with `+` and `/` in every alignment.
const PASSWORD = 'ok?>~pass-565b64';
const USER = 'enc-reader@example.test';

const b64 = (s: string) => Buffer.from(s).toString('base64');
const b64url = (s: string) =>
  Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const hex = (s: string) => Buffer.from(s).toString('hex');

const set = withEncodedForms(
  createRedactionSet([
    { placeholder: '${secret:password}', value: PASSWORD },
    { placeholder: '${secret:user}', value: USER },
  ]),
);
const needles = encodedNeedles([PASSWORD, USER]);

/** What a hostile page might wrap an encoding in: a selector, markup, a message. */
const wrappers = [
  (e: string) => `#LEAK-${e}`,
  (e: string) => `<img id="photo" data-x="${e}" src="x.png">`,
  (e: string) => `The image ${e} has no text alternative.`,
  (e: string) => `https://shop.test/account?t=${e}&lang=en`,
];

describe('encoded needles', () => {
  it('keeps the part of the base64 that the bytes around it do not change', () => {
    const value = Buffer.from(PASSWORD);
    for (const offset of [0, 1, 2] as const) {
      const core = base64StableCore(new Uint8Array(value), offset);
      expect(core.length).toBeGreaterThanOrEqual(MIN_ENCODED_NEEDLE_LENGTH);
      // Whatever bytes come before (a count that leaves this alignment) and after, the same core
      // is inside the encoding.
      for (const fill of [0x00, 0x41, 0x7f, 0xff]) {
        for (const lead of [offset, offset + 3, offset + 6]) {
          for (const tail of [0, 1, 2, 5]) {
            const bytes = Buffer.concat([
              Buffer.alloc(lead, fill),
              value,
              Buffer.alloc(tail, 0xff - fill),
            ]);
            expect(bytes.toString('base64')).toContain(core);
          }
        }
      }
    }
  });

  it('drops needles shorter than the minimum and values shorter than 4 characters', () => {
    expect(encodedNeedles(['abc'])).toEqual([]);
    // A 4-character value still gets hex, percent, entity and escape needles (8 or more
    // characters), but its base64 fragments are too short to match safely.
    const short = encodedNeedles(['abcd']);
    expect(short.every((n) => n.text.length >= MIN_ENCODED_NEEDLE_LENGTH)).toBe(true);
    expect(short.some((n) => n.kind === 'hex')).toBe(true);
    expect(short.some((n) => n.kind === 'base64')).toBe(false);
  });

  it('sorts needles longest first', () => {
    const lengths = needles.map((n) => n.text.length);
    expect([...lengths].sort((a, b) => b - a)).toEqual(lengths);
  });
});

describe('redacting encoded copies of typed values', () => {
  const forms: Record<string, string> = {
    'base64, padded': b64(PASSWORD),
    'base64, unpadded': b64(PASSWORD).replace(/=/g, ''),
    'base64, URL-safe': b64url(PASSWORD),
    'base64 after 1 byte': b64(`x${PASSWORD}`),
    'base64 after 2 bytes': b64(`xy${PASSWORD}`),
    'base64 after 3 bytes': b64(`xyz${PASSWORD}`),
    'base64 inside a longer base64 string': b64(`{"user":"a","password":"${PASSWORD}","n":1}`),
    'URL-safe base64 after 1 byte': b64url(`x${PASSWORD}`),
    'URL-safe base64 after 2 bytes': b64url(`xy${PASSWORD}`),
    'base64 of the user name': b64(USER),
    'base64, CSS-escaped in a selector': b64(PASSWORD).replace(/[+/=]/g, (c) => `\\${c}`),
    'base64, percent-encoded in a URL': encodeURIComponent(b64(PASSWORD)),
    'hex, lower case': hex(PASSWORD),
    'hex, upper case': hex(PASSWORD).toUpperCase(),
    'hex after a nibble': `0${hex(PASSWORD)}`,
    'every byte percent-encoded': Array.from(
      Buffer.from(PASSWORD),
      (b) => `%${b.toString(16)}`,
    ).join(''),
    'every byte percent-encoded, upper case': Array.from(
      Buffer.from(PASSWORD),
      (b) => `%${b.toString(16).toUpperCase()}`,
    ).join(''),
    'component percent-encoding': encodeURIComponent(PASSWORD),
    'decimal HTML entities': Array.from(PASSWORD, (c) => `&#${c.charCodeAt(0)};`).join(''),
    'hex HTML entities': Array.from(PASSWORD, (c) => `&#x${c.charCodeAt(0).toString(16)};`).join(
      '',
    ),
    'hex HTML entities, upper case': Array.from(
      PASSWORD,
      (c) => `&#X${c.charCodeAt(0).toString(16).toUpperCase()};`,
    ).join(''),
    'HTML entities escaped again in outerHTML': Array.from(
      PASSWORD,
      (c) => `&amp;#${c.charCodeAt(0)};`,
    ).join(''),
    '\\u escapes': Array.from(
      PASSWORD,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    ).join(''),
    '\\u escapes, upper case, in JSON': JSON.stringify(
      Array.from(
        PASSWORD,
        (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}`,
      ).join(''),
    ),
    '\\x escapes': Array.from(PASSWORD, (c) => `\\x${c.charCodeAt(0).toString(16)}`).join(''),
    '\\u{} escapes': Array.from(PASSWORD, (c) => `\\u{${c.charCodeAt(0).toString(16)}}`).join(''),
  };

  for (const [name, encoded] of Object.entries(forms)) {
    it(`catches ${name} embedded in a longer string`, () => {
      for (const wrap of wrappers) {
        const text = wrap(encoded);
        const out = set.redact(text);
        expect(out).toContain(REDACTED);
        expect(out).not.toContain(encoded);
      }
    });
  }

  it('replaces the whole base64 run, so its edge characters carry no bits of the value', () => {
    const encoded = b64(`x${PASSWORD}`);
    expect(set.redact(`#LEAK-${encoded} > img`)).toBe(`#${REDACTED} > img`);
    expect(set.redact(`data-x="${encoded}"`)).toBe(`data-x="${REDACTED}"`);
  });

  it('replaces the whole hex run', () => {
    expect(set.redact(`id="k-${hex(PASSWORD)}ff"`)).toBe(`id="k-${REDACTED}"`);
  });

  it('replaces a base64 copy cut short at a snippet cap', () => {
    const encoded = b64(PASSWORD);
    const cut = `<img data-x="${encoded.slice(0, 12)}…`;
    expect(set.redact(cut)).toBe(`<img data-x="${REDACTED}…`);
  });

  it('leaves innocent text alone', () => {
    const innocent = [
      'The image has no text alternative.',
      '#photo > img.hero',
      '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==">',
      b64('an unrelated value of the page'),
      hex('an unrelated value'),
      '0123456789abcdef0123456789abcdef',
      'https://shop.test/?q=encoded%20search%20term',
      '&#104;&#105;',
      'ok?>~',
      REDACTED,
    ];
    for (const text of innocent) expect(redactEncoded(text, needles)).toBe(text);
  });

  it('runs in linear time on long adversarial input', () => {
    const long = `${'A'.repeat(50_000)}${b64(PASSWORD)}${'/'.repeat(50_000)}…`;
    expect(set.redact(long)).toBe(REDACTED + '…');
    const noise = '%'.repeat(100_000) + '&#'.repeat(50_000) + '\\u'.repeat(50_000);
    expect(redactEncoded(noise, needles)).toBe(noise);
  });

  it('builds the needles once per set and returns the same set when called again', () => {
    const plain = createRedactionSet([{ placeholder: '${secret:pw}', value: PASSWORD }]);
    const once = withEncodedForms(plain);
    expect(withEncodedForms(plain)).toBe(once);
    expect(withEncodedForms(once)).toBe(once);
  });

  it('is applied by prepareFlows, redactFinding and redactScanResult', () => {
    const parsed = parseFlow({
      format: 'clear-a11y-flow',
      version: 1,
      id: 'shop',
      name: 'Shop',
      start: 'https://shop.test/',
      steps: [
        { do: 'type', target: { label: 'Password' }, value: '${env:CLEAR_A11Y_FLOW_ENC_PASSWORD}' },
        { do: 'scan', state: 'form' },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const { redaction } = prepareFlows([{ flow: parsed.flow }], {
      env: { CLEAR_A11Y_FLOW_ENC_PASSWORD: PASSWORD },
    });
    expect(redaction.redact(`#LEAK-${b64(PASSWORD)}`)).toBe(`#${REDACTED}`);

    const plain = createRedactionSet([{ placeholder: '${secret:pw}', value: PASSWORD }]);
    const finding = createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: {
        url: `https://shop.test/?t=${hex(PASSWORD)}`,
        state: 'shop/form',
        viewport: 'desktop',
      },
      target: { selector: `#LEAK-${b64(PASSWORD).replace(/[+/=]/g, (c) => `\\${c}`)}` },
      evidence: { html: `<img id="LEAK-${b64(`xy${PASSWORD}`)}" src="x.png">` },
      message: `Image LEAK-${b64url(PASSWORD)} has no text alternative.`,
    });
    const redacted = redactFinding(finding, plain);
    const text = JSON.stringify(redacted);
    for (const leak of [b64(PASSWORD), b64(`xy${PASSWORD}`), b64url(PASSWORD), hex(PASSWORD)]) {
      expect(text).not.toContain(leak);
      expect(text).not.toContain(leak.slice(4, -4));
    }
    expect(redacted.id).not.toBe(finding.id);

    const result: ScanResult = {
      schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
      tool: { name: 'clear-a11y', version: '0' },
      startedAt: '',
      finishedAt: '',
      targets: [],
      pages: [
        { url: `https://shop.test/?t=${b64(`x${PASSWORD}`)}`, viewport: 'desktop', states: [] },
      ],
      findings: [finding],
      errors: [
        { url: 'u', state: 's', viewport: 'v', engine: 'flow', message: `saw ${hex(PASSWORD)}` },
      ],
      summary: { total: 1, byTier: {}, byEngine: {}, bySc: {} },
      flows: [],
    };
    const out = JSON.stringify(redactScanResult(result, plain));
    for (const leak of [b64(`x${PASSWORD}`), hex(PASSWORD), b64(PASSWORD)]) {
      expect(out).not.toContain(leak.slice(4, -4));
    }
  });
});
