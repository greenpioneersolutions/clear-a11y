import {
  REDACTED,
  createRedactionSet,
  cssEscapeIdentifier,
  decodeEntities,
  foldCase,
  redactionForms,
  flowEnvNameProblem,
  flowPlaceholders,
  flowSecretNameProblem,
  isSecretField,
  literalIntoSecretFieldProblem,
  parseFlowValue,
  parseSecretsFile,
  placeholderText,
  resolveFlowValues,
  secretsFileModeProblem,
} from './flow-credentials.js';
import type { Flow } from './flow.js';

const type = (value: string, label = 'Field') =>
  ({ do: 'type', target: { label }, value }) as const;
const flowOf = (...steps: Flow['steps']): Pick<Flow, 'steps'> => ({
  steps: [...steps, { do: 'scan', state: 'end' }],
});

describe('parseFlowValue', () => {
  it('reads literal text, env placeholders and secret placeholders', () => {
    expect(parseFlowValue('blue books')).toEqual({
      ok: true,
      value: { kind: 'literal', text: 'blue books' },
    });
    expect(parseFlowValue('')).toEqual({ ok: true, value: { kind: 'literal', text: '' } });
    expect(parseFlowValue('${env:CLEAR_A11Y_FLOW_SHOP_USER}')).toEqual({
      ok: true,
      value: { kind: 'env', name: 'CLEAR_A11Y_FLOW_SHOP_USER' },
    });
    expect(parseFlowValue('${secret:shop-password}')).toEqual({
      ok: true,
      value: { kind: 'secret', name: 'shop-password' },
    });
  });

  it('unescapes $${ to ${ in literal text', () => {
    expect(parseFlowValue('$${env:X}')).toEqual({
      ok: true,
      value: { kind: 'literal', text: '${env:X}' },
    });
    expect(parseFlowValue('cost: $${total}')).toEqual({
      ok: true,
      value: { kind: 'literal', text: 'cost: ${total}' },
    });
    expect(parseFlowValue('$$${x}')).toEqual({
      ok: true,
      value: { kind: 'literal', text: '$${x}' },
    });
    expect(parseFlowValue('$5 and $$')).toEqual({
      ok: true,
      value: { kind: 'literal', text: '$5 and $$' },
    });
  });

  it('refuses env names without the CLEAR_A11Y_FLOW_ prefix', () => {
    for (const name of [
      'GITHUB_TOKEN',
      'AWS_SECRET_ACCESS_KEY',
      'CLEAR_A11Y_TOKEN',
      'clear_a11y_flow_shop',
      'CLEAR_A11Y_FLOW',
      'CLEAR_A11Y_FLOW_',
      'XCLEAR_A11Y_FLOW_A',
    ]) {
      const r = parseFlowValue(`\${env:${name}}`);
      expect(r.ok, name).toBe(false);
    }
    expect(parseFlowValue('${env:GITHUB_TOKEN}')).toEqual({
      ok: false,
      error:
        'placeholder ${env:...}: the name must start with CLEAR_A11Y_FLOW_; a flow can read only those environment variables',
    });
    expect(parseFlowValue('${env:CLEAR_A11Y_FLOW_shop}').ok).toBe(false);
  });

  it('refuses placeholders that are not the whole value, or not one placeholder', () => {
    for (const value of [
      'pass${env:CLEAR_A11Y_FLOW_X}',
      '${env:CLEAR_A11Y_FLOW_X}suffix',
      '${env:CLEAR_A11Y_FLOW_X}${secret:y}',
      '${secret:a}}',
      '${{secret:a}',
      '${secret}',
      '${}',
      '${',
      '${file:/etc/passwd}',
      '${process.env.HOME}',
      '${secret:has space}',
      '${secret:}',
      `\${secret:${'a'.repeat(65)}}`,
      `\${env:CLEAR_A11Y_FLOW_${'A'.repeat(200)}}`,
    ]) {
      expect(parseFlowValue(value).ok, value).toBe(false);
    }
  });

  it('parses long adversarial values in linear time', () => {
    expect(parseFlowValue('$'.repeat(200_000)).ok).toBe(true);
    expect(parseFlowValue(`\${env:${'CLEAR_A11Y_FLOW_'.repeat(20_000)}!}`).ok).toBe(false);
    expect(parseFlowValue(`\${secret:${'a'.repeat(200_000)}}`).ok).toBe(false);
    expect(parseFlowValue(`${'$$'.repeat(100_000)}{`).ok).toBe(true);
  });
});

