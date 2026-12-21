// Barrier: en_GB is not a language tag (the tag is en-GB).
export default defineNuxtConfig({
  app: {
    head: {
      htmlAttrs: { lang: 'en_GB' },
      title: 'Sample blog',
    },
  },
});
