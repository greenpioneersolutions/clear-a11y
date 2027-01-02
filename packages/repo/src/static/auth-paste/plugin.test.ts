import { Linter } from 'eslint';
import { jsxConfig, vueConfig } from '../eslint-config.js';
import { lintSource } from '../lint.js';
import { enabledRules, LINT_PLUGINS, RULE_MAP } from '../rule-map.js';
import { authPasteMessage, authPasteParts, authPastePlugin } from './plugin.js';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const configs = [...jsxConfig(), ...vueConfig()];
const lint = (code: string, file = 'src/SignIn.tsx') => {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return r.messages.filter((m) => m.lintRuleId.startsWith('auth-paste/'));
};
/** [line, field, handler] for each hit in a JSX snippet in a component, with code before it. */
const hits = (jsx: string, before = '') =>
  lint(`${before}\nexport function SignIn(props) {\n  return (\n    ${jsx}\n  );\n}\n`).map((m) => {
    const { field, handler } = authPasteParts(m.message);
    return [m.line, field, handler];
  });

describe('auth-paste plugin', () => {
  it('registers one likely rule for 3.3.8, never a violation', () => {
    expect(LINT_PLUGINS).toContain('auth-paste');
    expect(Object.keys(authPastePlugin.rules ?? {})).toEqual(['paste-blocked']);
    expect(enabledRules('auth-paste')).toEqual(['auth-paste/paste-blocked']);
    const entry = RULE_MAP['auth-paste/paste-blocked'];
    expect(entry?.wcag).toEqual(['3.3.8']);
    expect(entry?.tier).toBe('likely');
    expect(entry?.violationWhen).toBeUndefined();
  });

  it('reports a password field whose paste handler cancels the paste, at the field', () => {
    expect(
      hits(
        '<input type="password" autoComplete="current-password" onPaste={(e) => e.preventDefault()} />',
      ),
    ).toEqual([[4, 'password', 'e.preventDefault()']]);
  });

  it('follows a named handler in the file to a one-time-code field', () => {
    const before = 'function blockPaste(event) {\n  event.preventDefault();\n}';
    const found = lint(
      `${before}\nexport function Code() {\n  return <input autoComplete="one-time-code" onPaste={blockPaste} />;\n}\n`,
    );
    expect(found.map((m) => [m.line, authPasteParts(m.message)])).toEqual([
      [5, { field: 'one-time-code', handler: 'event.preventDefault()', handlerLine: 2 }],
    ]);
  });

  it.each([
    // Not a password or code field.
    '<input type="email" name="email" onPaste={(e) => e.preventDefault()} />',
    '<input name="promoCode" onPaste={(e) => e.preventDefault()} />',
    // Reads the paste: split code boxes that spread the pasted code.
    '<input name="otp" onPaste={(e) => { e.preventDefault(); props.fill(e.clipboardData.getData("text")); }} />',
    // A handler from outside: can't be read.
    '<input type="password" onPaste={props.onPaste} />',
    // Lets the paste through.
    '<input type="password" onPaste={() => props.setPasted(true)} />',
    '<input type="password" autoComplete="current-password" />',
  ])('does not report %s', (jsx) => {
    expect(hits(jsx)).toEqual([]);
  });

  it('reads Vue templates: .prevent, inline $event.preventDefault() and script setup functions', () => {
    const sfc = [
      '<template>',
      '  <form>',
      '    <input id="a" autocomplete="one-time-code" @paste.prevent>',
      '    <input id="b" type="password" @paste="$event.preventDefault()">',
      '    <input id="c" name="otp" v-on:paste="block">',
      '    <input id="d" autocomplete="one-time-code" @paste.prevent="fill">',
      '    <input id="e" name="email" @paste.prevent>',
      '  </form>',
      '</template>',
      '<script setup>',
      'function block(e) { e.preventDefault(); }',
      "function fill(e) { code.value = e.clipboardData.getData('text'); }",
      '</script>',
    ].join('\n');
    expect(
      lint(sfc, 'src/Code.vue').map((m) => [m.line, authPasteParts(m.message).handler]),
    ).toEqual([
      [3, '@paste.prevent'],
      [4, '$event.preventDefault()'],
      [5, 'e.preventDefault()'],
    ]);
  });

  it('puts the field and the handler into the finding evidence and the fix', () => {
    const entry = RULE_MAP['auth-paste/paste-blocked'];
    const lintMessage = authPasteMessage('password', 'onPaste', {
      code: 'e.preventDefault()',
      line: 12,
    });
    expect(entry?.dataFor?.({ lintMessage })).toEqual({
      field: 'password',
      handler: 'e.preventDefault()',
      handlerLine: 12,
    });
    expect(entry?.fixFor?.({ lintMessage })).toContain('Remove e.preventDefault()');
    const vue = authPasteMessage('one-time-code', '@paste.prevent', { code: '@paste.prevent' });
    expect(entry?.fixFor?.({ lintMessage: vue })).toContain('the .prevent modifier');
    expect(entry?.fixFor?.({ lintMessage: vue })).toContain('one-time-code');
  });
});

describe('authPasteParts', () => {
  it('reads the field, the handler and its line', () => {
    expect(authPasteParts('x. Field: one-time-code, handler: `@paste.prevent` at line 7.')).toEqual(
      { field: 'one-time-code', handler: '@paste.prevent', handlerLine: 7 },
    );
    expect(authPasteParts('Field: password, handler: `e.preventDefault()`.')).toEqual({
      field: 'password',
      handler: 'e.preventDefault()',
    });
    expect(authPasteParts('nothing here')).toEqual({});
  });

  it('stays linear on a long adversarial message', () => {
    // Backticks where the code should start, then codes one character too long to be read.
    const long = `Field: password, handler: \`${'`'.repeat(50_000)}${`Field: password, handler: \`${'a'.repeat(81)}`.repeat(2_000)}`;
    expect(authPasteParts(long)).toEqual({});
    const unclosed = `Field: password, handler: \`${'a'.repeat(100_000)}`;
    expect(authPasteParts(unclosed)).toEqual({});
  });
});
