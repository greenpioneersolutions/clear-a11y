export default defineNuxtConfig({
  // Barrier: no htmlAttrs.lang here and no useHead that sets one, so <html> has no lang.
  app: {
    head: {
      title: 'Sample docs',
    },
  },
});
