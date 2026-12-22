import { FindingSchema } from '@clear-a11y/core';
import { toFindings } from '../to-finding.js';
import {
  hardCodedFramework,
  hardCodedMessage,
  hardCodedParts,
  nuxtMissingMessage,
} from './message.js';
import { analyzePageLanguageSources } from './sources.js';

/** Runs the pass on an in-memory repo. `deps` maps package directories to their dependencies. */
async function run(files: Record<string, string>, deps: Record<string, string[]> = { '.': [] }) {
  const result = await analyzePageLanguageSources({
    files: Object.keys(files),
    read: async (f) => files[f],
    packages: Object.entries(deps).map(([dir, d]) => ({ dir, dependencies: new Set(d) })),
  });
  return {
    ...result,
    hits: result.messages.map((m) => `${m.lintRuleId} ${m.file}:${m.line}`),
  };
}

const layout = (lang: string) =>
  `export const metadata = { title: 'Shop' };\n\nexport default function Layout({ children }) {\n  return (\n    <html ${lang}>\n      <body>{children}</body>\n    </html>\n  );\n}\n`;

const routing =
  "import { defineRouting } from 'next-intl/routing';\n\nexport const routing = defineRouting({ locales: ['en', 'de', 'fr'], defaultLocale: 'en' });\n";

const indexHtml = (lang: string, title = 'Recipes') =>
  `<!doctype html>\n<html ${lang}>\n  <head>\n    <meta charset="utf-8" />\n    <title>${title}</title>\n  </head>\n  <body><div id="app"></div></body>\n</html>\n`;

