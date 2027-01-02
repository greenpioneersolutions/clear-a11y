import {
  createFinding,
  createRedactionSet,
  parseFlow,
  REDACTED,
  SCAN_RESULT_SCHEMA_VERSION,
  type ScanResult,
} from '@clear-a11y/core';
import {
  BASE64_EDGE_SYMBOLS,
  prepareEncodedRedaction,
  redactEncoded,
  withEncodedForms,
} from './encoded-redaction.js';
import { prepareFlows, redactFinding, redactScanResult } from './flows.js';

// Made-up values. `ok?>~pass-565b64` encodes with `+` and `/` in every alignment.
const PASSWORD = 'ok?>~pass-565b64';
const USER = 'enc-reader@example.test';

const b64 = (s: string | Uint8Array) =>
  (typeof s === 'string' ? Buffer.from(s) : Buffer.from(s)).toString('base64');
const b64url = (s: string | Uint8Array) =>
  b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const hex = (s: string) => Buffer.from(s).toString('hex');
const cssEscape = (e: string) =>
  e.replace(/^\d/, (d) => `\\3${d} `).replace(/[+/=]/g, (c) => `\\${c}`);

const mk = (...values: string[]) =>
  withEncodedForms(createRedactionSet(values.map((value) => ({ placeholder: 'x', value }))));
const set = mk(PASSWORD, USER);
const prepared = prepareEncodedRedaction([PASSWORD, USER]);

/**
 * Whether any base64 run left in `out`, decoded at any of its four shifts, holds 3 or more
 * consecutive bytes of `bytes`. The text around an encoded value must share no 3 bytes with it,
 * or this reports that text as a leak. An independent decoder: CSS escapes dropped, `%2B`/`%2F` read,
 * both alphabets.
 */
function leaksBytes(out: string, bytes: Uint8Array): boolean {
  // Each piece between redaction markers is decoded on its own, and the marker's own letters
  // are never read as base64.
  const pieces = out.split(REDACTED).join(' ');
  for (const m of pieces.matchAll(/[A-Za-z0-9+/\-_=%\\]+/g)) {
    const clean = m[0]
      .replace(/\\3(\d) ?/g, '$1')
      .replace(/\\/g, '')
      .replace(/%2B/gi, '+')
      .replace(/%2F/gi, '/')
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .replace(/[^A-Za-z0-9+/]/g, '');
    for (let shift = 0; shift < 4; shift++) {
      const s = clean.slice(shift);
      const decoded = Buffer.from(s.slice(0, s.length - (s.length % 4 === 1 ? 1 : 0)), 'base64');
      for (let i = 0; i + 3 <= bytes.length; i++) {
        if (decoded.includes(Buffer.from(bytes.subarray(i, i + 3)))) return true;
      }
    }
  }
  return false;
}

/** What a hostile page might wrap an encoding in: a selector, markup, a message, a URL. */
const wrappers = [
  (e: string) => `#LEAK-${e}`,
  (e: string) => `<img id="photo" data-x="${e}" src="x.png">`,
  (e: string) => `The image ${e} has no text alternative.`,
  (e: string) => `https://shop.test/account?t=${e}&lang=en`,
];

