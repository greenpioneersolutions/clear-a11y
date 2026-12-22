// Correct pattern: app.vue sets lang from the active locale with useLocaleHead().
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
      { code: 'en', language: 'en-US', file: 'en.json' },
      { code: 'fr', language: 'fr-FR', file: 'fr.json' },
    ],
  },
});
