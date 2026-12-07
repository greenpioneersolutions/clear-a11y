import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createFinding, type Finding, type SourceLocation } from '@clear-a11y/core';
import { findTestIds, mapNativeFindingsToSource, mapTestIds } from './test-ids.js';

describe('findTestIds', () => {
  it('finds double-quoted, single-quoted and braced literal testID and nativeID values', () => {
    const code = [
      'export function Cart() {',
      '  return (',
      '    <View testID="cart_screen">',
      "      <Pressable testID={'cart_button'} />",
      '      <Pressable testID={"checkout_button"} />',
      '      <Text nativeID="cart_title">Cart</Text>',
      "      <Text testID='promo_text' />",
      '      <Text testID={`total_text`} />',
      '    </View>',
      '  );',
      '}',
    ].join('\n');
    expect(findTestIds(code)).toEqual([
      { id: 'cart_screen', line: 3, component: 'Cart' },
      { id: 'cart_button', line: 4, component: 'Cart' },
      { id: 'checkout_button', line: 5, component: 'Cart' },
      { id: 'cart_title', line: 6, component: 'Cart' },
      { id: 'promo_text', line: 7, component: 'Cart' },
      { id: 'total_text', line: 8, component: 'Cart' },
    ]);
  });

  it('accepts whitespace around = and inside braces', () => {
    expect(findTestIds('<View testID = { "spaced" } />')).toEqual([{ id: 'spaced', line: 1 }]);
  });

  it('skips computed, empty and template values with expressions', () => {
    const code = [
      '<View testID={id} />',
      '<View testID={`row_${index}`} />',
      '<View testID="" />',
      '<View testID={props.testID} />',
    ].join('\n');
    expect(findTestIds(code)).toEqual([]);
  });

  it('ignores lookalikes that are not JSX attributes', () => {
    const code = [
      'const props = { testID: "object_key" };',
      'if (node.testID === "compared") {}',
      'element.testID = "assigned";',
      '<div data-testid="web_id" />',
      '<View mytestID="prefixed" />',
    ].join('\n');
    expect(findTestIds(code)).toEqual([]);
  });

  it('names the nearest preceding PascalCase function, const or class component', () => {
    const code = [
      'const ITEMS = [1, 2];', // 1: an upper-case constant, not a component
      '<View testID="before_any" />', // 2
      'export default function HomeScreen() {', // 3
      '  return <View testID="home" />;', // 4
      '}', // 5
      'const styles = StyleSheet.create({});', // 6: lower-case, ignored
      'export const CartRow: React.FC<Props> = () => <View testID="row" />;', // 7
      'class Legacy extends Component {', // 8
      '  render() { return <View testID="legacy" />; }', // 9
      '}', // 10
    ].join('\n');
    expect(findTestIds(code)).toEqual([
      { id: 'before_any', line: 2 },
      { id: 'home', line: 4, component: 'HomeScreen' },
      { id: 'row', line: 7, component: 'CartRow' },
      { id: 'legacy', line: 9, component: 'Legacy' },
    ]);
  });

  it('counts lines with Windows line endings', () => {
    expect(findTestIds('const A = () => (\r\n  <View\r\n    testID="crlf" />\r\n);')).toEqual([
      { id: 'crlf', line: 3, component: 'A' },
    ]);
  });
});