describe('html-lang-hard-coded', () => {
  const nextIntl = { '.': ['next', 'next-intl', 'react'] };

  it('asks about a literal <html lang> in an app set up for several languages', async () => {
    const { hits, messages, files } = await run(
      { 'src/app/[locale]/layout.tsx': layout('lang="en"'), 'src/i18n/routing.ts': routing },
      nextIntl,
    );
    expect(hits).toEqual(['page-language/html-lang-hard-coded src/app/[locale]/layout.tsx:5']);
    expect(messages[0]?.message).toBe(
      '<html> has lang="en" written in, but the app is set up for 3 languages (en, de, fr) in src/i18n/routing.ts.',
    );
    expect(files).toEqual(['src/app/[locale]/layout.tsx']);
  });

  it('stays quiet when lang comes from the locale, or when only one language is configured', async () => {
    expect(
      (
        await run(
          {
            'src/app/[locale]/layout.tsx': layout('lang={locale}'),
            'src/i18n/routing.ts': routing,
          },
          nextIntl,
        )
      ).hits,
    ).toEqual([]);
    expect(
      (
        await run(
          {
            'src/app/[locale]/layout.tsx': layout('lang="en"'),
            'src/i18n/routing.ts': routing.replace("'en', 'de', 'fr'", "'en-US', 'en-GB'"),
          },
          nextIntl,
        )
      ).hits,
    ).toEqual([]);
  });

  it('stays quiet when a locale list is found in a package that uses no i18n library', async () => {
    expect(
      (
        await run(
          { 'src/app/layout.tsx': layout('lang="en"'), 'src/config.ts': routing },
          { '.': ['next', 'react'] },
        )
      ).hits,
    ).toEqual([]);
  });

  it("reads next.config's i18n without an i18n library, and asks about <Html lang> in _document", async () => {
    const { hits, messages } = await run(
      {
        'next.config.js':
          "module.exports = { i18n: { locales: ['en-US', 'fr', 'nl-NL'], defaultLocale: 'en-US' } };\n",
        'pages/_document.tsx':
          'import { Html, Head, Main, NextScript } from \'next/document\';\n\nexport default function Document() {\n  return (\n    <Html lang="en">\n      <Head />\n      <body><Main /><NextScript /></body>\n    </Html>\n  );\n}\n',
      },
      { '.': ['next', 'react'] },
    );
    expect(hits).toEqual(['page-language/html-lang-hard-coded pages/_document.tsx:5']);
    const [finding] = toFindings(messages);
    expect(finding?.fix).toContain('Remove lang="en" from <Html> in pages/_document');
  });

  it('reads locale message folders next to an index.html, and stays quiet when code sets lang', async () => {
    const files = {
      'index.html': indexHtml('lang="en"'),
      'src/main.ts':
        "import { createApp } from 'vue';\nimport { i18n } from './i18n';\ncreateApp(App).use(i18n).mount('#app');\n",
      'src/locales/en.json': '{}',
      'src/locales/es.json': '{}',
    };
    const deps = { '.': ['vue', 'vue-i18n', 'vite'] };
    const { hits, messages } = await run(files, deps);
    expect(hits).toEqual(['page-language/html-lang-hard-coded index.html:2']);
    expect(messages[0]?.message).toContain('set up for 2 languages (en, es) in src/locales/.');
    const [finding] = toFindings(messages);
    expect(finding?.fix).toContain('document.documentElement.lang');

    const withSetter = {
      ...files,
      'src/i18n.ts':
        "watch(locale, (l) => {\n  document.documentElement.lang = l;\n});\nexport const i18n = createI18n({ locale: 'en', messages: { en, es } });\n",
    };
    expect((await run(withSetter, deps)).hits).toEqual([]);
  });

  it("leaves Angular apps built with Angular's own i18n alone", async () => {
    expect(
      (
        await run(
          {
            'angular.json': '{ "projects": { "app": { "i18n": { "sourceLocale": "en" } } } }',
            'src/index.html': indexHtml('lang="en"'),
            'src/app/app.config.ts':
              "provideTransloco({ config: { availableLangs: ['en', 'es'] } });\n",
          },
          { '.': ['@angular/core', '@jsverse/transloco'] },
        )
      ).hits,
    ).toEqual([]);
  });

  it('keeps each package to its own config in a monorepo', async () => {
    const { hits } = await run(
      {
        'apps/a/src/app/layout.tsx': layout('lang="en"'),
        'apps/a/src/i18n/routing.ts': routing,
        'apps/b/src/app/layout.tsx': layout('lang="en"'),
      },
      { '.': [], 'apps/a': ['next', 'next-intl'], 'apps/b': ['next', 'next-intl'] },
    );
    expect(hits).toEqual(['page-language/html-lang-hard-coded apps/a/src/app/layout.tsx:5']);
  });

  it('is a needs-review finding with a question, the locales and their source in evidence', async () => {
    const { messages } = await run(
      { 'src/app/[locale]/layout.tsx': layout('lang="en"'), 'src/i18n/routing.ts': routing },
      nextIntl,
    );
    const [finding] = toFindings(messages);
    expect(() => FindingSchema.parse(finding)).not.toThrow();
    expect(finding).toMatchObject({
      ruleId: 'repo/page-language/html-lang-hard-coded',
      tier: 'needs-review',
      wcag: ['3.1.1'],
      evidence: {
        data: { lang: 'en', locales: 'en, de, fr', localeSource: 'src/i18n/routing.ts' },
      },
    });
    expect(finding?.question).toMatch(/\?$/);
    expect(finding?.fix).toContain('<html lang={locale}>');
  });
});

