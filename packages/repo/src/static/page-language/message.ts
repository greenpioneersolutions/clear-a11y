import { posix } from 'node:path';
import { distinctLanguages, type LangSetting, type LocaleList } from './locales.js';

/** Lint rule id of the hard-coded check; findings use `repo/page-language/html-lang-hard-coded`. */
export const HARD_CODED_RULE = 'page-language/html-lang-hard-coded';

const MAX_LISTED = 6;

/** "en, de, fr" (at most six, then "…"). */
function listText(tags: readonly string[]): string {
  const shown = tags.slice(0, MAX_LISTED).join(', ');
  return tags.length > MAX_LISTED ? `${shown}, …` : shown;
}

/**
 * The lint message for a hard-coded `lang`:
 * `<html> has lang="en" written in, but the app is set up for 3 languages (en, de, fr) in src/i18n/routing.ts.`
 */
/** Frameworks whose document shell serves every locale, named in the message for the fix. */
export type ShellFramework = 'sveltekit' | 'astro';

const SHELL_NOTE: Record<ShellFramework, string> = {
  sveltekit: 'SvelteKit serves src/app.html for every locale.',
  astro: 'Astro renders this layout for every locale.',
};

export function hardCodedMessage(
  where: LangSetting['where'],
  lang: string,
  list: LocaleList,
  framework?: ShellFramework,
): string {
  const n = distinctLanguages(list.locales).length;
  // Quotes would break the message's own quoting (hardCodedParts reads it back).
  const safe = lang.replace(/"/g, '');
  const note = framework ? ` ${SHELL_NOTE[framework]}` : '';
  return `${where} has lang="${safe}" written in, but the app is set up for ${n} languages (${listText(list.locales)}) in ${list.source}.${note}`;
}

/** The framework a hard-coded message names (`hardCodedMessage`'s last sentence), if any. */
export function hardCodedFramework(message: string): ShellFramework | undefined {
  return (Object.keys(SHELL_NOTE) as ShellFramework[]).find((f) => message.endsWith(SHELL_NOTE[f]));
}

/** Reads the parts back out of a `hardCodedMessage`. */
export function hardCodedParts(message: string): {
  where?: string;
  lang?: string;
  locales?: string;
  source?: string;
} {
  const langAt = message.indexOf(' has lang="');
  if (langAt < 0) return {};
  const start = langAt + ' has lang="'.length;
  const end = message.indexOf('" written in', start);
  if (end < 0) return {};
  const open = message.indexOf(' languages (', end);
  const close = open < 0 ? -1 : message.indexOf(') in ', open);
  // The source ends at the first sentence end: a framework note may follow it.
  const sourceStart = close + ') in '.length;
  const stop = close < 0 ? -1 : message.indexOf('. ', sourceStart);
  const sourceEnd = stop >= 0 ? stop : message.endsWith('.') ? message.length - 1 : message.length;
  return {
    where: message.slice(0, langAt),
    lang: message.slice(start, end),
    ...(open >= 0 && close >= 0
      ? {
          locales: message.slice(open + ' languages ('.length, close),
          source: message.slice(sourceStart, sourceEnd),
        }
      : {}),
  };
}

/** The message for a Nuxt app that sets no `lang` anywhere. */
export function nuxtMissingMessage(configFile: string): string {
  return `${posix.basename(configFile)} sets no lang in app.head.htmlAttrs, and no useHead call in this app sets one, so the page's language is not set.`;
}
