// Barrier (with index.html): the app switches between English and Spanish, but nothing updates
// <html lang>, so Spanish text is announced as English.
import { createI18n } from 'vue-i18n';
import en from './locales/en.json';
import es from './locales/es.json';

export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en, es } });
