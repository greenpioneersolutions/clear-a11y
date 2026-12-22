import { stripTypes } from './strip-types.js';

describe('stripTypes', () => {
  it('blanks annotations, interfaces, type imports, generics, as, ! and ?, keeping offsets', () => {
    const code = [
      "import type { Product } from './types';",
      "import { type Size, sizes } from './sizes';",
      'interface Props {',
      '  product: Product;',
      '}',
      'export let product: Product;',
      'let quantity: number = 1;',
      'let el!: HTMLElement;',
      'const first = sizes[0] as Size;',
      'const total = (window as any).total!;',
      'function add(n?: number): void {',
      '  quantity += n ?? 1;',
      '}',
      'const list = new Array<string>();',
    ].join('\n');
    const out = stripTypes(code);
    expect(out).toBeDefined();
    expect(out?.length).toBe(code.length);
    expect(out?.split('\n').length).toBe(code.split('\n').length);
    const text = out ?? '';
    for (const gone of [
      'Product',
      'interface',
      ': number',
      'HTMLElement',
      ' as ',
      'void',
      '<string>',
      'Size,',
    ])
      expect(text, gone).not.toContain(gone);
    const gap = (n: number) => ' '.repeat(n);
    expect(text).toContain(`import {${gap(12)}sizes } from './sizes';`);
    expect(text).toContain(`export let product${gap(9)};`);
    expect(text).toContain(`let quantity${gap(9)}= 1;`);
    expect(text).toContain(`function add(n${gap(9)})`);
    expect(text).toContain(`(window${gap(7)}).total ;`);
    // Positions after the script part stay put.
    expect(text.indexOf('quantity += n')).toBe(code.indexOf('quantity += n'));
  });

  it('gives up on TypeScript with a run-time meaning, and on code that does not parse', () => {
    expect(stripTypes('enum Size { S, M }')).toBeUndefined();
    expect(stripTypes('let = ;')).toBeUndefined();
  });

  it('leaves plain JavaScript alone', () => {
    const code = 'let a = 1;\nexport let b;\n';
    expect(stripTypes(code)).toBe(code);
  });
});
