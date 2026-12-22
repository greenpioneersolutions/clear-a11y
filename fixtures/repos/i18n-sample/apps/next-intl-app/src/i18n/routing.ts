import { defineRouting } from 'next-intl/routing';

// The app ships English, German and French pages under /en, /de and /fr.
export const routing = defineRouting({
  locales: ['en', 'de', 'fr'],
  defaultLocale: 'en',
});
