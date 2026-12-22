import { FindingSchema } from '@clear-a11y/core';
import { Linter } from 'eslint';
import { jsxConfig, vueConfig } from '../eslint-config.js';
import { lintSource } from '../lint.js';
import { enabledRules, LINT_PLUGINS, RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import { expectedToken, inputPurposePlugin } from './plugin.js';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const configs = [...jsxConfig(), ...vueConfig()];
const lint = (code: string, file = 'src/Form.tsx') => {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return r.messages.filter((m) => m.lintRuleId.startsWith('input-purpose/'));
};
/** [rule, line, expected token] for one JSX snippet wrapped in a component. */
const hits = (jsx: string) =>
  lint(`export function Form({ t, rest, kind }) {\n  return (\n    ${jsx}\n  );\n}\n`).map((m) => [
    m.lintRuleId.slice('input-purpose/'.length),
    expectedToken(m.message),
  ]);

describe('input-purpose plugin', () => {
  it('registers three rules, all mapped to 1.3.5', () => {
    expect(LINT_PLUGINS).toContain('input-purpose');
    expect(Object.keys(inputPurposePlugin.rules ?? {}).sort()).toEqual([
      'autocomplete-missing',
      'autocomplete-off',
      'autocomplete-wrong-purpose',
    ]);
    for (const id of enabledRules('input-purpose')) expect(RULE_MAP[id]?.wcag).toEqual(['1.3.5']);
  });

  it.each([
    ['<input type="email" name="email" />', 'email'],
    ['<label>Full name <input name="n" /></label>', 'name'],
    ['<><label htmlFor="pc">Postcode</label><input id="pc" /></>', 'postal-code'],
    ['<input aria-label="Phone number" />', 'tel'],
    ['<input placeholder="Surname" />', 'family-name'],
    ['<input name="email" autoComplete="on" />', 'email'],
    ['<div>{open && <input aria-label="Card number" />}</div>', 'cc-number'],
    [
      '<select aria-label="Title"><option>Mr</option><option>Mrs</option><option>Dr</option></select>',
      'honorific-prefix',
    ],
    [
      '<fieldset><legend>Date of birth</legend><label htmlFor="d">Day</label><input id="d" /></fieldset>',
      'bday-day',
    ],
  ])('reports a missing token: %s', (jsx, token) => {
    expect(hits(jsx)).toEqual([['autocomplete-missing', token]]);
  });

  it('asks about autocomplete="off", on the field or its form', () => {
    expect(hits('<input aria-label="Email address" autoComplete="off" />')).toEqual([
      ['autocomplete-off', 'email'],
    ]);
    expect(hits('<form autoComplete="off"><input aria-label="Full name" /></form>')).toEqual([
      ['autocomplete-off', 'name'],
    ]);
  });

  it('reports a token that names another purpose than the label (F107)', () => {
    expect(
      hits('<><label htmlFor="ph">Phone number</label><input id="ph" autoComplete="email" /></>'),
    ).toEqual([['autocomplete-wrong-purpose', 'tel']]);
  });

  it.each([
    '<input type="email" name="email" autoComplete="email" />',
    '<input aria-label="Email" autoComplete="work email" />',
    '<input name="q" aria-label="Search" />',
    '<div role="search"><input name="email" aria-label="Search by email" /></div>',
    '<search><input name="email" /></search>',
    '<input {...rest} name="email" />',
    '<input type={kind} name="email" />',
    '<input name="email" autoComplete={ac} />',
    '<input name="email" disabled />',
    '<input name="email" readOnly />',
    '<input type="hidden" name="email" />',
    '<input name="email" role="combobox" aria-autocomplete="list" />',
    '<input aria-label="Recipient\'s email" type="email" />',
    '<><label htmlFor="q">{t("email")}</label><input id="q" type="email" /></>',
    '<input aria-label={t("email")} name="email" />',
    '<input aria-label="Project name" />',
    '<input aria-label="One-time code" autoComplete="off" />',
    '<input type="email" aria-label="Contact" autoComplete="username" />',
  ])('does not report %s', (jsx) => {
    expect(hits(jsx)).toEqual([]);
  });

  it.each([
    ['<TextField name="email" label="Email" />', 'email'],
    ['<TextField label="Full name" />', 'name'],
    ['<Input type="email" name="email" />', 'email'],
    ['<Form.Input label="Phone number" />', 'tel'],
    ['<TextInput label="Postcode" />', 'postal-code'],
    ['<TextInput labelText="Surname" name="s" />', 'family-name'],
    ['<Field name="email" type="email" />', 'email'],
    ['<><Label htmlFor="pc">Postcode</Label><Input id="pc" name="pc" /></>', 'postal-code'],
    ['<><FormLabel htmlFor="ph">Phone number</FormLabel><Input id="ph" name="ph" /></>', 'tel'],
    ['<TextField label="Full name" multiline />', 'name'],
    [
      '<fieldset><legend>Date of birth</legend><TextField label="Day" name="d" /></fieldset>',
      'bday-day',
    ],
  ])('reads a library field component like an input: %s', (jsx, token) => {
    expect(hits(jsx)).toEqual([['autocomplete-missing', token]]);
  });

  it('asks about and corrects the tokens of field components', () => {
    expect(hits('<TextField label="Email address" autoComplete="off" />')).toEqual([
      ['autocomplete-off', 'email'],
    ]);
    expect(hits('<TextField label="Phone number" autoComplete="email" />')).toEqual([
      ['autocomplete-wrong-purpose', 'tel'],
    ]);
  });

  it.each([
    '<TextField name="email" label="Email" autoComplete="email" />',
    '<Input type="email" name="email" autocomplete="email" />',
    '<TextField label={t("email")} name="email" placeholder="Email" />',
    '<TextField label={<span>Email</span>} name="email" />',
    '<TextField select label="Country" name="country" />',
    '<TextField label="Email" inputProps={{ autoComplete: "email" }} />',
    '<TextField label="Email" slotProps={{ htmlInput: { autoComplete: "email" } }} />',
    '<Field name="email" component={EmailInput} />',
    '<Field name="email" as="select" />',
    '<Field name="email">{({ field }) => <input {...field} />}</Field>',
    '<EmailField name="email" label="Email" />',
    '<Checkbox name="email" label="Email me offers" />',
    '<Input placeholder="Email address" />',
    '<TextField name="email" label="Email" disabled />',
    '<Input name="email" isReadOnly />',
    '<TextField {...register("email")} label="Email" />',
    '<Input type="search" name="email" />',
    '<TextField type={kind} name="email" label="Email" />',
    '<TextField name="email" label="Email" autoComplete={ac} />',
    '<TextField label="Recipient\'s email" type="email" />',
    '<div role="search"><Input name="email" label="Search by email" /></div>',
  ])('does not report the field component %s', (jsx) => {
    expect(hits(jsx)).toEqual([]);
  });

  it('skips field components in React Native and Expo files (a native TextInput)', () => {
    const native = (from: string) =>
      lint(
        [
          `import { TextInput } from '${from}';`,
          'export function Signup() {',
          '  return <TextInput placeholder="Email address" label="Email" />;',
          '}',
        ].join('\n'),
      );
    expect(native('react-native')).toEqual([]);
    expect(native('react-native-paper')).toEqual([]);
    expect(native('@mantine/core').map((m) => m.lintRuleId)).toEqual([
      'input-purpose/autocomplete-missing',
    ]);
  });

  it('reports a field component at its own line, with the JSX attribute in the fix', () => {
    const code = [
      "import TextField from '@mui/material/TextField';",
      'export function Checkout() {',
      '  return (',
      '    <form>',
      '      <TextField label="Email address" name="email" />',
      '    </form>',
      '  );',
      '}',
    ].join('\n');
    const findings = toFindings(lint(code, 'src/Checkout.tsx'));
    expect(findings.map((f) => [f.ruleId, f.tier, f.source?.line, f.fix])).toEqual([
      [
        'repo/input-purpose/autocomplete-missing',
        'likely',
        5,
        'Add autoComplete="email" to this field.',
      ],
    ]);
    expect(findings[0]?.target.selector).toContain('TextField');
  });

  it('reads Vue templates', () => {
    const messages = lint(
      [
        '<template>',
        '  <form>',
        '    <label for="email">Email address</label>',
        '    <input id="email" type="email" v-model="email">',
        '    <label for="ok">Email address</label>',
        '    <input id="ok" type="email" autocomplete="email">',
        '    <label for="c">Card number</label>',
        '    <input id="c" :autocomplete="token">',
        '    <input v-if="show" placeholder="Surname">',
        '  </form>',
        '</template>',
      ].join('\n'),
      'src/Form.vue',
    );
    expect(messages.map((m) => [m.lintRuleId, m.line, expectedToken(m.message)])).toEqual([
      ['input-purpose/autocomplete-missing', 4, 'email'],
      ['input-purpose/autocomplete-missing', 9, 'family-name'],
    ]);
  });

  it('turns hits into findings with the exact attribute to add', () => {
    const code = [
      'export function Signup() {',
      '  return (',
      '    <form>',
      '      <label htmlFor="e">Email address</label>',
      '      <input id="e" type="email" name="email" />',
      '      <input aria-label="Full name" autoComplete="off" />',
      '    </form>',
      '  );',
      '}',
    ].join('\n');
    const findings = toFindings(lint(code, 'src/Signup.tsx'));
    for (const f of findings) expect(() => FindingSchema.parse(f)).not.toThrow();
    expect(findings.map((f) => [f.ruleId, f.tier, f.source?.line, f.fix])).toEqual([
      [
        'repo/input-purpose/autocomplete-missing',
        'likely',
        5,
        'Add autoComplete="email" to this field.',
      ],
      [
        'repo/input-purpose/autocomplete-off',
        'needs-review',
        6,
        'If the field collects the user\'s own data, use autoComplete="name" instead of "off".',
      ],
    ]);
    expect(findings[0]?.evidence.data).toMatchObject({ expected: 'email' });
    expect(findings[1]?.question).toMatch(/\?$/);
    expect(findings[0]?.source?.component).toBe('Signup');
  });

  it('reads the expected token from a lint message in linear time', () => {
    expect(expectedToken('… Expected token: "billing postal-code".')).toBe('billing postal-code');
    expect(expectedToken('no token here')).toBeUndefined();
    const start = Date.now();
    expectedToken(`Expected token: "${'a '.repeat(50_000)}`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});
