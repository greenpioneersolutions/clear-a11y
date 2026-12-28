import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseSource } from '../page-title/ast.js';
import type { AstNode } from '../element.js';
import {
  createImportResolver,
  importCandidates,
  insideRoot,
  isLocalSpecifier,
  MAX_MODULES,
  readLocalImport,
  type ModuleReader,
} from './imports.js';

const ROOT = resolve('/repo');
const at = (path: string) => join(ROOT, path);

/** An in-memory file system: repo-relative path -> code; `links` maps a path to its real path. */
function memoryReader(
  files: Record<string, string>,
  links: Record<string, string> = {},
): ModuleReader & { reads: string[] } {
  const byPath = new Map(Object.entries(files).map(([p, code]) => [resolve(ROOT, p), code]));
  const linkMap = new Map(Object.entries(links).map(([p, real]) => [resolve(ROOT, p), real]));
  const reads: string[] = [];
  return {
    reads,
    realpath(path) {
      const p = resolve(path);
      if (p === ROOT) return ROOT;
      const linked = linkMap.get(p);
      if (linked) return linked;
      return byPath.has(p) ? p : undefined;
    },
    read(real, maxBytes) {
      reads.push(real);
      const code = byPath.get(real);
      return code !== undefined && code.length <= maxBytes ? code : undefined;
    },
  };
}

const program = (code: string, file = 'src/Menu.tsx') => parseSource(file, code) as AstNode;

describe('isLocalSpecifier', () => {
  it.each(['./nav', '../lib/region', './nav.js', '../../shared/go'])('follows %s', (s) => {
    expect(isLocalSpecifier(s)).toBe(true);
  });

  it.each([
    'react-router-dom',
    '@app/nav',
    '/etc/passwd',
    'https://example.com/x.js',
    'file:../x',
    './x?raw',
    './x#y',
    '.\\x',
    '../node_modules/pkg/index',
    './a\u0000b',
    '',
    `./${'a/'.repeat(200)}x`,
  ])('skips %j', (s) => {
    expect(isLocalSpecifier(s)).toBe(false);
  });

  it('stays linear on a long adversarial specifier', () => {
    expect(isLocalSpecifier(`./${'.'.repeat(100_000)}`)).toBe(false);
  });
});

describe('importCandidates', () => {
  it('tries each extension, then index files', () => {
    expect(importCandidates(at('src/Menu.tsx'), '../lib/region')).toEqual([
      at('lib/region.ts'),
      at('lib/region.tsx'),
      at('lib/region.js'),
      at('lib/region.jsx'),
      at('lib/region/index.ts'),
      at('lib/region/index.tsx'),
      at('lib/region/index.js'),
      at('lib/region/index.jsx'),
    ]);
  });

  it('maps a written .js extension to the TypeScript source too', () => {
    expect(importCandidates(at('src/Menu.tsx'), './nav.js')).toEqual([
      at('src/nav.js'),
      at('src/nav.ts'),
      at('src/nav.tsx'),
    ]);
    expect(importCandidates(at('src/Menu.tsx'), './nav.ts')).toEqual([at('src/nav.ts')]);
  });
});

describe('insideRoot', () => {
  it('gives the repo-relative POSIX path of a file in the repo', () => {
    expect(insideRoot(ROOT, at('src/lib/nav.ts'))).toBe('src/lib/nav.ts');
  });

  it('refuses paths outside the repo, the root itself and node_modules', () => {
    expect(insideRoot(ROOT, resolve('/etc/passwd'))).toBeUndefined();
    expect(insideRoot(ROOT, resolve('/repo-other/x.ts'))).toBeUndefined();
    expect(insideRoot(ROOT, ROOT)).toBeUndefined();
    expect(insideRoot(ROOT, at('node_modules/pkg/index.js'))).toBeUndefined();
  });
});

describe('readLocalImport', () => {
  it('reads the first candidate that exists, with its repo-relative path', () => {
    const reader = memoryReader({ 'lib/region/index.ts': 'export function go() {}' });
    expect(readLocalImport(ROOT, 'src/Menu.tsx', '../lib/region', { reader })).toEqual({
      file: 'lib/region/index.ts',
      path: at('lib/region/index.ts'),
      code: 'export function go() {}',
    });
  });

  it('gives nothing for a missing file or a package import', () => {
    const reader = memoryReader({});
    expect(readLocalImport(ROOT, 'src/Menu.tsx', './missing', { reader })).toBeUndefined();
    expect(readLocalImport(ROOT, 'src/Menu.tsx', 'react', { reader })).toBeUndefined();
    expect(reader.reads).toEqual([]);
  });

  it('never reads a path that escapes the repo root through .. or a symlink', () => {
    const reader = memoryReader(
      { 'src/linked.ts': 'export function x() {}' },
      { 'src/linked.ts': resolve('/outside/secret.ts') },
    );
    expect(
      readLocalImport(ROOT, 'src/Menu.tsx', '../../../outside/secret', { reader }),
    ).toBeUndefined();
    expect(readLocalImport(ROOT, 'src/Menu.tsx', './linked', { reader })).toBeUndefined();
    expect(reader.reads).toEqual([]);
  });

  it('skips a file larger than the limit', () => {
    const reader = memoryReader({ 'src/big.ts': `export function go() {}\n${'//'.repeat(50)}` });
    expect(
      readLocalImport(ROOT, 'src/Menu.tsx', './big', { reader, maxBytes: 20 }),
    ).toBeUndefined();
  });
});

