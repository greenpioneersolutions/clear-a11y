import {
  captchaProvider,
  type CaptchaMode,
  type CaptchaProviderId,
  type RuleMeta,
} from '@clear-a11y/core';

export const captchaProviderRule: RuleMeta = {
  id: 'at/captcha-provider',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'CAPTCHA service widget: check its alternatives',
  description:
    "The page embeds a CAPTCHA service (reCAPTCHA, hCaptcha, Cloudflare Turnstile, Friendly Captcha, AWS WAF, GeeTest or Arkose Labs). Whether people can complete it depends on how the site set it up: an audio or other non-visual option, keyboard and screen reader support, and what happens when an invisible check fails. We never open the challenge or look inside the provider's frame, so a person checks, with the provider's own accessibility documentation. One question per provider per page; the same widget on other pages shares one instance key, so it is judged once.",
  fix: "Use the provider's accessible options (audio challenge, accessibility cookie or text alternative, as its documentation describes), keep its widget reachable by keyboard, and give people another way to finish if the check fails, such as contacting you. For sign-in, offer a way to sign in that needs no challenge (3.3.8).",
};

export interface ProviderSighting {
  provider: CaptchaProviderId | 'unknown';
  mode: CaptchaMode;
  /** Which signal matched (script, frame, class, field, sitekey). */
  signal: string;
  selector: string;
  /** A widget element the site wrote (container, button, frame), not a script or hidden field. */
  widget: boolean;
  /** Inside a sign-in form. */
  signIn: boolean;
}

export interface ProviderSummary {
  provider: CaptchaProviderId | 'unknown';
  /** `invisible` when any sighting runs without a challenge, else `visible` when any shows one. */
  mode: CaptchaMode;
  /** The element the finding points at: the first widget, else the first sighting. */
  selector: string;
  signals: string[];
  /** A sighting sits in a sign-in form, or the check is invisible on a page with one. */
  signIn: boolean;
}

/**
 * Pure: one summary per provider on the page, from every sighting (script, frame, container,
 * hidden field). `pageHasSignIn` marks an invisible check as part of signing in when the page has
 * a sign-in form, because an invisible check runs on the page's forms, not inside one element.
 */
export function summarizeProviders(
  sightings: readonly ProviderSighting[],
  pageHasSignIn: boolean,
): ProviderSummary[] {
  const byProvider = new Map<string, ProviderSighting[]>();
  for (const s of sightings) byProvider.set(s.provider, [...(byProvider.get(s.provider) ?? []), s]);
  // A provider named by its script or class makes a bare data-sitekey element its own widget.
  const named = [...byProvider.keys()].filter((p) => p !== 'unknown');
  if (named.length && byProvider.has('unknown')) {
    const first = byProvider.get(named[0] as string) as ProviderSighting[];
    first.push(...(byProvider.get('unknown') as ProviderSighting[]));
    byProvider.delete('unknown');
  }
  const out: ProviderSummary[] = [];
  for (const [provider, list] of byProvider) {
    const mode: CaptchaMode = list.some((s) => s.mode === 'invisible')
      ? 'invisible'
      : list.some((s) => s.mode === 'visible')
        ? 'visible'
        : 'unknown';
    const target = list.find((s) => s.widget) ?? (list[0] as ProviderSighting);
    out.push({
      provider: provider as ProviderSummary['provider'],
      mode,
      selector: target.selector,
      signals: [...new Set(list.map((s) => s.signal))],
      signIn: list.some((s) => s.signIn) || (mode === 'invisible' && pageHasSignIn),
    });
  }
  return out;
}

/** The provider's name and accessibility documentation, or generic words for an unknown one. */
export function providerInfo(provider: ProviderSummary['provider']): {
  name: string;
  accessibilityDoc?: string;
  source?: string;
} {
  if (provider === 'unknown') return { name: 'a CAPTCHA service' };
  const p = captchaProvider(provider);
  return { name: p.name, accessibilityDoc: p.accessibilityDoc, source: p.source };
}

/** Pure: the success criteria for a provider's question. 3.3.8 joins 1.1.1 at sign-in. */
export function providerWcag(summary: Pick<ProviderSummary, 'signIn'>): string[] {
  return summary.signIn ? ['1.1.1', '3.3.8'] : ['1.1.1'];
}

/**
 * Pure: the question for one provider, context first and the question last. It cites the
 * provider's accessibility documentation. An invisible (score-based) check asks what happens when
 * it fails; at sign-in it also asks for a way to sign in without it.
 */
export function providerQuestion(summary: ProviderSummary): string {
  const { name, accessibilityDoc } = providerInfo(summary.provider);
  const doc = accessibilityDoc
    ? ` ${name}'s accessibility documentation: ${accessibilityDoc}.`
    : '';
  const where = summary.signIn ? ' on a sign-in form' : '';
  if (summary.mode === 'invisible') {
    const signIn = summary.signIn ? ', or is there another way to sign in' : '';
    return `This page uses ${name}${where} in invisible (score-based) mode, so no challenge shows unless the check fails. We don't open the challenge.${doc} When the check fails, can a keyboard and screen reader user still get through (an audio or other non-visual option${signIn})?`;
  }
  const signIn = summary.signIn ? ', and is there a way to sign in without it' : '';
  return `This page uses ${name}${where}. We don't open the challenge or look inside the provider's frame.${doc} Is this CAPTCHA set up with an audio or other non-visual option, and can a keyboard and screen reader user complete it${signIn}?`;
}
