import { parseSource } from '../page-title/ast.js';
import {
  distinctLanguages,
  langSettingsIn,
  localeListsFromPaths,
  localeListsIn,
  setsLangAtRuntime,
} from './locales.js';

const lists = (file: string, code: string) => {
  const ast = parseSource(file, code);
  if (!ast) throw new Error(`did not parse: ${file}`);
  return localeListsIn(ast, file).map((l) => l.locales.join(','));
};

const settings = (file: string, code: string) => {
  const ast = parseSource(file, code);
  if (!ast) throw new Error(`did not parse: ${file}`);
  return langSettingsIn(ast, code).map((s) => `${s.where} ${s.value ?? '(computed)'} @${s.line}`);
};

describe('distinctLanguages', () => {
  it('counts regional variants of one language once', () => {
    expect(distinctLanguages(['en-US', 'en-GB', 'en'])).toEqual(['en']);
    expect(distinctLanguages(['en-US', 'fr', 'nl-NL'])).toEqual(['en', 'fr', 'nl']);
    expect(distinctLanguages(['pt_BR', 'pt-PT', 'es'])).toEqual(['pt', 'es']);
  });
});

describe('localeListsIn', () => {
  it('reads Next.js i18n.locales in next.config', () => {
    expect(
      lists(
        'next.config.js',
        "module.exports = { i18n: { locales: ['en-US', 'fr', 'nl-NL'], defaultLocale: 'en-US' } };",
      ),
    ).toEqual(['en-US,fr,nl-NL']);
  });

  it('reads next-intl defineRouting, with a shorthand constant written as const', () => {
    expect(
      lists(
        'src/i18n/routing.ts',
        "import { defineRouting } from 'next-intl/routing';\nconst locales = ['en', 'de', 'fr'] as const;\nexport const routing = defineRouting({ locales, defaultLocale: 'en' });",
      ),
    ).toContain('en,de,fr');
  });

  it('reads Nuxt i18n locale objects, i18next supportedLngs and Transloco availableLangs', () => {
    expect(
      lists(
        'nuxt.config.ts',
        "export default defineNuxtConfig({ i18n: { locales: [{ code: 'en', file: 'en.json' }, { code: 'fr', file: 'fr.json' }] } });",
      ),
    ).toEqual(['en,fr']);
    expect(
      lists('src/i18n.ts', "i18n.init({ supportedLngs: ['en', 'es'], fallbackLng: 'en' });"),
    ).toEqual(['en,es']);
    expect(
      lists(
        'src/app/transloco.ts',
        "provideTransloco({ config: { availableLangs: ['en', 'he'] } });",
      ),
    ).toEqual(['en,he']);
  });

  it("reads ngx-translate's addLangs and the message keys of vue-i18n's createI18n", () => {
    expect(lists('src/app/app.ts', "translate.addLangs(['en', 'pl']);")).toEqual(['en,pl']);
    expect(
      lists(
        'src/i18n.ts',
        "import en from './locales/en.json';\nimport ja from './locales/ja.json';\nexport const i18n = createI18n({ locale: 'en', messages: { en, ja } });",
      ),
    ).toEqual(['en,ja']);
  });

  it('ignores lists of one language, of regional variants only, and of things that are not tags', () => {
    expect(lists('next.config.js', "module.exports = { i18n: { locales: ['en'] } };")).toEqual([]);
    expect(lists('a.ts', "const locales = ['en-US', 'en-GB'];")).toEqual([]);
    expect(lists('a.ts', 'const locales = [enUS, de];')).toEqual([]);
    expect(lists('a.ts', "const locales = ['english', 'german'];")).toEqual([]);
    expect(lists('a.ts', "const colors = ['en', 'de'];")).toEqual([]);
  });
});

