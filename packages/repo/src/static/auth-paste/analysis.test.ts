import tseslint from 'typescript-eslint';
import type { AstNode } from '../element.js';
import { indexFunctions } from '../context-change/handlers.js';
import { jsxRoots, type TemplateElement } from '../input-purpose/fields.js';
import {
  analyzePasteHandler,
  blockedPaste,
  pasteBindings,
  secretField,
  secretFromWords,
  wordsOf,
} from './analysis.js';

type Parse = (code: string, options: object) => { ast: AstNode };
const parse = (code: string): AstNode =>
  (tseslint.parser as unknown as { parseForESLint: Parse }).parseForESLint(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
    loc: true,
  }).ast;

/** The first JSX element of `const el = <jsx>;`, after `rest`, with the program. */
function elementOf(jsx: string, rest = ''): { el: TemplateElement; program: AstNode } {
  const program = parse(`${rest}\nconst el = ${jsx};\n`);
  const roots = jsxRoots(program);
  const el = roots[roots.length - 1];
  if (!el) throw new Error('no element');
  return { el, program };
}

const fieldOf = (jsx: string) => {
  const { el } = elementOf(jsx);
  return secretField(el.info, el.node);
};

/** The block reported for the first paste binding of a JSX element. */
function blockOf(jsx: string, rest = '') {
  const { el, program } = elementOf(jsx, rest);
  const [binding] = pasteBindings(el.node, el.info.syntax);
  return binding ? blockedPaste(binding, indexFunctions(program)) : undefined;
}

describe('wordsOf', () => {
  it('splits camelCase, PascalCase, kebab, snake and spaces, and keeps digits in their word', () => {
    expect(wordsOf('otpCode')).toEqual(['otp', 'code']);
    expect(wordsOf('OTPCode')).toEqual(['otp', 'code']);
    expect(wordsOf('sms-code')).toEqual(['sms', 'code']);
    expect(wordsOf('auth_code')).toEqual(['auth', 'code']);
    expect(wordsOf('Enter your 2FA code')).toEqual(['enter', 'your', '2fa', 'code']);
    expect(wordsOf('confirmPassword2')).toEqual(['confirm', 'password2']);
    expect(wordsOf('')).toEqual([]);
  });

  it('stays fast and bounded on a long adversarial string', () => {
    const long = `${'aA-_ '.repeat(20_000)}${'A'.repeat(50_000)}!`;
    const words = wordsOf(long);
    // Only the first 200 characters are read.
    expect(words.join('').length).toBeLessThanOrEqual(200);
  });
});

describe('secretFromWords', () => {
  it.each([
    [['password'], 'password'],
    [['new', 'password'], 'password'],
    [['userpassword'], 'password'],
    [['pwd'], 'password'],
    [['passcode'], 'password'],
    [['otp'], 'one-time-code'],
    [['totp'], 'one-time-code'],
    [['mfa', 'token'], 'one-time-code'],
    [['2fa'], 'one-time-code'],
    [['verification', 'code'], 'one-time-code'],
    [['sms', 'code'], 'one-time-code'],
    [['one', 'time', 'code'], 'one-time-code'],
    [['sign', 'in', 'code'], 'one-time-code'],
  ])('reads %j as %s', (words, kind) => {
    expect(secretFromWords(words)).toBe(kind);
  });

  it.each([
    [['promo', 'code']],
    [['postal', 'code']],
    [['discount', 'code']],
    [['code']],
    [['card', 'security', 'code']],
    [['security', 'code']],
    [['cvc']],
    [['email']],
    [['pwdx']],
  ])('leaves %j alone', (words) => {
    expect(secretFromWords(words)).toBeUndefined();
  });
});

describe('secretField', () => {
  it.each([
    ['<input type="password" />', 'password'],
    ['<input autoComplete="current-password" />', 'password'],
    ['<input autoComplete="section-login new-password" />', 'password'],
    ['<input inputMode="numeric" autoComplete="one-time-code" />', 'one-time-code'],
    ['<input type="text" name="otpCode" />', 'one-time-code'],
    ['<input id="verification-code" />', 'one-time-code'],
    ['<input placeholder="Enter your SMS code" />', 'one-time-code'],
    ['<input type={show ? "text" : "password"} />', 'password'],
    ['<TextField type="password" label="Password" />', 'password'],
    ['<Form.Input name="password" />', 'password'],
  ])('reads %s as a %s field', (jsx, kind) => {
    expect(fieldOf(jsx)).toBe(kind);
  });

  it.each([
    '<input type="email" name="email" />',
    '<input type="checkbox" name="remember-password" />',
    '<input type="hidden" name="password" />',
    '<input name="promoCode" />',
    '<input autoComplete="cc-csc" name="securityCode" />',
    '<textarea name="password" />',
    // A repo's own component may do anything inside.
    '<PasswordInput name="password" />',
    '<input type={kind} />',
  ])('does not read %s as a secret field', (jsx) => {
    expect(fieldOf(jsx)).toBeUndefined();
  });
});