describe('htmlAttrs.lang (Nuxt, unhead)', () => {
  const nuxt = { '.': ['nuxt'] };
  const config = (head: string) =>
    `export default defineNuxtConfig({\n  app: {\n    head: {\n      ${head}\n    },\n  },\n});\n`;

  it('reports an invalid or empty literal lang, never as a violation', async () => {
    const { hits, messages } = await run(
      {
        'nuxt.config.ts': config("htmlAttrs: { lang: 'en_GB' },"),
        'layouts/default.vue':
          "<script setup>\nuseHead({ htmlAttrs: { lang: '' } });\n</script>\n<template><slot /></template>\n",
      },
      nuxt,
    );
    expect(hits).toEqual([
      'page-language/html-lang-empty layouts/default.vue:2',
      'page-language/html-lang-invalid nuxt.config.ts:4',
    ]);
    expect(messages[1]?.message).toBe(
      'htmlAttrs in nuxt.config.ts has lang="en_GB", which is not a valid language tag. Suggested: lang="en-GB".',
    );
    const findings = toFindings(messages);
    for (const f of findings) expect(f.tier).toBe('likely');
    expect(findings.find((f) => f.ruleId.endsWith('invalid'))?.fix).toBe(
      'Replace lang="en_GB" in htmlAttrs with lang="en-GB".',
    );
  });

  it('reports a Nuxt app that sets lang nowhere, at defineNuxtConfig', async () => {
    const { hits, messages } = await run(
      {
        'nuxt.config.ts': config("title: 'Docs',"),
        'app.vue':
          "<script setup>\nuseHead({ title: 'Docs' });\n</script>\n<template><NuxtPage /></template>\n",
      },
      nuxt,
    );
    expect(hits).toEqual(['page-language/html-lang-missing nuxt.config.ts:1']);
    expect(messages[0]?.message).toBe(nuxtMissingMessage('nuxt.config.ts'));
    const [finding] = toFindings(messages);
    expect(finding?.tier).toBe('likely');
    expect(finding?.fix).toContain("htmlAttrs: { lang: 'en' }");
  });

  it('stays quiet when a module, <Html lang>, useLocaleHead or app.html may set lang', async () => {
    const base = { 'app.vue': '<template><NuxtPage /></template>\n' };
    const quiet = async (files: Record<string, string>) => (await run(files, nuxt)).hits;
    expect(
      await quiet({
        ...base,
        'nuxt.config.ts':
          "export default defineNuxtConfig({ modules: ['@nuxtjs/i18n'], i18n: { defaultLocale: 'en' } });\n",
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'nuxt.config.ts': config("title: 'Docs',"),
        'app.vue': '<template><Html lang="en"><Body><NuxtPage /></Body></Html></template>\n',
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'nuxt.config.ts': config("title: 'Docs',"),
        'app.vue':
          '<script setup>\nconst head = useLocaleHead();\n</script>\n<template><NuxtPage /></template>\n',
      }),
    ).toEqual([]);
    expect(
      await quiet({
        ...base,
        'nuxt.config.ts': config("title: 'Docs',"),
        'app.html': '<!DOCTYPE html>\n<html {{ HTML_ATTRS }}>\n</html>\n',
      }),
    ).toEqual([]);
    expect(
      await quiet({ ...base, 'nuxt.config.ts': config("htmlAttrs: { lang: 'en' },") }),
    ).toEqual([]);
  });

  it('asks about a literal htmlAttrs.lang in a Nuxt app set up for several languages', async () => {
    const { hits, messages } = await run(
      {
        'nuxt.config.ts':
          "export default defineNuxtConfig({\n  modules: ['@nuxtjs/i18n'],\n  app: { head: { htmlAttrs: { lang: 'en' } } },\n  i18n: { locales: [{ code: 'en' }, { code: 'fr' }], defaultLocale: 'en' },\n});\n",
      },
      { '.': ['nuxt', '@nuxtjs/i18n'] },
    );
    expect(hits).toEqual(['page-language/html-lang-hard-coded nuxt.config.ts:3']);
    const [finding] = toFindings(messages);
    expect(finding?.fix).toContain('useLocaleHead()');
  });
});