describe('createImportResolver', () => {
  const menu = (imports: string) => program(`${imports}\nexport const Menu = () => null;\n`);

  it('gives nothing for a file without local imports', () => {
    const reader = memoryReader({});
    expect(
      createImportResolver(
        ROOT,
        'src/Menu.tsx',
        menu("import { useNavigate } from 'react-router-dom';"),
        {
          reader,
        },
      ),
    ).toBeUndefined();
  });

  it('finds named, renamed and default imports, with the module file', () => {
    const reader = memoryReader({
      'src/nav.ts':
        'function helper(u) { location.assign(u); }\nexport function goTo(u) { helper(u); }\n',
      'src/remember.ts': 'export default function remember(e) { localStorage.setItem("r", e); }\n',
    });
    const lookup = createImportResolver(
      ROOT,
      'src/Menu.tsx',
      menu("import { goTo as go } from './nav';\nimport remember from './remember';"),
      { reader },
    );
    const go = lookup?.('go');
    expect(go?.file).toBe('src/nav.ts');
    expect(go?.functions).toHaveLength(1);
    expect(go?.index.has('helper')).toBe(true);
    expect(lookup?.('remember')?.file).toBe('src/remember.ts');
    expect(lookup?.('goTo')).toBeUndefined();
  });

  it('follows a barrel re-export one module further', () => {
    const reader = memoryReader({
      'lib/region/index.ts': "export { goToRegion } from './go';\nexport * from './more';\n",
      'lib/region/go.ts': 'export function goToRegion(e) { window.location.assign(e); }\n',
      'lib/region/more.ts': 'export const openHelp = () => window.open("/help");\n',
    });
    const lookup = createImportResolver(
      ROOT,
      'src/Menu.tsx',
      menu("import { goToRegion, openHelp } from '../lib/region';"),
      { reader },
    );
    expect(lookup?.('goToRegion')?.file).toBe('lib/region/go.ts');
    expect(lookup?.('openHelp')?.file).toBe('lib/region/more.ts');
  });

  it('stops after one re-export, so a chain or a cycle of barrels ends', () => {
    const reader = memoryReader({
      'src/a.ts': "export { go } from './b';\nexport * from './a';\n",
      'src/b.ts': "export { go } from './a';\nexport { far } from './c';\n",
      'src/c.ts': 'export function far() { location.assign("/"); }\n',
    });
    const lookup = createImportResolver(
      ROOT,
      'src/Menu.tsx',
      menu("import { go, far, none } from './a';"),
      { reader },
    );
    expect(lookup?.('go')).toBeUndefined();
    expect(lookup?.('far')).toBeUndefined();
    expect(lookup?.('none')).toBeUndefined();
    // Each module is read at most once.
    expect(new Set(reader.reads).size).toBe(reader.reads.length);
  });

  it('gives nothing for an import whose file is missing', () => {
    const reader = memoryReader({});
    const lookup = createImportResolver(
      ROOT,
      'src/Menu.tsx',
      menu("import { go } from './gone';"),
      {
        reader,
      },
    );
    expect(lookup?.('go')).toBeUndefined();
  });

  it(`reads at most ${MAX_MODULES} modules for one file`, () => {
    const files: Record<string, string> = {};
    const names: string[] = [];
    for (let i = 0; i < MAX_MODULES + 5; i++) {
      files[`src/m${i}.ts`] = `export function f${i}() {}\n`;
      names.push(`import { f${i} } from './m${i}';`);
    }
    const reader = memoryReader(files);
    const lookup = createImportResolver(ROOT, 'src/Menu.tsx', menu(names.join('\n')), { reader });
    const found = Array.from({ length: MAX_MODULES + 5 }, (_, i) => lookup?.(`f${i}`)).filter(
      Boolean,
    );
    expect(found).toHaveLength(MAX_MODULES);
    expect(reader.reads).toHaveLength(MAX_MODULES);
  });
});

describe('readLocalImport on the file system', () => {
  let base: string;
  let root: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'clear-a11y-imports-'));
    root = join(base, 'repo');
    await mkdir(join(root, 'src', 'lib'), { recursive: true });
    await writeFile(join(root, 'src', 'lib', 'nav.ts'), 'export function go() {}\n');
    await writeFile(join(base, 'secret.ts'), 'export function leak() {}\n');
    await mkdir(join(root, 'src', 'dir.ts'));
    try {
      await symlink(join(base, 'secret.ts'), join(root, 'src', 'linked.ts'));
    } catch {
      // Symlinks need extra rights on some Windows runners; the escape test below then reads nothing either way.
    }
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('reads a module inside the repo', () => {
    expect(readLocalImport(root, 'src/Menu.tsx', './lib/nav')?.file).toBe('src/lib/nav.ts');
  });

  it('refuses a file outside the root, by .. or by symlink, a directory and a missing file', () => {
    expect(readLocalImport(root, 'src/Menu.tsx', '../../secret')).toBeUndefined();
    expect(readLocalImport(root, 'src/Menu.tsx', './linked')).toBeUndefined();
    expect(readLocalImport(root, 'src/Menu.tsx', './dir.ts')).toBeUndefined();
    expect(readLocalImport(root, 'src/Menu.tsx', './gone')).toBeUndefined();
  });
});