describe('mapTestIds', () => {
  let root: string;
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-testids-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('maps ids in .js, .jsx, .ts and .tsx files to repo-relative POSIX paths', async () => {
    await write(
      'src/screens/Cart.tsx',
      'export function Cart() {\n  return <Pressable testID="cart_button" />;\n}\n',
    );
    await write('src/Legacy.jsx', '\n\nexport const Legacy = () => <View testID="legacy" />;\n');
    await write('app/index.js', "const Home = () => <View nativeID='home' />;\n");
    await write('src/ids.ts', 'export const x = <View testID="in_ts" />;\n');
    await write('src/notes.md', '<View testID="in_markdown" />\n');
    const ids = await mapTestIds(root);
    expect(Object.fromEntries(ids)).toEqual({
      home: { file: 'app/index.js', line: 1, component: 'Home' },
      cart_button: { file: 'src/screens/Cart.tsx', line: 2, component: 'Cart' },
      legacy: { file: 'src/Legacy.jsx', line: 3, component: 'Legacy' },
      in_ts: { file: 'src/ids.ts', line: 1 },
    });
  });

  it('drops ids set more than once, across files or within one file', async () => {
    await write('src/A.tsx', '<View testID="shared" />\n<View testID="twice" />\n');
    await write('src/B.tsx', '<View testID="shared" />\n<View testID="twice" />\n');
    await write('src/C.tsx', '<View testID="same_file" />\n<View testID="same_file" />\n');
    await write('src/D.tsx', '<View testID="unique" />\n');
    const ids = await mapTestIds(root);
    expect([...ids.keys()]).toEqual(['unique']);
  });

  it('skips ignored folders, tests and the excludes it is given', async () => {
    await write('node_modules/lib/index.js', '<View testID="dependency" />');
    await write('build/out.js', '<View testID="built" />');
    await write('.expo/cache.js', '<View testID="dot_dir" />');
    await write('src/Cart.test.tsx', '<View testID="in_test" />');
    await write('src/legacy/Old.tsx', '<View testID="legacy_old" />');
    await write('src/Kept.tsx', '<View testID="kept" />');
    const ids = await mapTestIds(root, { exclude: ['src/legacy/**'] });
    expect([...ids.keys()]).toEqual(['kept']);
  });

  it('reads at most maxFiles files', async () => {
    await write('src/a.tsx', '<View testID="a" />');
    await write('src/b.tsx', '<View testID="b" />');
    await write('src/c.tsx', '<View testID="c" />');
    const ids = await mapTestIds(root, { maxFiles: 2 });
    expect([...ids.keys()]).toEqual(['a', 'b']);
  });

  it('returns an empty map for a missing or empty directory', async () => {
    expect((await mapTestIds(join(root, 'missing'))).size).toBe(0);
    expect((await mapTestIds(root)).size).toBe(0);
  });
});

describe('mapNativeFindingsToSource', () => {
  const finding = (selector: string, source?: SourceLocation): Finding =>
    createFinding({
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-native',
      page: { url: 'app://org.example/cart', state: 'default', viewport: 'Pixel 8' },
      target: { selector },
      message: 'The button has no accessibility label.',
      ...(source ? { source } : {}),
    });
  const ids: ReadonlyMap<string, SourceLocation> = new Map([
    ['cart_button', { file: 'src/Cart.tsx', line: 12, component: 'Cart' }],
    ['close', { file: 'src/Modal.tsx', line: 4 }],
  ]);

  it('adds the source of a known testID to findings that have none', () => {
    const [cart, close] = mapNativeFindingsToSource(
      [finding('id=cart_button'), finding('id=close')],
      ids,
    );
    expect(cart?.source).toEqual({ file: 'src/Cart.tsx', line: 12, component: 'Cart' });
    expect(close?.source).toEqual({ file: 'src/Modal.tsx', line: 4 });
  });

  it('keeps everything else about the finding, including its id', () => {
    const original = finding('id=cart_button');
    const [mapped] = mapNativeFindingsToSource([original], ids);
    expect(mapped).toEqual({ ...original, source: ids.get('cart_button') });
    expect(original.source).toBeUndefined();
  });

  it('keeps findings that already have a source', () => {
    const existing = { file: 'src/Other.tsx', line: 99 };
    const [f] = mapNativeFindingsToSource([finding('id=cart_button', existing)], ids);
    expect(f?.source).toEqual(existing);
  });

  it('ignores selectors that are not id=<testID> and ids it does not know', () => {
    const input = [
      finding('android.widget.Button@0/1/2'),
      finding('screen'),
      finding('id=unknown'),
      finding('id='),
      finding('xid=cart_button'),
    ];
    const out = mapNativeFindingsToSource(input, ids);
    expect(out).toEqual(input);
    expect(out.every((f) => f.source === undefined)).toBe(true);
  });

  it('returns a new array and handles an empty id map', () => {
    const input = [finding('id=cart_button')];
    const out = mapNativeFindingsToSource(input, new Map());
    expect(out).not.toBe(input);
    expect(out).toEqual(input);
  });
});
