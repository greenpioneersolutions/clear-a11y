import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FindingSchema, getSuccessCriterion } from '@clear-a11y/core';
import { Linter } from 'eslint';
import { resolveRepoConfig } from '../../config.js';
import { detectFromInput } from '../../detect/detect-repo.js';
import { jsxConfig, reactNativeConfig } from '../eslint-config.js';
import { lintRepo, lintSource } from '../lint.js';
import { enabledRules, LINT_PLUGINS, RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import { reactNativePlugin } from './plugin.js';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const configs = reactNativeConfig();
const lint = (code: string, file = 'src/Cart.tsx') => {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return r.messages;
};
/** Rule ids reported for one JSX snippet wrapped in a component. */
const rulesFor = (jsx: string) =>
  lint(`export function Cart() {\n  return (\n    ${jsx}\n  );\n}\n`).map((m) => m.lintRuleId);

describe('react-native/pressable-role', () => {
  it.each([
    '<Pressable onPress={buy}><Text>Buy</Text></Pressable>',
    '<TouchableOpacity onPress={buy}><Text>Buy</Text></TouchableOpacity>',
    '<TouchableHighlight onPress={buy}><Text>Buy</Text></TouchableHighlight>',
    '<TouchableWithoutFeedback onPress={buy}><Text>Buy</Text></TouchableWithoutFeedback>',
    '<TouchableNativeFeedback onPress={buy}><Text>Buy</Text></TouchableNativeFeedback>',
    '<RN.Pressable onPress={buy}><Text>Buy</Text></RN.Pressable>',
    '<Pressable onPress={buy} accessibilityRole=""><Text>Buy</Text></Pressable>',
    '<Pressable onPress={buy} role={undefined}><Text>Buy</Text></Pressable>',
    '<Pressable onPress={buy} {...rest}><Text>Buy</Text></Pressable>',
  ])('reports %s', (jsx) => {
    expect(rulesFor(jsx)).toEqual(['react-native/pressable-role']);
  });

  it.each([
    '<Pressable onPress={buy} accessibilityRole="button"><Text>Buy</Text></Pressable>',
    '<Pressable onPress={buy} role="link"><Text>Docs</Text></Pressable>',
    '<Pressable onPress={buy} accessibilityRole={role}><Text>Buy</Text></Pressable>',
    '<Pressable><Text>Not pressable</Text></Pressable>',
    '<Pressable onPress={undefined}><Text>Disabled</Text></Pressable>',
    '<Pressable onLongPress={more}><Text>Hold</Text></Pressable>',
    '<Pressable onPress={buy} accessible={false}><Text>Hidden</Text></Pressable>',
    '<Button onPress={buy} title="Buy" />',
    '<MyPressable onPress={buy}><Text>Buy</Text></MyPressable>',
    '<View onPress={buy}><Text>Buy</Text></View>',
  ])('does not report %s', (jsx) => {
    expect(rulesFor(jsx)).toEqual([]);
  });

  it('reports the line and column of the opening tag', () => {
    const [m] = lint(
      [
        'export const Row = () => (',
        '  <View>',
        '    <TouchableOpacity',
        '      onPress={open}>',
        '      <Text>Open</Text>',
        '    </TouchableOpacity>',
        '  </View>',
        ');',
      ].join('\n'),
    );
    expect(m).toMatchObject({
      lintRuleId: 'react-native/pressable-role',
      line: 3,
      column: 5,
      component: 'Row',
    });
    expect(m?.element).toMatchObject({ tag: 'TouchableOpacity', isDomElement: false });
    expect(m?.message).toMatch(/accessibilityRole/);
  });
});

describe('react-native/pressable-label', () => {
  const role = 'accessibilityRole="button"';
  it.each([
    `<Pressable ${role} onPress={open}><Image source={cart} /></Pressable>`,
    `<Pressable ${role} onPress={open}><Ionicons name="cart" size={24} /></Pressable>`,
    `<Pressable ${role} onPress={open}><CartIcon /></Pressable>`,
    `<Pressable ${role} onPress={open}><Icon name="close" /></Pressable>`,
    `<Pressable ${role} onPress={open}><Svg width={24} height={24}><Path d="M0 0" /></Svg></Pressable>`,
    `<Pressable ${role} onPress={open}><View><Image source={cart} /></View></Pressable>`,
    `<Pressable ${role} onPress={open}>{busy && <ActivityIndicatorIcon />}<Image source={cart} /></Pressable>`,
    `<Pressable ${role} onPress={open}>{busy ? <SpinnerIcon /> : <CartIcon />}</Pressable>`,
    `<Pressable ${role} onPress={open}>{/* icon only */}<Image source={cart} /></Pressable>`,
    `<Pressable ${role} onPress={open} />`,
    `<Pressable ${role} onPress={open}>  </Pressable>`,
    `<Pressable ${role} onPress={open} accessibilityLabel=""><CartIcon /></Pressable>`,
    `<TouchableOpacity ${role} onPress={open}><Feather name="x" /></TouchableOpacity>`,
    `<TouchableOpacity ${role} onPress={open}><MaterialCommunityIcons name="x" /></TouchableOpacity>`,
    `<Pressable ${role} onPress={open}><ImageBackground source={bg}><View /></ImageBackground></Pressable>`,
    `<Pressable ${role} onPress={open} {...rest}><CartIcon /></Pressable>`,
  ])('reports %s', (jsx) => {
    expect(rulesFor(jsx)).toEqual(['react-native/pressable-label']);
  });

  it.each([
    `<Pressable ${role} onPress={open} accessibilityLabel="Open cart"><CartIcon /></Pressable>`,
    `<Pressable ${role} onPress={open} aria-label="Open cart"><CartIcon /></Pressable>`,
    `<Pressable ${role} onPress={open} accessibilityLabel={t('cart')}><CartIcon /></Pressable>`,
    `<Pressable ${role} onPress={open} accessibilityLabelledBy="cart_title"><CartIcon /></Pressable>`,
    `<Pressable ${role} onPress={open}><Text>Cart</Text></Pressable>`,
    `<Pressable ${role} onPress={open}><CartIcon /><Text>{count}</Text></Pressable>`,
    `<Pressable ${role} onPress={open}><ThemedText>Cart</ThemedText></Pressable>`,
    `<Pressable ${role} onPress={open}><Label>Cart</Label></Pressable>`,
    `<Pressable ${role} onPress={open}><View><Text>Cart</Text></View></Pressable>`,
    `<Pressable ${role} onPress={open}><Image source={cart} accessibilityLabel="Cart" /></Pressable>`,
    `<Pressable ${role} onPress={open}>{children}</Pressable>`,
    `<Pressable ${role} onPress={open}>{({ pressed }) => <CartIcon />}</Pressable>`,
    `<Pressable ${role} onPress={open}><Badge count={3} /></Pressable>`,
    `<Pressable ${role} onPress={open}><IconButton /></Pressable>`,
    `<Pressable ${role} onPress={open}><ImageBackground source={bg}><Text>Sale</Text></ImageBackground></Pressable>`,
    `<Pressable ${role} onPress={open}>{'Cart'}</Pressable>`,
    `<Pressable ${role} onPress={open} accessible={false}><CartIcon /></Pressable>`,
    `<Pressable ${role}><CartIcon /></Pressable>`,
    `<View><CartIcon /></View>`,
  ])('does not report %s', (jsx) => {
    expect(rulesFor(jsx)).toEqual([]);
  });

  it('reports both rules when a pressable icon has neither a role nor a label', () => {
    expect(rulesFor('<Pressable onPress={open}><CartIcon /></Pressable>').sort()).toEqual([
      'react-native/pressable-label',
      'react-native/pressable-role',
    ]);
  });
});

describe('react-native/image-label', () => {
  it.each([
    '<Image accessible source={banner} />',
    '<Image accessible={true} source={banner} />',
    '<ImageBackground accessible source={banner}><View /></ImageBackground>',
    '<Animated.Image accessible source={banner} />',
    '<Image accessible accessibilityLabel="" source={banner} />',
  ])('reports %s', (jsx) => {
    expect(rulesFor(jsx)).toEqual(['react-native/image-label']);
  });

  it.each([
    '<Image source={banner} />',
    '<Image accessible={false} source={banner} />',
    '<Image accessible={isFocusable} source={banner} />',
    '<Image accessible accessibilityLabel="Summer sale" source={banner} />',
    '<Image accessible alt="Summer sale" source={banner} />',
    '<Image accessible aria-label="Summer sale" source={banner} />',
    '<Image accessible accessibilityLabel={label} source={banner} />',
    '<FastImage accessible source={banner} />',
  ])('does not report %s', (jsx) => {
    expect(rulesFor(jsx)).toEqual([]);
  });
});

describe('findings from React Native lint messages', () => {
  const code = [
    'export function Cart() {',
    '  return (',
    '    <View>',
    '      <Image accessible source={banner} />',
    '      <TouchableOpacity onPress={checkout}>',
    '        <Text>Continue</Text>',
    '      </TouchableOpacity>',
    '      <Pressable role="button" onPress={open}>',
    '        <CartIcon />',
    '      </Pressable>',
    '    </View>',
    '  );',
    '}',
  ].join('\n');

  it('become canonical repo findings with the binding rule ids, criteria and tiers', () => {
    const findings = toFindings(lint(code));
    for (const f of findings) expect(() => FindingSchema.parse(f)).not.toThrow();
    expect(
      findings.map((f) => ({
        ruleId: f.ruleId,
        wcag: f.wcag,
        tier: f.tier,
        line: f.source?.line,
        component: f.source?.component,
      })),
    ).toEqual([
      {
        ruleId: 'repo/react-native/image-label',
        wcag: ['1.1.1'],
        tier: 'needs-review',
        line: 4,
        component: 'Cart',
      },
      {
        ruleId: 'repo/react-native/pressable-role',
        wcag: ['4.1.2'],
        tier: 'likely',
        line: 5,
        component: 'Cart',
      },
      {
        ruleId: 'repo/react-native/pressable-label',
        wcag: ['4.1.2'],
        tier: 'likely',
        line: 8,
        component: 'Cart',
      },
    ]);
    const image = findings[0];
    expect(image?.question).toMatch(/convey information/);
    expect(image?.question).toMatch(/\?$/);
    expect(image?.engine).toBe('repo-eslint');
    expect(findings[2]?.target.role).toBe('button');
  });

  it('never reaches violation, even on unambiguous source', () => {
    expect(toFindings(lint(code)).some((f) => f.tier === 'violation')).toBe(false);
  });
});

describe('react-native rule map', () => {
  it('is a lint plugin with exactly the three mapped rules', () => {
    expect(LINT_PLUGINS).toContain('react-native');
    expect(enabledRules('react-native').sort()).toEqual([
      'react-native/image-label',
      'react-native/pressable-label',
      'react-native/pressable-role',
    ]);
    for (const id of enabledRules('react-native'))
      expect(reactNativePlugin.rules?.[id.slice('react-native/'.length)], id).toBeDefined();
    expect(Object.keys(reactNativePlugin.rules ?? {}).sort()).toEqual([
      'image-label',
      'pressable-label',
      'pressable-role',
    ]);
  });

  it('uses the binding criteria and tiers, with valid success criteria', () => {
    expect(RULE_MAP['react-native/pressable-role']).toMatchObject({
      wcag: ['4.1.2'],
      tier: 'likely',
    });
    expect(RULE_MAP['react-native/pressable-label']).toMatchObject({
      wcag: ['4.1.2'],
      tier: 'likely',
    });
    expect(RULE_MAP['react-native/image-label']).toMatchObject({
      wcag: ['1.1.1'],
      tier: 'needs-review',
    });
    for (const id of enabledRules('react-native')) {
      const entry = RULE_MAP[id];
      expect(entry?.violationWhen, id).toBeUndefined();
      for (const sc of entry?.wcag ?? []) expect(getSuccessCriterion(sc), sc).toBeDefined();
    }
  });

  it('enables every rule as an error in the React Native config only', () => {
    const rules = reactNativeConfig().flatMap((c) => Object.entries(c.rules ?? {}));
    expect(Object.fromEntries(rules)).toEqual({
      'react-native/image-label': 'error',
      'react-native/pressable-label': 'error',
      'react-native/pressable-role': 'error',
    });
    const jsxRules = jsxConfig().flatMap((c) => Object.keys(c.rules ?? {}));
    expect(jsxRules.some((id) => id.startsWith('react-native/'))).toBe(false);
  });
});

describe('lintRepo with React Native', () => {
  let root: string;
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };
  const detection = (deps: Record<string, string>) =>
    detectFromInput({
      manifests: [{ dir: '.', json: { dependencies: deps } }],
      paths: new Set(['src']),
    });
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-rn-'));
    await write(
      'src/Cart.tsx',
      'export const Cart = () => <Pressable onPress={open}><CartIcon /></Pressable>;\n',
    );
    await write('src/Banner.js', 'export const Banner = () => <Image accessible source={b} />;\n');
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('runs the React Native rules when react-native is a dependency', async () => {
    const r = await lintRepo(
      root,
      detection({ react: '18.3.1', 'react-native': '0.76.0' }),
      resolveRepoConfig(),
    );
    expect(r.files).toEqual(['src/Banner.js', 'src/Cart.tsx']);
    expect(r.errors).toEqual([]);
    expect(r.messages.map((m) => `${m.file} ${m.lintRuleId}`).sort()).toEqual([
      'src/Banner.js react-native/image-label',
      'src/Cart.tsx react-native/pressable-label',
      'src/Cart.tsx react-native/pressable-role',
    ]);
  });

  it('does not run them for a plain React repo', async () => {
    const r = await lintRepo(root, detection({ react: '18.3.1' }), resolveRepoConfig());
    expect(r.files).toEqual(['src/Banner.js', 'src/Cart.tsx']);
    expect(r.messages.filter((m) => m.lintRuleId.startsWith('react-native/'))).toEqual([]);
  });
});