describe('name checks', () => {
  it('accepts well-formed names', () => {
    expect(flowEnvNameProblem('CLEAR_A11Y_FLOW_SHOP_PASSWORD_2')).toBeUndefined();
    expect(flowSecretNameProblem('shop_password-2')).toBeUndefined();
    expect(flowSecretNameProblem('a'.repeat(64))).toBeUndefined();
  });
});

describe('flowPlaceholders', () => {
  it('lists each placeholder once with the steps that use it', () => {
    const flow = flowOf(
      type('${env:CLEAR_A11Y_FLOW_USER}'),
      type('${secret:pw}'),
      type('literal'),
      type('${env:CLEAR_A11Y_FLOW_USER}'),
    );
    expect(flowPlaceholders(flow)).toEqual([
      { kind: 'env', name: 'CLEAR_A11Y_FLOW_USER', steps: [0, 3] },
      { kind: 'secret', name: 'pw', steps: [1] },
    ]);
    expect(placeholderText({ kind: 'secret', name: 'pw' })).toBe('${secret:pw}');
  });
});

describe('resolveFlowValues', () => {
  const flow = flowOf(
    type('${env:CLEAR_A11Y_FLOW_USER}'),
    type('${secret:pw}'),
    type('$${literal}'),
  );

  it('resolves every value before the first step', () => {
    const r = resolveFlowValues(flow, {
      env: { CLEAR_A11Y_FLOW_USER: 'tester@example.test' },
      secrets: { pw: 'correct horse' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([...r.values]).toEqual([
      [0, 'tester@example.test'],
      [1, 'correct horse'],
      [2, '${literal}'],
    ]);
    expect(r.resolved).toEqual([
      { placeholder: '${env:CLEAR_A11Y_FLOW_USER}', value: 'tester@example.test' },
      { placeholder: '${secret:pw}', value: 'correct horse' },
    ]);
  });

  it('reports every missing placeholder by name, never with a value, and resolves nothing', () => {
    const r = resolveFlowValues(flow, {
      env: { CLEAR_A11Y_FLOW_USER: '' },
      secrets: { other: 'hunter22' },
    });
    expect(r).toEqual({
      ok: false,
      problems: [
        {
          kind: 'env',
          name: 'CLEAR_A11Y_FLOW_USER',
          reason: 'missing',
          message:
            '${env:CLEAR_A11Y_FLOW_USER}: the environment variable CLEAR_A11Y_FLOW_USER is not set',
        },
        {
          kind: 'secret',
          name: 'pw',
          reason: 'missing',
          message: '${secret:pw}: "pw" is not in the secrets file',
        },
      ],
    });
    expect(JSON.stringify(r)).not.toContain('hunter22');
  });

  it('treats a missing secrets file as missing secrets', () => {
    const r = resolveFlowValues(flowOf(type('${secret:pw}')), { env: {} });
    expect(r.ok).toBe(false);
  });

  it('does not read inherited properties of the env or secrets objects', () => {
    const env = Object.create({ CLEAR_A11Y_FLOW_USER: 'inherited' }) as Record<string, string>;
    const secrets = Object.create({ pw: 'inherited' }) as Record<string, string>;
    const r = resolveFlowValues(flow, { env, secrets });
    expect(r.ok).toBe(false);
    const proto = resolveFlowValues(flowOf(type('${secret:constructor}')), {
      env: {},
      secrets: {},
    });
    expect(proto.ok).toBe(false);
  });

  it('refuses env names outside the prefix even if a flow skipped validation', () => {
    const r = resolveFlowValues(flowOf(type('${env:GITHUB_TOKEN}')), {
      env: { GITHUB_TOKEN: 'ghp_x' },
    });
    // The value doesn't parse, so it is never resolved or typed.
    expect(r.ok && [...r.values.values()]).not.toContain('ghp_x');
  });

  it("applies the server operator's env list and refuses secrets when they are off", () => {
    const r = resolveFlowValues(flow, {
      env: { CLEAR_A11Y_FLOW_USER: 'u' },
      secrets: { pw: 'p' },
      allowedEnv: [],
      allowSecrets: false,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problems.map((p) => [p.name, p.reason])).toEqual([
      ['CLEAR_A11Y_FLOW_USER', 'not-allowed'],
      ['pw', 'not-allowed'],
    ]);
    expect(
      resolveFlowValues(flowOf(type('${env:CLEAR_A11Y_FLOW_USER}')), {
        env: { CLEAR_A11Y_FLOW_USER: 'u' },
        allowedEnv: ['CLEAR_A11Y_FLOW_USER'],
      }).ok,
    ).toBe(true);
  });
});

describe('isSecretField and literalIntoSecretFieldProblem', () => {
  it('recognises password, one-time-code and payment fields', () => {
    expect(isSecretField({ type: 'password' })).toBe(true);
    expect(isSecretField({ type: ' PASSWORD ' })).toBe(true);
    expect(isSecretField({ type: 'text', autocomplete: 'current-password' })).toBe(true);
    expect(isSecretField({ autocomplete: 'section-a new-password' })).toBe(true);
    expect(isSecretField({ autocomplete: 'one-time-code' })).toBe(true);
    expect(isSecretField({ autocomplete: 'billing cc-number' })).toBe(true);
    expect(isSecretField({ autocomplete: 'CC-CSC' })).toBe(true);
    expect(isSecretField({ type: 'email', autocomplete: 'username' })).toBe(false);
    expect(isSecretField({ type: null, autocomplete: null })).toBe(false);
    expect(isSecretField({})).toBe(false);
  });

  it('refuses literal text in secret fields, and allows placeholders there', () => {
    expect(literalIntoSecretFieldProblem('hunter2', { type: 'password' })).toMatch(
      /use a placeholder/,
    );
    expect(literalIntoSecretFieldProblem('${secret:pw}', { type: 'password' })).toBeUndefined();
    expect(
      literalIntoSecretFieldProblem('${env:CLEAR_A11Y_FLOW_OTP}', {
        autocomplete: 'one-time-code',
      }),
    ).toBeUndefined();
    expect(literalIntoSecretFieldProblem('SW1A 1AA', { autocomplete: 'postal-code' })).toBe(
      undefined,
    );
  });

  it('handles a long adversarial autocomplete attribute', () => {
    expect(isSecretField({ autocomplete: `${' \t'.repeat(100_000)}x` })).toBe(false);
  });
});

describe('createRedactionSet', () => {
  const set = createRedactionSet([
    { placeholder: '${secret:pw}', value: 'correct horse' },
    { placeholder: '${env:CLEAR_A11Y_FLOW_USER}', value: 'tester@example.test' },
    { placeholder: '${env:CLEAR_A11Y_FLOW_PIN}', value: '123' },
  ]);

  it('replaces every value, and its URL-encoded form, with [redacted]', () => {
    expect(set.redact('Signed in as tester@example.test with correct horse.')).toBe(
      `Signed in as ${REDACTED} with ${REDACTED}.`,
    );
    expect(set.redact('https://x.test/?u=tester%40example.test&p=correct%20horse')).toBe(
      `https://x.test/?u=${REDACTED}&p=${REDACTED}`,
    );
    expect(set.redact('correct horsecorrect horse')).toBe(`${REDACTED}${REDACTED}`);
    expect(set.redact('nothing here')).toBe('nothing here');
  });

  it('masks short values in fields but leaves them in free text, and names them', () => {
    expect(set.fieldValues).toContain('123');
    expect(set.redact('Order 123 placed')).toBe('Order 123 placed');
    expect(set.shortPlaceholders).toEqual(['${env:CLEAR_A11Y_FLOW_PIN}']);
  });

  it('replaces the longer value first when one value contains another', () => {
    const nested = createRedactionSet([
      { placeholder: 'a', value: 'pass' },
      { placeholder: 'b', value: 'password1' },
    ]);
    expect(nested.redact('password1 then pass')).toBe(`${REDACTED} then ${REDACTED}`);
  });

  it('never rewrites [redacted] itself', () => {
    const odd = createRedactionSet([
      { placeholder: 'a', value: 'secret-value' },
      { placeholder: 'b', value: 'dact' },
    ]);
    expect(odd.redact('secret-value')).toBe(REDACTED);
  });

  it('treats values as text, not patterns', () => {
    const special = createRedactionSet([{ placeholder: 'a', value: 'a.*b+(c)$' }]);
    expect(special.redact('xa.*b+(c)$y aXXb')).toBe(`x${REDACTED}y aXXb`);
  });

  it('redacts every string inside objects and arrays, without changing the original', () => {
    const finding = {
      message: 'Field shows correct horse',
      target: { selector: '#pw', name: 'tester@example.test' },
      evidence: { list: ['correct horse', 1, null, true] },
    };
    const out = set.redactDeep(finding);
    expect(out).toEqual({
      message: `Field shows ${REDACTED}`,
      target: { selector: '#pw', name: REDACTED },
      evidence: { list: [REDACTED, 1, null, true] },
    });
    expect(finding.message).toBe('Field shows correct horse');
    const loop: Record<string, unknown> = { a: 'correct horse' };
    loop['self'] = loop;
    const redacted = set.redactDeep(loop);
    expect(redacted['a']).toBe(REDACTED);
    expect(redacted['self']).toBe(redacted);
  });

  it('redacts a long text in reasonable time', () => {
    const text = `${'correct hors'.repeat(50_000)}correct horse`;
    expect(set.redact(text).endsWith(REDACTED)).toBe(true);
  });

  it('does nothing with no values', () => {
    expect(createRedactionSet([]).redact('anything')).toBe('anything');
  });

  describe('keys and other objects (#565)', () => {
    it('redacts a value inside an object key', () => {
      const out = set.redactDeep({ data: { 'Hello tester@example.test': 1, plain: 2 } });
      expect(out).toEqual({ data: { [`Hello ${REDACTED}`]: 1, plain: 2 } });
      expect(JSON.stringify(out)).not.toContain('tester@example.test');
    });

    it('keeps every key when keys become the same after redaction, in order', () => {
      const out = set.redactDeep({
        'correct horse': 'a',
        'tester@example.test': 'b',
        [REDACTED]: 'c',
        'CORRECT HORSE': 'd',
      });
      // The key redaction didn't change keeps its name; the others take the next free suffix.
      expect(Object.entries(out)).toEqual([
        [`${REDACTED}#2`, 'a'],
        [`${REDACTED}#3`, 'b'],
        [REDACTED, 'c'],
        [`${REDACTED}#4`, 'd'],
      ]);
    });

    it('treats a __proto__ key as data, never as the prototype', () => {
      const parsed = JSON.parse('{"__proto__": {"x": "correct horse"}, "y": 1}') as object;
      const out = set.redactDeep(parsed) as Record<string, unknown>;
      expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
      expect(Object.keys(out)).toEqual(['__proto__', 'y']);
      expect(JSON.stringify(out)).toBe(`{"__proto__":{"x":"${REDACTED}"},"y":1}`);
    });

    it('walks Map keys and values, keeping keys that collide apart', () => {
      const key = { id: 'correct horse' };
      const map = new Map<unknown, unknown>([
        ['correct horse', 'tester@example.test'],
        ['tester@example.test', 1],
        ['plain', ['correct horse']],
        [key, 'x'],
      ]);
      const out = set.redactDeep(map);
      expect(out).toBeInstanceOf(Map);
      expect([...out.entries()]).toEqual([
        [REDACTED, REDACTED],
        [`${REDACTED}#2`, 1],
        ['plain', [REDACTED]],
        [{ id: REDACTED }, 'x'],
      ]);
      expect(map.get('correct horse')).toBe('tester@example.test');
    });

    it('walks Set values, keeping its size', () => {
      const out = set.redactDeep(
        new Set<unknown>(['correct horse', 'tester@example.test', 'ok', { a: 'correct horse' }]),
      );
      expect(out).toBeInstanceOf(Set);
      expect([...out]).toEqual([REDACTED, `${REDACTED}#2`, 'ok', { a: REDACTED }]);
    });

    it('keeps a cycle through keys, Maps and Sets a cycle, and ends', () => {
      const loop: Record<string, unknown> = {};
      const inner = new Map<unknown, unknown>([['back', loop]]);
      loop['correct horse'] = inner;
      loop['set'] = new Set([loop]);
      const out = set.redactDeep(loop);
      const copy = out[REDACTED] as Map<unknown, unknown>;
      expect(copy.get('back')).toBe(out);
      expect([...(out['set'] as Set<unknown>)][0]).toBe(out);
    });

    it('turns a class instance into plain data, with its keys and values redacted', () => {
      class Probe {
        label = 'Signed in as tester@example.test';
        readonly byName: Record<string, number> = { 'correct horse': 1 };
        describe(): string {
          return this.label;
        }
      }
      const out = set.redactDeep({ probe: new Probe() }) as { probe: unknown };
      expect(Object.getPrototypeOf(out.probe)).toBe(Object.prototype);
      expect(out.probe).toEqual({
        label: `Signed in as ${REDACTED}`,
        byName: { [REDACTED]: 1 },
      });
    });

    it('uses toJSON for a class instance that has one', () => {
      const out = set.redactDeep({ url: new URL('https://x.test/?u=tester%40example.test') });
      expect(out).toEqual({ url: `https://x.test/?u=${REDACTED}` });
    });

    it('copies an Error with its message, stack and cause redacted', () => {
      const error = new TypeError('bad value correct horse', {
        cause: new Error('tester@example.test'),
      });
      const out = set.redactDeep({ error }).error;
      expect(out).toBeInstanceOf(TypeError);
      expect(out).not.toBe(error);
      expect(out.message).toBe(`bad value ${REDACTED}`);
      expect(out.stack ?? '').not.toContain('correct horse');
      expect(out.stack).toContain(`bad value ${REDACTED}`);
      expect((out.cause as Error).message).toBe(REDACTED);
      expect(error.message).toBe('bad value correct horse');
    });

    it('copies dates, leaves binary data alone and redacts a RegExp only when it holds a value', () => {
      const when = new Date('2027-01-02T00:00:00Z');
      const bytes = new TextEncoder().encode('correct horse');
      const pattern = /item-\d+/g;
      const out = set.redactDeep({ when, bytes, pattern, leak: /correct horse/i });
      expect(out.when).toBeInstanceOf(Date);
      expect(out.when).not.toBe(when);
      expect(out.when.getTime()).toBe(when.getTime());
      expect(out.bytes).toBe(bytes);
      expect(out.pattern).toBe(pattern);
      expect(out.leak).toBe(`/${REDACTED}/i`);
    });

    it('turns a boxed string into its redacted primitive', () => {
      expect(set.redactDeep({ s: new String('correct horse') })).toEqual({ s: REDACTED });
    });

    it('leaves plain data with nothing to redact the same shape and values', () => {
      const data = {
        selector: '#main > p',
        counts: { a: 1, b: [1, 2, { c: null }] },
        flags: [true, false],
        empty: {},
        nothing: undefined,
      };
      const out = set.redactDeep(data);
      expect(out).not.toBe(data);
      expect(out).toStrictEqual(data);
      expect(Object.keys(out)).toEqual(Object.keys(data));
      expect(JSON.stringify(out)).toBe(JSON.stringify(data));
    });
  });

  describe('other forms of a value', () => {
    it('matches a mixed-case value in text whose lower case changes length', () => {
      const mixed = createRedactionSet([{ placeholder: 'p', value: 'Hunter22' }]);
      expect(mixed.redact('İstanbul: Hunter22')).toBe(`İstanbul: ${REDACTED}`);
      expect(mixed.redact('İstanbul HUNTER22 İ')).toBe(`İstanbul ${REDACTED} İ`);
      const dotted = createRedactionSet([{ placeholder: 'p', value: 'İzmir-Pass' }]);
      expect(dotted.redact('city İzmir-pass and İZMİR-PASS')).toBe(
        `city ${REDACTED} and ${REDACTED}`,
      );
    });

    it('keeps the length of the text when folding case', () => {
      for (const s of ['İstanbul', 'ẞtraße', 'Hunter22', '\u{1F600}Ab']) {
        expect(foldCase(s)).toHaveLength(s.length);
      }
      expect(foldCase('HuNtEr')).toBe('hunter');
    });

    it('matches markup that escapes some characters and leaves others raw', () => {
      const amp = createRedactionSet([{ placeholder: 'p', value: "it's&me" }]);
      expect(amp.redact(`<input value="it's&amp;me">`)).toBe(`<input value="${REDACTED}">`);
      expect(amp.redact('<p>it&#39;s&me</p>')).toBe(`<p>${REDACTED}</p>`);
      expect(amp.redact('<p>IT&#x27;S&#38;ME</p>')).toBe(`<p>${REDACTED}</p>`);
      // A value that is itself entity-like text is still found as typed.
      const literal = createRedactionSet([{ placeholder: 'p', value: 'a&amp;b-pass' }]);
      expect(literal.redact('x a&amp;b-pass y')).toBe(`x ${REDACTED} y`);
    });

    it('decodes entities and maps each character back to its span', () => {
      const { decoded, starts, ends } = decodeEntities('a&amp;b&#x1F600;&nbsp;');
      expect(decoded).toBe('a&b\u{1F600}&nbsp;');
      expect(starts.slice(0, 5)).toEqual([0, 1, 6, 7, 7]);
      expect(ends.slice(0, 5)).toEqual([1, 6, 7, 16, 16]);
      expect(decodeEntities('&#0;&#xD800;&#99999999;').decoded).toBe('&#0;&#xD800;&#99999999;');
    });

    const tricky = createRedactionSet([{ placeholder: 'p', value: `Tom & "Jerry's"  <pw>` }]);

    it('matches the HTML-escaped form', () => {
      expect(tricky.redact('value="Tom &amp; &quot;Jerry&#39;s&quot;  &lt;pw&gt;"')).toBe(
        `value="${REDACTED}"`,
      );
      expect(tricky.redact('Tom &amp; &quot;Jerry&#x27;s&quot;  &lt;pw&gt;')).toBe(REDACTED);
    });

    it('matches the form-encoded form with + for spaces', () => {
      const spaced = createRedactionSet([{ placeholder: 'p', value: 'correct horse battery' }]);
      expect(spaced.redact('/login?pw=correct+horse+battery&x=1')).toBe(
        `/login?pw=${REDACTED}&x=1`,
      );
    });

    it('matches ignoring case, as text-transform shows it', () => {
      expect(set.redact('SIGNED IN AS TESTER@EXAMPLE.TEST')).toBe(`SIGNED IN AS ${REDACTED}`);
      expect(set.redact('Correct Horse')).toBe(REDACTED);
    });

    it('matches with runs of spaces collapsed', () => {
      expect(tricky.redact(`Tom & "Jerry's" <pw>`)).toBe(REDACTED);
    });

    it('lists the forms, lower-cased', () => {
      expect(redactionForms('A b&c')).toEqual(
        expect.arrayContaining(['a b&c', 'a%20b%26c', 'a+b%26c', 'a b&amp;c']),
      );
    });

    it("lists the strict and HTML form encodings, which also encode ! ' ( ) * ~", () => {
      expect(redactionForms("Hunter2! (it's) ~*")).toEqual(
        expect.arrayContaining([
          'hunter2%21%20%28it%27s%29%20%7e%2a',
          'hunter2%21+%28it%27s%29+%7e%2a',
          'hunter2%21+%28it%27s%29+%7e*',
        ]),
      );
    });

    it('replaces the cut-off start of a value at the end of a truncated snippet', () => {
      expect(set.redact('<input value="correct ho…')).toBe(`<input value="${REDACTED}…`);
      expect(set.redact('<input value="CORRECT HO...')).toBe(`<input value="${REDACTED}...`);
      // Fewer than 4 characters of the value, or no ellipsis: left as it is.
      expect(set.redact('<input value="cor…')).toBe('<input value="cor…');
      expect(set.redact('<p>it is correct ho')).toBe('<p>it is correct ho');
    });

    it('handles long adversarial snippets quickly', () => {
      const long = `${'correct hors'.repeat(20_000)}correct h…`;
      expect(set.redact(long).endsWith(`${REDACTED}…`)).toBe(true);
    });
  });
});

describe('cssEscapeIdentifier', () => {
  it('escapes a value as CSS.escape does at the start of an identifier', () => {
    expect(cssEscapeIdentifier('jane.doe@example.com')).toBe('jane\\.doe\\@example\\.com');
    expect(cssEscapeIdentifier('1234abcd!')).toBe('\\31 234abcd\\!');
    expect(cssEscapeIdentifier('my secret')).toBe('my\\ secret');
    expect(cssEscapeIdentifier('hunter2pass!')).toBe('hunter2pass\\!');
    expect(cssEscapeIdentifier('-')).toBe('\\-');
    expect(cssEscapeIdentifier('-1a')).toBe('-\\31 a');
    expect(cssEscapeIdentifier('--1')).toBe('--1');
    expect(cssEscapeIdentifier('_1')).toBe('_1');
    expect(cssEscapeIdentifier('a\0b')).toBe('a\uFFFDb');
    expect(cssEscapeIdentifier('a\u0001b\u007f')).toBe('a\\1 b\\7f ');
    expect(cssEscapeIdentifier('\u001f')).toBe('\\1f ');
    expect(cssEscapeIdentifier('9ñandú wörld')).toBe('\\39 ñandú\\ wörld');
    expect(cssEscapeIdentifier('\u{1F600}x')).toBe('\u{1F600}x');
    expect(cssEscapeIdentifier('a"b\'c\\d/e')).toBe('a\\"b\\\'c\\\\d\\/e');
    expect(cssEscapeIdentifier('')).toBe('');
  });

  it('leaves digits and dashes alone inside an identifier', () => {
    expect(cssEscapeIdentifier('1234abcd!', false)).toBe('1234abcd\\!');
    expect(cssEscapeIdentifier('-1a', false)).toBe('-1a');
    expect(cssEscapeIdentifier('-', false)).toBe('-');
    // Control characters and NUL are escaped wherever they are.
    expect(cssEscapeIdentifier('1\u0001\0', false)).toBe('1\\1 \uFFFD');
  });

  it('escapes a long adversarial value in linear time, with no regex', () => {
    const value = '1.'.repeat(50_000);
    // `\31 ` for the first digit, `\.` for each dot, the other digits as they are.
    expect(cssEscapeIdentifier(value)).toHaveLength(4 + 2 * 50_000 + 49_999);
    expect(cssEscapeIdentifier(value, false)).toHaveLength(3 * 50_000);
  });
});

describe('CSS-escaped forms in redaction', () => {
  it('lists the forms at the start of an identifier and inside one, only when they differ', () => {
    expect(redactionForms('1234abcd!')).toEqual(
      expect.arrayContaining([
        '\\31 234abcd\\!',
        '1234abcd\\!',
        // The same, quoted in a JSON or JavaScript string.
        '\\\\31 234abcd\\\\!',
        '1234abcd\\\\!',
      ]),
    );
    expect(redactionForms('Hunter22').some((f) => f.includes('\\'))).toBe(false);
  });

  it("redacts the issue's selectors", () => {
    const set = createRedactionSet([
      { placeholder: '${env:CLEAR_A11Y_FLOW_USER}', value: 'jane.doe@example.com' },
      { placeholder: '${secret:code}', value: '1234abcd!' },
      { placeholder: '${secret:phrase}', value: 'my secret' },
      { placeholder: '${secret:pw}', value: 'hunter2pass!' },
    ]);
    expect(set.redact('#account-jane\\.doe\\@example\\.com')).toBe(`#account-${REDACTED}`);
    expect(set.redact('Element #\\31 234abcd\\! has no name')).toBe(
      `Element #${REDACTED} has no name`,
    );
    expect(set.redact('#\\31 234ABCD\\!')).toBe(`#${REDACTED}`);
    // After a prefix the value's first digit isn't escaped.
    expect(set.redact('#account-1234abcd\\!')).toBe(`#account-${REDACTED}`);
    // After a lone dash the leading form applies.
    expect(set.redact('#-\\31 234abcd\\!')).toBe(`#-${REDACTED}`);
    expect(set.redact('#my\\ secret > span')).toBe(`#${REDACTED} > span`);
    expect(set.redact('.hunter2pass\\!')).toBe(`.${REDACTED}`);
    expect(set.redact('document.querySelector("#my\\\\ secret")')).toBe(
      `document.querySelector("#${REDACTED}")`,
    );
  });

  it('redacts a final hex escape with or without its trailing space', () => {
    const set = createRedactionSet([{ placeholder: 'p', value: 'ab12\u0001' }]);
    expect(set.redact('#ab12\\1  > b')).toBe(`#${REDACTED} > b`);
    expect(set.redact('Selector: #ab12\\1')).toBe(`Selector: #${REDACTED}`);
  });

  it('redacts the escaped form of a ${secret:...} value in a finding', () => {
    const r = resolveFlowValues(flowOf(type('${secret:pw}', 'Password')), {
      env: {},
      secrets: { pw: '42 Pässwört!' },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const set = createRedactionSet(r.resolved);
    const finding = {
      message: 'The element #\\34 2\\ Pässwört\\! has no accessible name.',
      target: { selector: 'div.user-42\\ Pässwört\\! > button' },
      evidence: { axTree: 'button "#\\34 2\\ PÄSSWÖRT\\!"', focusPath: ['#\\34 2\\ Pässwört\\!'] },
    };
    expect(set.redactDeep(finding)).toEqual({
      message: `The element #${REDACTED} has no accessible name.`,
      target: { selector: `div.user-${REDACTED} > button` },
      evidence: { axTree: `button "#${REDACTED}"`, focusPath: [`#${REDACTED}`] },
    });
  });

  it('redacts escaped forms in a long adversarial text quickly', () => {
    const set = createRedactionSet([{ placeholder: 'p', value: '1234abcd!' }]);
    const text = `${'#\\31 234abcd\\'.repeat(20_000)}#\\31 234abcd\\!`;
    expect(set.redact(text).endsWith(`#${REDACTED}`)).toBe(true);
    const long = createRedactionSet([{ placeholder: 'p', value: `1${'!'.repeat(999)}` }]);
    const escaped = `\\31 ${'\\!'.repeat(999)}`;
    expect(long.redact(`#${escaped}.x`)).toBe(`#${REDACTED}.x`);
  });
});

describe('parseSecretsFile', () => {
  it('reads names and string values, keeping only the names asked for', () => {
    expect(parseSecretsFile('{"shop-password":"pw","other":"x"}')).toEqual({
      ok: true,
      secrets: { 'shop-password': 'pw', other: 'x' },
    });
    expect(parseSecretsFile('{"shop-password":"pw","other":"x"}', ['shop-password'])).toEqual({
      ok: true,
      secrets: { 'shop-password': 'pw' },
    });
  });

  it('refuses bad files without quoting values', () => {
    const bad = parseSecretsFile('{"pw": "hunter22",');
    expect(bad).toEqual({ ok: false, error: 'the secrets file is not valid JSON' });
    expect(parseSecretsFile('["hunter22"]').ok).toBe(false);
    expect(parseSecretsFile('{"pw": 1234}')).toEqual({
      ok: false,
      error: 'secret "pw" must be a string',
    });
    expect(parseSecretsFile('{"bad name": "hunter22"}').ok).toBe(false);
    expect(JSON.stringify(parseSecretsFile('{"bad name": "hunter22"}'))).not.toContain('hunter22');
    expect(parseSecretsFile(`{"pw":"${'x'.repeat(1001)}"}`).ok).toBe(false);
    expect(parseSecretsFile(' '.repeat(256 * 1024 + 1)).ok).toBe(false);
  });
});

describe('secretsFileModeProblem', () => {
  it('accepts owner-only files and refuses ones other users can read', () => {
    expect(secretsFileModeProblem(0o100600)).toBeUndefined();
    expect(secretsFileModeProblem(0o400)).toBeUndefined();
    expect(secretsFileModeProblem(0o100644)).toBe(
      '.clear-a11y/secrets.json can be read or changed by other users (mode 644); run `chmod 600 .clear-a11y/secrets.json`',
    );
    expect(secretsFileModeProblem(0o640, 'my.json')).toMatch(/chmod 600 my\.json/);
  });
});
