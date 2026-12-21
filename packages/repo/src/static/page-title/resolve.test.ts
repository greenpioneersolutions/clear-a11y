import { resolveImport } from './resolve.js';

const files = new Set([
  'web/src/pages/Cart.tsx',
  'web/src/pages/index.ts',
  'web/src/hooks/useTitle.ts',
  'web/src/views/About.vue',
  'web/lib/seo.js',
  'web/src/main.tsx',
]);

describe('resolveImport', () => {
  it.each([
    ['./pages/Cart', 'web/src/pages/Cart.tsx'],
    ['./pages/Cart.js', 'web/src/pages/Cart.tsx'],
    ['./pages', 'web/src/pages/index.ts'],
    ['./views/About.vue', 'web/src/views/About.vue'],
    ['../lib/seo', 'web/lib/seo.js'],
    ['@/hooks/useTitle', 'web/src/hooks/useTitle.ts'],
    ['~/lib/seo', 'web/lib/seo.js'],
    ['./views/About.vue?inline', 'web/src/views/About.vue'],
  ])('%s from web/src/main.tsx -> %s', (spec, expected) => {
    expect(resolveImport('web/src/main.tsx', spec, files, 'web')).toBe(expected);
  });

  it.each(['react', 'react-router-dom', '@scope/ui', './missing', '../../../outside'])(
    '%s resolves to nothing',
    (spec) => {
      expect(resolveImport('web/src/main.tsx', spec, files, 'web')).toBeUndefined();
    },
  );

  it('resolves the aliases from the repo root package', () => {
    expect(
      resolveImport('src/main.tsx', '@/pages/Cart', new Set(['src/pages/Cart.tsx']), '.'),
    ).toBe('src/pages/Cart.tsx');
  });

  it("resolves SvelteKit's $lib, .svelte files and Nuxt 4's app/ folder", () => {
    const kit = new Set(['site/src/lib/Seo.svelte', 'site/src/lib/title.ts']);
    expect(resolveImport('site/src/routes/+page.svelte', '$lib/Seo.svelte', kit, 'site')).toBe(
      'site/src/lib/Seo.svelte',
    );
    expect(resolveImport('site/src/routes/+page.svelte', '$lib/title', kit, 'site')).toBe(
      'site/src/lib/title.ts',
    );
    expect(
      resolveImport(
        'shop/app/pages/index.vue',
        '~/composables/useSeo',
        new Set(['shop/app/composables/useSeo.ts']),
        'shop',
      ),
    ).toBe('shop/app/composables/useSeo.ts');
  });
});