describe('paste handlers', () => {
  it('reports a handler that cancels the paste, with the code and its line', () => {
    expect(blockOf('<input onPaste={(e) => e.preventDefault()} />')).toEqual({
      code: 'e.preventDefault()',
      line: 2,
    });
    expect(
      blockOf('<input onPasteCapture={(event) => { if (!allowed) event.preventDefault(); }} />'),
    ).toMatchObject({ code: 'event.preventDefault()' });
  });

  it('follows named functions in the file, up to three deep', () => {
    const rest = [
      'function cancel(ev) {',
      '  ev.preventDefault();',
      '}',
      'const blockPaste = (e) => cancel(e);',
    ].join('\n');
    expect(blockOf('<input onPaste={blockPaste} />', rest)).toEqual({
      code: 'ev.preventDefault()',
      line: 2,
    });
    expect(blockOf('<input onPaste={(e) => blockPaste(e)} />', rest)).toMatchObject({
      code: 'ev.preventDefault()',
    });
    const deep = [
      'function d(e) { e.preventDefault(); }',
      'function c(e) { d(e); }',
      'function b(e) { c(e); }',
      'function a(e) { b(e); }',
    ].join('\n');
    expect(blockOf('<input onPaste={a} />', deep)).toBeUndefined();
  });

  it('does not report a handler that reads the pasted text (split code boxes)', () => {
    expect(
      blockOf(
        '<input onPaste={(e) => { e.preventDefault(); fill(e.clipboardData.getData("text")); }} />',
        'function fill(text) { setDigits(text.split("")); }',
      ),
    ).toBeUndefined();
    expect(
      blockOf(
        '<input onPaste={distribute} />',
        'function distribute(e) { e.preventDefault(); const { clipboardData } = e; use(clipboardData); }',
      ),
    ).toBeUndefined();
    expect(
      blockOf(
        '<input onPaste={async (e) => { e.preventDefault(); setCode(await navigator.clipboard.readText()); }} />',
      ),
    ).toBeUndefined();
  });

  it('skips handlers it cannot read: props, imports, or the event handed to outside code', () => {
    expect(blockOf('<input onPaste={props.onPaste} />')).toBeUndefined();
    expect(blockOf('<input onPaste={importedHandler} />')).toBeUndefined();
    expect(blockOf('<input onPaste={(e) => { e.preventDefault(); track(e); }} />')).toBeUndefined();
  });

  it('does not report a handler that lets the paste through', () => {
    expect(blockOf('<input onPaste={(e) => setPasted(true)} />')).toBeUndefined();
    expect(blockOf('<input onPaste={() => false} />')).toBeUndefined();
  });

  it('reads return false as a statement of a Vue inline handler', () => {
    const handler: AstNode = {
      type: 'VOnExpression',
      body: [
        {
          type: 'ReturnStatement',
          argument: { type: 'Literal', value: false },
          loc: { start: { line: 4 } },
        },
      ],
    };
    expect(analyzePasteHandler(handler, new Map()).block).toEqual({
      code: 'return false',
      line: 4,
    });
  });

  it("treats Vue's .prevent as a block unless the handler reads the paste", () => {
    const index = new Map();
    expect(
      blockedPaste({ event: '@paste.prevent', code: null, prevent: true, line: 7 }, index),
    ).toEqual({ code: '@paste.prevent', line: 7 });
    const reads: AstNode = parse('fill($event.clipboardData.getData("text"));').body[0].expression;
    expect(
      blockedPaste({ event: '@paste.prevent', code: reads, prevent: true }, index),
    ).toBeUndefined();
    // A method name that isn't in the file: it may read the paste.
    const name: AstNode = { type: 'Identifier', name: 'onPaste' };
    expect(
      blockedPaste({ event: '@paste.prevent', code: name, prevent: true }, index),
    ).toBeUndefined();
  });
});
