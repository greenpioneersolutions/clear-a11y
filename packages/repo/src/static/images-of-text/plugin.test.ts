import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FindingSchema } from '@clear-a11y/core';
import { Linter } from 'eslint';
import { resolveRepoConfig } from '../../config.js';
import { jsxConfig, vueConfig } from '../eslint-config.js';
import { lintSource } from '../lint.js';
import { enabledRules, LINT_PLUGINS, RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import { imageOfTextParts, imagesOfTextPlugin } from './plugin.js';
import { svgTextFiles } from './svg-files.js';

const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const images = {
  svgText: {
    [join('/repo', 'public', 'img', 'free-returns.svg')]: 'Free returns on every order',
    [join('/repo', 'src', 'assets', 'sale.svg')]: 'Winter sale',
  },
};
const configs = [...jsxConfig({}, images), ...vueConfig(images)];
const lint = (code: string, file = 'src/Promo.tsx') => {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return r.messages.filter((m) => m.lintRuleId.startsWith('images-of-text/'));
};
/** [signal, container, words] for one JSX snippet in a component, with imports before it. */
const hits = (jsx: string, imports = '') =>
  lint(`${imports}\nexport function Promo() {\n  return (\n    ${jsx}\n  );\n}\n`).map((m) => {
    const { signal, container, words } = imageOfTextParts(m.message);
    return [signal, container ?? null, words ?? null];
  });

describe('images-of-text plugin', () => {
  it('registers one rule for 1.4.5, asked as a question', () => {
    expect(LINT_PLUGINS).toContain('images-of-text');
    expect(Object.keys(imagesOfTextPlugin.rules ?? {})).toEqual(['image-of-text']);
    expect(enabledRules('images-of-text')).toEqual(['images-of-text/image-of-text']);
    const entry = RULE_MAP['images-of-text/image-of-text'];
    expect(entry).toMatchObject({ wcag: ['1.4.5'], tier: 'needs-review' });
    expect(entry?.question).toMatch(/\?$/);
  });

  it.each([
    [
      '<a href="/boots"><img src="/img/nav_boots.gif" alt="Boots" /></a>',
      ['sole-content', 'link', 'Boots'],
    ],
    [
      '<button type="submit"><img src="/img/btn-subscribe.png" alt="Subscribe" /></button>',
      ['sole-content', 'button', 'Subscribe'],
    ],
    [
      '<input type="image" src="/img/btn-search.png" alt="Search" />',
      ['file-name', null, 'Search'],
    ],
    ['<img src="/img/heading-offers.png" alt="" />', ['file-name', null, null]],
    [
      '<h2><img src="/img/welcome.png" alt="Welcome to the Trail Shop, open every day of the year." /></h2>',
      ['sentence-alt', 'heading', 'Welcome to the Trail Shop, open every day of the year.'],
    ],
    [
      '<img src="/img/free-returns.svg" alt="Free returns" />',
      ['svg-text', null, 'Free returns on every order'],
    ],
  ])('asks about %s', (jsx, expected) => {
    expect(hits(jsx)).toEqual([expected]);
  });

  it('follows imported images, image.src and require()', () => {
    const imports = [
      "import heading from './heading-new-arrivals.png';",
      "import sale from './assets/sale.svg';",
      "import Image from 'next/image';",
    ].join('\n');
    expect(hits('<img src={heading} alt="" />', imports)).toEqual([['file-name', null, null]]);
    expect(hits('<Image src={heading} alt="New arrivals" />', imports)).toEqual([
      ['file-name', null, 'New arrivals'],
    ]);
    expect(hits('<img src={sale.src} alt="Sale" />', imports)).toEqual([
      ['svg-text', null, 'Winter sale'],
    ]);
    expect(hits('<img src={require("./title-text.png")} alt="" />')).toEqual([
      ['file-name', null, null],
    ]);
  });

  it.each([
    // Logos, brand slots and the home link: their look may be essential.
    '<header><a href="/"><img src="/img/nav-home.png" alt="Trail Shop" /></a></header>',
    '<img src="/img/heading-logo.png" alt="Trail Shop" />',
    '<a className="navbar-brand" href="/shop"><img src="/img/title.png" alt="Shop" /></a>',
    // Icons and decoration, a figure, an expression we can't read.
    '<button><img src="/img/btn-close.svg" alt="Close" /></button>',
    '<button><img src="/img/search.svg" alt="Search" /></button>',
    '<figure><img src="/img/heading-chart.png" alt="Sales by month" /></figure>',
    '<img src={product.image} alt={product.name} />',
    '<img {...props} src="/img/heading.png" />',
    // A link with words next to the image, and a photo.
    '<a href="/boots"><img src="/img/boot.png" alt="" /> Boots</a>',
    '<img src="/img/hero.jpg" alt="Photo of hikers on a ridge at sunrise." width="1200" height="400" />',
    // A square image whose file name says text.
    '<img src="/img/heading-offers.png" alt="Offers" width="64" height="64" />',
  ])('does not ask about %s', (jsx) => {
    expect(hits(jsx)).toEqual([]);
  });

  it('reads Vue templates', () => {
    const code = [
      '<template>',
      '  <nav>',
      '    <router-link to="/boots"><img src="@/assets/nav-boots.png" alt="Boots"></router-link>',
      '    <router-link to="/jackets">Jackets</router-link>',
      '  </nav>',
      '  <img :src="saleImage" alt="">',
      '  <img :src="photo" alt="Our team">',
      '</template>',
      '<script setup>',
      "import saleImage from './assets/sale.svg';",
      'defineProps({ photo: String });',
      '</script>',
    ].join('\n');
    expect(
      lint(code, 'src/Nav.vue').map((m) => [m.line, imageOfTextParts(m.message).signal]),
    ).toEqual([
      [3, 'sole-content'],
      [6, 'svg-text'],
    ]);
  });

  it('turns hits into needs-review findings with the words to write as text', () => {
    const code = [
      'export function Footer() {',
      '  return (',
      '    <a href="/subscribe">',
      '      <img src="/img/btn-subscribe.png" alt="Subscribe now" />',
      '    </a>',
      '  );',
      '}',
    ].join('\n');
    const [f] = toFindings(lint(code, 'src/Footer.tsx'));
    expect(() => FindingSchema.parse(f)).not.toThrow();
    expect(f).toMatchObject({
      ruleId: 'repo/images-of-text/image-of-text',
      wcag: ['1.4.5'],
      tier: 'needs-review',
      source: { file: 'src/Footer.tsx', line: 4, component: 'Footer' },
      evidence: { data: { signal: 'sole-content', words: 'Subscribe now' } },
    });
    expect(f?.fix).toContain('Put "Subscribe now" in the link as text');
    expect(f?.question).toMatch(/^The source suggests this image shows words\..*\?$/);
  });

  it('reads parts of a lint message in linear time', () => {
    expect(imageOfTextParts('… Signal: file-name. Container: button. Words: "Buy".')).toEqual({
      signal: 'file-name',
      container: 'button',
      words: 'Buy',
    });
    expect(imageOfTextParts('Signal: unknown.')).toEqual({});
    const start = Date.now();
    imageOfTextParts(`Signal: ${'a'.repeat(100_000)} Words: "${'b'.repeat(100_000)}`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('svgTextFiles', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-svg-'));
    await mkdir(join(root, 'public', 'img'), { recursive: true });
    await mkdir(join(root, 'node_modules', 'icons'), { recursive: true });
    await writeFile(
      join(root, 'public', 'img', 'promo.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><title>Promo</title><text x="0" y="20">Free <tspan>returns</tspan></text></svg>',
    );
    await writeFile(
      join(root, 'public', 'img', 'shape.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>',
    );
    await writeFile(
      join(root, 'node_modules', 'icons', 'x.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><text>Vendored</text></svg>',
    );
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('keeps the SVG files that draw words, by absolute path, and skips node_modules', async () => {
    expect(await svgTextFiles(root, resolveRepoConfig({}))).toEqual({
      [join(root, 'public', 'img', 'promo.svg')]: 'Free returns',
    });
  });
});