describe('html-lang-hard-coded: SvelteKit and Astro', () => {
  const appHtml = (lang: string) =>
    `<!doctype html>\n<html ${lang}>\n  <head>%sveltekit.head%</head>\n  <body>%sveltekit.body%</body>\n</html>\n`;
  const kit = { '.': ['@sveltejs/kit', 'svelte', '@inlang/paraglide-js'] };
  const messages = { 'messages/en.json': '{}', 'messages/de.json': '{}', 'messages/fr.json': '{}' };

  it("asks about a fixed lang in SvelteKit's src/app.html when the app has several locales", async () => {
    const result = await run({ 'src/app.html': appHtml('lang="en"'), ...messages }, kit);
    expect(result.hits).toEqual(['page-language/html-lang-hard-coded src/app.html:2']);
    expect(result.messages[0]?.message).toBe(
      '<html> has lang="en" written in, but the app is set up for 3 languages (de, en, fr) in messages/. SvelteKit serves src/app.html for every locale.',
    );
    const [finding] = toFindings(result.messages);
    expect(finding?.fix).toContain('transformPageChunk');
    expect(finding?.tier).toBe('needs-review');
  });

  it('stays quiet when app.html has a placeholder or a hook rewrites lang', async () => {
    expect(
      (await run({ 'src/app.html': appHtml('lang="%lang%"'), ...messages }, kit)).hits,
    ).toEqual([]);
    expect(
      (
        await run(
          {
            'src/app.html': appHtml('lang="en"'),
            'src/hooks.server.ts':
              'export const handle = ({ event, resolve }) => resolve(event, { transformPageChunk: ({ html }) => html.replace(\'lang="en"\', `lang="${event.locals.lang}"`) });\n',
            ...messages,
          },
          kit,
        )
      ).hits,
    ).toEqual([]);
    expect(
      (
        await run(
          {
            'src/app.html': appHtml('lang="en"'),
            'src/routes/+layout.svelte':
              '<script>\n  $effect(() => { document.documentElement.lang = locale; });\n</script>\n<slot />\n',
            ...messages,
          },
          kit,
        )
      ).hits,
    ).toEqual([]);
  });

  const astroLayout = (lang: string) =>
    `---\nconst { title } = Astro.props;\nconst html = '<html lang="xx">';\n---\n<html ${lang}>\n  <head><title>{title}</title></head>\n  <body><slot /></body>\n</html>\n`;
  const astroConfig =
    "import { defineConfig } from 'astro/config';\nexport default defineConfig({ i18n: { locales: ['en', 'es', 'pt-BR'], defaultLocale: 'en' } });\n";

  it('asks about a fixed lang in an Astro layout when astro.config lists several locales', async () => {
    const result = await run(
      { 'astro.config.mjs': astroConfig, 'src/layouts/Base.astro': astroLayout('lang="en"') },
      { '.': ['astro'] },
    );
    expect(result.hits).toEqual(['page-language/html-lang-hard-coded src/layouts/Base.astro:5']);
    expect(hardCodedFramework(result.messages[0]?.message ?? '')).toBe('astro');
    expect(hardCodedParts(result.messages[0]?.message ?? '').source).toBe('astro.config.mjs');
    const [finding] = toFindings(result.messages);
    expect(finding?.fix).toContain('Astro.currentLocale');
  });

  it('stays quiet when an Astro layout sets lang from the locale', async () => {
    expect(
      (
        await run(
          {
            'astro.config.mjs': astroConfig,
            'src/layouts/Base.astro': astroLayout('lang={Astro.currentLocale}'),
          },
          { '.': ['astro'] },
        )
      ).hits,
    ).toEqual([]);
  });
});

describe('hardCodedParts', () => {
  it('reads back what hardCodedMessage wrote, and drops quotes from the value', () => {
    const msg = hardCodedMessage('htmlAttrs', 'e"n', {
      locales: ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl'],
      source: 'nuxt.config.ts',
    });
    expect(msg).toBe(
      'htmlAttrs has lang="en" written in, but the app is set up for 7 languages (en, de, fr, es, it, pt, …) in nuxt.config.ts.',
    );
    expect(hardCodedParts(msg)).toEqual({
      where: 'htmlAttrs',
      lang: 'en',
      locales: 'en, de, fr, es, it, pt, …',
      source: 'nuxt.config.ts',
    });
    expect(hardCodedParts('something else')).toEqual({});
  });

  it('stays fast on a long adversarial message', () => {
    const long = ` has lang="${'"'.repeat(50_000)}${' languages ('.repeat(10_000)}`;
    const start = Date.now();
    hardCodedParts(long);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
