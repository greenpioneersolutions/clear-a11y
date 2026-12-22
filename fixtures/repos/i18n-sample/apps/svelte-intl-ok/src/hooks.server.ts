// Correct pattern: app.html has a %lang% placeholder, filled in with the request's locale.
import type { Handle } from '@sveltejs/kit';

const LOCALES = ['en', 'de', 'fr'];

export const handle: Handle = ({ event, resolve }) => {
  const first = event.url.pathname.split('/')[1] ?? '';
  const locale = LOCALES.includes(first) ? first : 'en';
  return resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%lang%', locale),
  });
};