describe('redacting encoded copies of typed values', () => {
  const forms: Record<string, string> = {
    'base64, padded': b64(PASSWORD),
    'base64, unpadded': b64(PASSWORD).replace(/=/g, ''),
    'base64, URL-safe': b64url(PASSWORD),
    'base64 after 1 byte': b64(`x${PASSWORD}`),
    'base64 after 2 bytes': b64(`xy${PASSWORD}`),
    'base64 after 3 bytes': b64(`xyz${PASSWORD}`),
    // The JSON around the value shares no 3 bytes with it (a key named "password" would: "pas"),
    // so any 3 bytes of the value left after redaction are a leak, not the text around it.
    'base64 inside a longer base64 string': b64(`{"user":"a","secret":"${PASSWORD}","n":1}`),
    'URL-safe base64 after 1 byte': b64url(`x${PASSWORD}`),
    'URL-safe base64 after 2 bytes': b64url(`xy${PASSWORD}`),
    'base64 of the user name': b64(USER),
    'base64, CSS-escaped in a selector': cssEscape(b64(PASSWORD)),
    'base64, CSS-escaped with doubled backslashes': cssEscape(b64(PASSWORD)).replace(/\\/g, '\\\\'),
    'base64, percent-encoded in a URL': encodeURIComponent(b64(`x${PASSWORD}`)),
    'base64, lower-case percent escapes': encodeURIComponent(b64(`x${PASSWORD}`)).replace(
      /%2[BF]|%3D/g,
      (m) => m.toLowerCase(),
    ),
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
    'every other byte percent-encoded': Array.from(Buffer.from(PASSWORD), (b, i) =>
      i % 2 ? `%${b.toString(16)}` : String.fromCharCode(b),
    ).join(''),
    'component percent-encoding': encodeURIComponent(PASSWORD),
    'decimal HTML entities': Array.from(PASSWORD, (c) => `&#${c.charCodeAt(0)};`).join(''),
    'decimal HTML entities with leading zeros': Array.from(
      PASSWORD,
      (c) => `&#000${c.charCodeAt(0)};`,
    ).join(''),
    'hex HTML entities': Array.from(PASSWORD, (c) => `&#x${c.charCodeAt(0).toString(16)};`).join(
      '',
    ),
    'hex HTML entities, upper case': Array.from(
      PASSWORD,
      (c) => `&#X${c.charCodeAt(0).toString(16).toUpperCase()};`,
    ).join(''),
    'HTML entities escaped again, with leading zeros': Array.from(
      PASSWORD,
      (c) => `&amp;#00${c.charCodeAt(0)};`,
    ).join(''),
    'hex HTML entities escaped again, with leading zeros': Array.from(
      PASSWORD,
      (c) => `&amp;#x00${c.charCodeAt(0).toString(16)};`,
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
    '\\u{} escapes with leading zeros': Array.from(
      PASSWORD,
      (c) => `\\u{00${c.charCodeAt(0).toString(16)}}`,
    ).join(''),
    'CSS hex escapes': Array.from(PASSWORD, (c) => `\\${c.charCodeAt(0).toString(16)} `).join(''),
  };

  for (const [name, encoded] of Object.entries(forms)) {
    it(`catches ${name} embedded in a longer string`, () => {
      for (const wrap of wrappers) {
        const text = wrap(encoded);
        const out = set.redact(text);
        expect(out).toContain(REDACTED);
        expect(out).not.toContain(encoded);
        expect(leaksBytes(out, Buffer.from(PASSWORD))).toBe(false);
      }
    });
  }

  it('catches values of 4 to 7 bytes at every alignment (the short-value boundary)', () => {
    for (const value of ['pw4!', 'pw5!x', 'pw6!xy', 'pw7!xyz', 'é5xy', 'Жabc']) {
      const bytes = new TextEncoder().encode(value);
      const s = mk(value);
      for (let offset = 0; offset <= 5; offset++) {
        for (let tail = 0; tail <= 2; tail++) {
          const full = Buffer.concat([Buffer.alloc(offset, 0x9c), bytes, Buffer.alloc(tail, 0x3e)]);
          for (const enc of [full.toString('base64'), b64url(full)]) {
            for (const wrap of wrappers) {
              const out = s.redact(wrap(enc));
              expect(leaksBytes(out, bytes)).toBe(false);
            }
          }
        }
      }
    }
  });

  it('catches a CSS-escaped leading digit (base64 of a value that starts with a wide character)', () => {
    for (const value of ['Жпароль2024', '中文密码abc', '😀secretpass']) {
      const encoded = b64(value);
      expect(encoded).toMatch(/^\d/);
      const out = mk(value).redact(`#${cssEscape(encoded)} > span`);
      expect(out).toBe(`#${REDACTED} > span`);
    }
  });

  it('replaces only the decoded span and a few symbols around it, not a whole URL path', () => {
    const value = 'password1';
    const encoded = b64(value).replace(/=+$/, '');
    const url = `https://ex.com/api/v1/users-list/${encoded}/profile/edit-page?x=1`;
    const out = mk(value).redact(url);
    expect(out).toContain(REDACTED);
    expect(out.startsWith('https://ex.com/api/v1/users-')).toBe(true);
    expect(out.endsWith('/edit-page?x=1')).toBe(true);
    // The symbols of the encoding, and BASE64_EDGE_SYMBOLS (3) more on each side.
    expect(BASE64_EDGE_SYMBOLS).toBe(3);
    expect(out).toBe(`https://ex.com/api/v1/users-li${REDACTED}ofile/edit-page?x=1`);
    const selector = `#main-content_area-wrapper-${encoded} > div`;
    expect(mk(value).redact(selector)).toBe(`#main-content_area-wrapp${REDACTED} > div`);
  });

  it('replaces a base64 copy cut short at a snippet cap', () => {
    const encoded = b64(PASSWORD);
    expect(set.redact(`<img data-x="${encoded.slice(0, 12)}…`)).toBe(`<img data-x="${REDACTED}…`);
  });

  it('leaves innocent text alone', () => {
    const innocent = [
      'The image has no text alternative.',
      '#photo > img.hero',
      '#main-content_area-wrapper > div.card-list__item--active',
      'https://ex.com/api/v1/users-list/42/profile/edit-page?x=1',
      '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==">',
      b64('an unrelated value of the page'),
      hex('an unrelated value'),
      '0123456789abcdef0123456789abcdef',
      'https://shop.test/?q=encoded%20search%20term',
      '&#104;&#105; &amp;#x68; \\u0068\\u0069',
      'ok?>~',
      REDACTED,
    ];
    for (const text of innocent) expect(redactEncoded(text, prepared)).toBe(text);
  });

  it('runs in linear time on long adversarial input', () => {
    const long = `${'A'.repeat(50_000)}${b64(PASSWORD)}${'/'.repeat(50_000)}…`;
    const out = set.redact(long);
    expect(out).toContain(REDACTED);
    expect(leaksBytes(out, Buffer.from(PASSWORD))).toBe(false);
    const noise =
      '%'.repeat(100_000) + '&#'.repeat(50_000) + '\\u'.repeat(50_000) + '\\3'.repeat(50_000);
    expect(redactEncoded(noise, prepared)).toBe(noise);
  });

  it('builds what it searches for once per set and returns the same set when called again', () => {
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
    expect(redaction.redact(`#LEAK-${b64(PASSWORD)}`)).toContain(REDACTED);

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
      target: { selector: `#LEAK-${cssEscape(b64(PASSWORD))}` },
      evidence: { html: `<img id="LEAK-${b64(`xy${PASSWORD}`)}" src="x.png">` },
      message: `Image LEAK-${b64url(PASSWORD)} has no text alternative.`,
    });
    const redacted = redactFinding(finding, plain);
    const text = JSON.stringify(redacted);
    for (const leak of [b64(PASSWORD), b64(`xy${PASSWORD}`), b64url(PASSWORD), hex(PASSWORD)]) {
      expect(text).not.toContain(leak.slice(4, -4));
    }
    for (const s of [redacted.target.selector, redacted.evidence.html ?? '', redacted.message]) {
      expect(leaksBytes(s, Buffer.from(PASSWORD))).toBe(false);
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

describe('redacting base64 copies: seeded brute force', () => {
  // A fixed-seed generator, so a failure is reproducible.
  let seed = 565;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const ri = (n: number) => Math.floor(rnd() * n);
  const ASCII =
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+[]{};:,.<>?';
  const LATIN1 = 'éüßñøåçÀÉÖ';
  const WIDE = 'Жя中文ñé😀€';

  function makeValue(length: number, kind: 'ascii' | 'utf8' | 'latin1'): string {
    let s = '';
    while ([...s].length < length) {
      const pool =
        kind === 'ascii' ? ASCII : rnd() < 0.4 ? (kind === 'latin1' ? LATIN1 : WIDE) : ASCII;
      const chars = [...pool];
      s += chars[ri(chars.length)];
    }
    return s;
  }

  it('leaves no 3 consecutive bytes of the value in any base64 run, over 400 random cases', () => {
    const wraps = [
      (e: string) => e,
      (e: string) => `#LEAK-${e} > span`,
      (e: string) => `<img src="data:image/png;base64,${e}">`,
      (e: string) => `{"v":"${e}"}`,
    ];
    const kinds = ['ascii', 'utf8', 'latin1'] as const;
    for (let trial = 0; trial < 400; trial++) {
      const kind = kinds[ri(3)] ?? 'ascii';
      const value = makeValue(4 + ri(37), kind);
      const s = mk(value);
      const latin1 = [...value].every((c) => c.charCodeAt(0) <= 0xff);
      const bytes =
        kind === 'latin1' && latin1 && rnd() < 0.5
          ? Uint8Array.from(value, (c) => c.charCodeAt(0))
          : new TextEncoder().encode(value);
      const offset = ri(6);
      const full = new Uint8Array(offset + bytes.length + ri(6));
      for (let i = 0; i < full.length; i++) full[i] = ri(256);
      full.set(bytes, offset);
      let enc = Buffer.from(full).toString('base64');
      if (rnd() < 0.5) enc = enc.replace(/=+$/, '');
      if (rnd() < 0.5) enc = enc.replace(/\+/g, '-').replace(/\//g, '_');
      const wrap = wraps[ri(wraps.length)] ?? wraps[0];
      const text = wrap ? wrap(enc) : enc;
      const out = s.redact(text);
      if (leaksBytes(out, bytes)) {
        throw new Error(`leak: ${JSON.stringify({ value, offset, text, out })}`);
      }
    }
  });
});
