// Correct pattern: <html lang> follows the active locale whenever it changes.
import { watch } from 'vue';
import { createI18n } from 'vue-i18n';
import en from './locales/en.json';
import es from './locales/es.json';

export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en, es } });

watch(
  i18n.global.locale,
  (locale) => {
    document.documentElement.lang = locale;
  },
  { immediate: true },
);