describe('localeListsFromPaths', () => {
  it('finds one message file or folder per locale', () => {
    expect(
      localeListsFromPaths([
        'apps/web/src/lang/en.json',
        'apps/web/src/lang/ja.json',
        'apps/web/src/lang/index.ts',
        'apps/web/public/locales/en/common.json',
        'apps/web/public/locales/de/common.json',
        'apps/web/public/locales/de/home.json',
      ]),
    ).toEqual([
      { locales: ['en', 'ja'], source: 'apps/web/src/lang/' },
      { locales: ['de', 'en'], source: 'apps/web/public/locales/' },
    ]);
  });

  it('needs two languages, a locale folder name and a message file extension', () => {
    expect(localeListsFromPaths(['messages/en.json'])).toEqual([]);
    expect(localeListsFromPaths(['messages/en-US.json', 'messages/en-GB.json'])).toEqual([]);
    expect(localeListsFromPaths(['src/data/en.json', 'src/data/de.json'])).toEqual([]);
    expect(localeListsFromPaths(['messages/en.png', 'messages/de.png'])).toEqual([]);
  });
});

describe('langSettingsIn', () => {
  it('reads literal and computed lang on JSX <html>', () => {
    expect(
      settings(
        'app/layout.tsx',
        'export default function L({ children }) {\n  return <html lang="en"><body>{children}</body></html>;\n}',
      ),
    ).toEqual(['<html> en @2']);
    expect(
      settings(
        'app/[locale]/layout.tsx',
        'export default function L({ children, params }) {\n  return <html lang={params.locale}><body>{children}</body></html>;\n}',
      ),
    ).toEqual(['<html> (computed) @2']);
    expect(settings('a.tsx', "const x = <html lang={'de'}><body /></html>;")).toEqual([
      '<html> de @1',
    ]);
  });

  it("reads <Html> only when it is next/document's, and counts spread props as computed", () => {
    expect(
      settings(
        'pages/_document.tsx',
        'import { Html } from \'next/document\';\nexport default () => <Html lang="en"><body /></Html>;',
      ),
    ).toEqual(['<Html> en @2']);
    expect(
      settings(
        'emails/Welcome.tsx',
        'import { Html } from \'@react-email/components\';\nexport default () => <Html lang="en"><body /></Html>;',
      ),
    ).toEqual([]);
    expect(settings('a.tsx', 'const x = <html {...attrs}><body /></html>;')).toEqual([
      '<html> (computed) @1',
    ]);
    expect(settings('a.tsx', 'const x = <html><body /></html>;')).toEqual([]);
  });

  it('reads htmlAttrs.lang in nuxt.config and useHead', () => {
    expect(
      settings(
        'nuxt.config.ts',
        "export default defineNuxtConfig({\n  app: {\n    head: {\n      htmlAttrs: { lang: 'en_GB' },\n    },\n  },\n});",
      ),
    ).toEqual(['htmlAttrs en_GB @4']);
    expect(
      settings(
        'app.vue',
        '<script setup lang="ts">\nconst { locale } = useI18n();\nuseHead({ htmlAttrs: { lang: locale } });\n</script>\n<template><NuxtPage /></template>',
      ),
    ).toEqual(['htmlAttrs (computed) @3']);
    expect(settings('a.ts', "useHead({ htmlAttrs: { class: 'dark' } });")).toEqual([]);
    expect(settings('a.ts', 'useHead({ htmlAttrs: attrs });')).toEqual(['htmlAttrs (computed) @1']);
  });
});

describe('setsLangAtRuntime', () => {
  it('finds code that sets the root element lang while the app runs', () => {
    expect(setsLangAtRuntime('document.documentElement.lang = lng;')).toBe(true);
    expect(setsLangAtRuntime("document.querySelector('html').setAttribute('lang', l)")).toBe(true);
    expect(setsLangAtRuntime('const head = useLocaleHead();')).toBe(true);
    expect(setsLangAtRuntime('<Helmet htmlAttributes={{ lang }} />')).toBe(true);
    expect(setsLangAtRuntime("const lang = 'en';")).toBe(false);
  });

  it('stays fast on long adversarial input', () => {
    const long = `${'setAttribute('.repeat(20_000)}${'lang'.repeat(20_000)}`;
    const start = Date.now();
    expect(setsLangAtRuntime(long)).toBe(false);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
