// Barrier: the shop ships English and French, but every page keeps lang="en".
export default defineNuxtConfig({
  modules: ['@nuxtjs/i18n'],
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Sample shop',
    },
  },
  i18n: {
    defaultLocale: 'en',
    locales: [
      { code: 'en', name: 'English', file: 'en.json' },
      { code: 'fr', name: 'Français', file: 'fr.json' },
    ],
  },
});
