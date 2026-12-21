// Barrier (with public/index.html): messages in English and Japanese, one fixed lang="en".
import { createRoot } from 'react-dom/client';
import { IntlProvider } from 'react-intl';
import { App } from './App';
import en from './lang/en.json';
import ja from './lang/ja.json';

const messages: Record<string, Record<string, string>> = { en, ja };
const locale = navigator.language.startsWith('ja') ? 'ja' : 'en';

createRoot(document.getElementById('root') as HTMLElement).render(
  <IntlProvider locale={locale} messages={messages[locale]}>
    <App />
  </IntlProvider>,
);
