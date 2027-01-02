import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  audioAutoplayNoControlRule,
  detectAudioAutoplayNoControl,
  playedSeconds,
} from '../rules/audio-autoplay-no-control.js';
import { autocompleteConflictRule, detectTokenConflicts } from '../rules/autocomplete-conflict.js';
import {
  autocompleteMissingRule,
  detectAutocompleteMissing,
  formPurposes,
  missingTokenTier,
  tokenNotForwarded,
} from '../rules/autocomplete-missing.js';
import {
  autocompleteWrongPurposeRule,
  detectWrongPurpose,
} from '../rules/autocomplete-wrong-purpose.js';
import {
  detectMediaAlternativeMissing,
  mediaAlternativeMissingRule,
  readTextAroundMedia,
  type TextAroundMedia,
} from '../rules/media-alternative-missing.js';
import {
  detectMediaCaptionsMissing,
  mediaCaptionsMissingRule,
  type MediaInfo,
} from '../rules/media-captions-missing.js';
import { atFinding, quote } from './findings.js';
import {
  comparableTrack,
  findTextGap,
  MAX_REFERENCE_CHARS,
  readWebVtt,
  type ReferenceSource,
  type TextGap,
} from './media-text-coverage.js';

/** Max elements read per check, so huge pages stay fast. */
const MAX_ELEMENTS = 300;
/** Max same-origin tracks and transcripts fetched per page read, and how long each may take. */
const MAX_REFERENCE_FETCHES = 10;
const REFERENCE_TIMEOUT_MS = 3_000;

/** A track or transcript link of one player, as the page gives it (URL resolved, at most 2,000 characters). */
interface RawReference {
  /** A track's `kind` (lower case, default "subtitles"), or "transcript" for a link. */
  source: string;
  url: string;
  /** `srclang` of a track ('' when none or for a link). */
  lang: string;
}

interface RawMedia extends MediaInfo {
  selector: string;
  html: string;
  stopControl: boolean;
  /** Visible or with controls: something the visitor can play (hidden autoplay audio is not). */
  playable: boolean;
  /** Visible text of the blocks just before and after the player. */
  around: TextAroundMedia;
  /**
   * The media fragment (`#t=8,10`, at most `MAX_FRAGMENT_LENGTH` characters after the `#`) of
   * each source the browser may play: `src`, else every `<source>`, else `currentSrc`. '' for a
   * source without one.
   */
  fragments: string[];
  /** The player's `<track src>` children and transcript links next to it (other documents only). */
  references: RawReference[];
  /** Language of the player (`lang` on it or an ancestor), '' when none. */
  mediaLang: string;
}

interface RawField {
  selector: string;
  type: string;
  label: string;
  name: string;
  id: string;
  autocomplete: string | null;
  group: string;
  /** Text of the elements `aria-describedby` points to (the field's hint), at most 500 characters. */
  description: string;
  lang: string;
  options?: string[];
  passwordFields: number;
  html: string;
  /** For a field inside a web component: the component's autocomplete value (one-field components only). */
  hostAutocomplete?: string | null;
  /** For a field inside a web component: the component's selector and tag name. */
  host?: string;
  hostTag?: string;
  /** Identify the field's group and form within this page read ('' when none). */
  groupKey: string;
  formKey: string;
}

/** What a finding records about a gap (bounded: the missing words are page text). */
const gapEvidence = (g: TextGap) => ({
  source: g.source,
  url: g.url,
  coverage: Math.round(g.coverage * 100) / 100,
  referenceWords: g.referenceWords,
  missingWords: g.missingWords.slice(0, 20),
  missingSentence: quote(g.missingSentence, 200),
});

/**
 * For each player whose text next to it is its alternative, the gap (if any) between that text
 * and the player's own words: its captions, subtitles or descriptions tracks (WebVTT), and its
 * linked transcripts. Only same-origin http(s) URLs are fetched (the browser would load the
 * tracks anyway), at most `MAX_REFERENCE_FETCHES` per page, each cut at `MAX_REFERENCE_CHARS`
 * and abandoned after `REFERENCE_TIMEOUT_MS`. Fetched text is untrusted data: only compared.
 */
async function textGaps(
  ctx: PageContext,
  players: Array<{ m: RawMedia }>,
): Promise<Map<RawMedia, TextGap>> {
  const gaps = new Map<RawMedia, TextGap>();
  let origin: string;
  try {
    origin = new URL(ctx.page.url()).origin;
  } catch {
    return gaps;
  }
  const sameOrigin = (u: string) => {
    try {
      const url = new URL(u);
      return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === origin;
    } catch {
      return false;
    }
  };
  const wanted = players.map(({ m }) => ({
    m,
    refs: m.references.filter(
      (r) =>
        sameOrigin(r.url) &&
        (r.source === 'transcript' || comparableTrack(r.source, r.lang, m.mediaLang)),
    ),
  }));
  const urls = [...new Set(wanted.flatMap((w) => w.refs.map((r) => r.url)))].slice(
    0,
    MAX_REFERENCE_FETCHES,
  );
  if (!urls.length) return gaps;
  const fetched = await ctx.page
    .evaluate(
      async ({ urls, maxChars, timeoutMs }) => {
        // [url, what was read, its text]: 'html' (a page's main text), 'text' (text/plain) or
        // 'other' (any other type: a track served without text/vtt); '' when nothing was read.
        type Read = [string, 'html' | 'text' | 'other' | '', string];
        const readOne = async (href: string): Promise<Read> => {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), timeoutMs);
          try {
            const url = new URL(href, document.baseURI);
            if (url.origin !== location.origin) return [href, '', ''];
            const res = await fetch(url.href, {
              mode: 'same-origin',
              credentials: 'same-origin',
              signal: ctrl.signal,
            });
            if (!res.ok || !res.body) return [href, '', ''];
            const type = (res.headers.get('content-type') ?? '').toLowerCase();
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let text = '';
            while (text.length < maxChars) {
              const { done, value } = await reader.read();
              if (done) break;
              text += decoder.decode(value, { stream: true });
            }
            await reader.cancel().catch(() => undefined);
            text = text.slice(0, maxChars);
            if (!type.includes('html'))
              return [href, type.startsWith('text/plain') ? 'text' : 'other', text];
            // A transcript page: the text of its main content, never run (DOMParser runs no scripts).
            const doc = new DOMParser().parseFromString(text, 'text/html');
            const main = doc.querySelector('main, [role=main]') ?? doc.body;
            main
              ?.querySelectorAll(
                'script, style, template, noscript, nav, header, footer, aside, form',
              )
              .forEach((n) => n.remove());
            return [href, 'html', (main?.textContent ?? '').slice(0, maxChars)];
          } catch {
            return [href, '', ''];
          } finally {
            clearTimeout(timer);
          }
        };
        return Promise.all(urls.map(readOne));
      },
      { urls, maxChars: MAX_REFERENCE_CHARS, timeoutMs: REFERENCE_TIMEOUT_MS },
    )
    .catch(() => []);
  const texts = new Map(fetched.map(([url, kind, text]) => [url, { kind, text }]));
  for (const { m, refs } of wanted) {
    const references = refs.flatMap((r) => {
      const body = texts.get(r.url);
      // A track must be WebVTT (`readWebVtt` checks the signature, so an HTML error page served in
      // its place is not compared); a linked transcript is a page's main text or a text file.
      const text = !body
        ? ''
        : r.source === 'transcript'
          ? body.kind === 'html' || body.kind === 'text'
            ? body.text
            : ''
          : body.kind === 'html'
            ? ''
            : readWebVtt(body.text);
      return text ? [{ source: r.source as ReferenceSource, url: r.url, text }] : [];
    });
    const nearby = [...m.around.before, ...m.around.after].join('\n');
    const gap = findTextGap(nearby, references);
    if (gap) gaps.set(m, gap);
  }
  return gaps;
}

/**
 * Media and form-purpose checks that read the page without changing it, so they run in every
 * state: captions and alternatives for <video>/<audio> (1.2.x), autoplaying sound (1.4.2) and
 * autocomplete tokens on personal-data fields, including fields inside open shadow roots, and
 * tokens that contradict each other (1.3.5).
 */
export async function runMediaAndFormChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const findings: Finding[] = [];

  const raw = await ctx.page.evaluate((max: number): RawMedia[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const textOfIds = (ids: string | null) =>
      (ids ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
    const TRANSCRIPT = /\btranscript\b/i;
    const DESCRIBED = /\baudio[- ]?descri(bed|ption)\b|\bdescribed version\b/i;
    const nameOf = (el: Element) =>
      clean(
        `${el.getAttribute('aria-label') ?? ''} ${textOfIds(el.getAttribute('aria-labelledby'))} ${(el as HTMLElement).innerText ?? ''}`,
      );
    // Only the fragment of each source URL leaves the page, bounded (a data: URL can be huge).
    const fragmentsOf = (el: HTMLMediaElement) => {
      const urls = el.hasAttribute('src')
        ? [el.src]
        : Array.from(el.querySelectorAll<HTMLSourceElement>(':scope > source[src]')).map(
            (s) => s.src,
          );
      if (!urls.length && el.currentSrc) urls.push(el.currentSrc);
      return urls.slice(0, 10).map((u) => {
        const i = u.indexOf('#');
        return i < 0 ? '' : u.slice(i, i + 201); // '#' + MAX_FRAGMENT_LENGTH
      });
    };
    const controls = Array.from(
      document.querySelectorAll('button, [role=button], [role=switch], input[type=checkbox]'),
    ).filter((el) => h.isVisible(el));
    // A block a sighted or screen reader user can read. `innerText` of an element that isn't
    // rendered (display: none, here or on an ancestor) is all its text, so check first.
    const rendered = (n: Element) =>
      !n.closest('[aria-hidden=true]') &&
      (typeof n.checkVisibility === 'function'
        ? n.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true })
        : n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden');
    // The text blocks next to the player (2 each side, nearest first), as rendered: hidden text
    // reads as ''. The player's block is its figure, or the wrapper it is the only child of.
    const textAround = (el: Element) => {
      let block: Element = el.closest('figure') ?? el;
      while (
        block.parentElement &&
        block.parentElement !== document.body &&
        block.parentElement.childElementCount === 1
      )
        block = block.parentElement;
      const read = (from: Element | null, step: (e: Element) => Element | null) => {
        const out: string[] = [];
        for (let n = from; n && out.length < 2; n = step(n)) {
          if (n.matches('script, style, template, video, audio')) continue;
          out.push(rendered(n) ? ((n as HTMLElement).innerText ?? '').slice(0, 2_000) : ''); // MAX_BLOCK_TEXT
        }
        return out;
      };
      return {
        before: read(block.previousElementSibling, (e) => e.previousElementSibling),
        after: read(block.nextElementSibling, (e) => e.nextElementSibling),
      };
    };
    return Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'))
      .filter((el) => !el.closest('[aria-hidden=true], [inert]'))
      .filter((el) => h.isVisible(el) || el.autoplay || el.controls)
      .slice(0, max)
      .map((el) => {
        // The player's own block: its figure/section/article, or its parent.
        const scope =
          el.closest('figure, section, article, li, [role=region], [role=group]') ??
          el.parentElement ??
          document.body;
        const nearby = Array.from(
          scope.querySelectorAll('a[href], button, summary, h2, h3, h4, h5, h6, figcaption'),
        ).map(nameOf);
        nearby.push(textOfIds(el.getAttribute('aria-describedby')));
        const media = el as HTMLMediaElement & {
          audioTracks?: { length: number };
          mozHasAudio?: boolean;
          webkitAudioDecodedByteCount?: number;
        };
        const hasAudio =
          (media.audioTracks?.length ?? 0) > 0 ||
          media.mozHasAudio === true ||
          (media.webkitAudioDecodedByteCount ?? 0) > 0;
        // Tracks with a src, and transcript links to another document (not `#transcript`).
        const here = location.href.split('#')[0];
        const references: RawReference[] = [
          ...Array.from(el.querySelectorAll<HTMLTrackElement>(':scope > track[src]'))
            .slice(0, 3)
            .map((t) => ({
              source: (t.getAttribute('kind') ?? 'subtitles').toLowerCase() || 'subtitles',
              url: t.src.slice(0, 2_000),
              lang: t.srclang,
            })),
          ...Array.from(scope.querySelectorAll<HTMLAnchorElement>('a[href]'))
            .filter((a) => TRANSCRIPT.test(nameOf(a)) && a.href.split('#')[0] !== here)
            .slice(0, 2)
            .map((a) => ({ source: 'transcript', url: a.href.slice(0, 2_000), lang: '' })),
        ];
        return {
          selector: h.selector(el),
          html: h.snippet(el),
          references,
          mediaLang: (el.closest('[lang]')?.getAttribute('lang') ?? '').slice(0, 35),
          kind: el.tagName === 'VIDEO' ? ('video' as const) : ('audio' as const),
          // <track> children plus tracks added from script (addTextTrack).
          tracks: [
            ...new Set([
              ...Array.from(el.querySelectorAll('track')).map(
                (t) => (t.getAttribute('kind') ?? 'subtitles').toLowerCase() || 'subtitles',
              ),
              ...Array.from(el.textTracks ?? []).map((t) => t.kind),
            ]),
          ],
          live: el.srcObject instanceof MediaStream || el.duration === Infinity,
          playable: h.isVisible(el) || el.controls,
          around: textAround(el),
          fragments: fragmentsOf(el),
          ...(hasAudio ? { hasAudio: true } : {}),
          muted: el.muted || el.hasAttribute('muted'),
          autoplay: el.autoplay,
          controls: el.controls,
          loop: el.loop,
          duration: Number.isFinite(el.duration) ? el.duration : null,
          transcript: nearby.some((t) => TRANSCRIPT.test(t)),
          audioDescribed: nearby.some((t) => DESCRIBED.test(t)),
          stopControl: controls.some(
            (c) =>
              (el.id && (c.getAttribute('aria-controls') ?? '').split(/\s+/).includes(el.id)) ||
              /\b(pause|stop|mute|unmute|sound|audio|music|volume)\b/i.test(nameOf(c)),
          ),
        };
      });
  }, MAX_ELEMENTS);
  // Text next to the player: a labelled media alternative for text, or a transcript in place.
  // When that text is what the media counts on, compare it with the media's own words (a track or
  // a linked transcript on the page's origin): text that leaves much out no longer counts.
  const read = raw.map((m) => ({ m, text: readTextAroundMedia(m.around) }));
  const gaps = await textGaps(
    ctx,
    read.filter(({ text }) => text.alternativeForText || text.described),
  );
  const media = read.map(({ m, text }) => {
    const gap = gaps.get(m);
    return {
      ...m,
      transcript: m.transcript || (text.described && !gap),
      ...(text.alternativeForText && !gap ? { alternativeForText: true } : {}),
      ...(gap ? { textGap: gap } : {}),
      // A media fragment that plays only part of the media (`#t=8,10`).
      playedLength: playedSeconds(m.fragments, m.duration),
    };
  });

  for (const m of media) {
    const what = m.kind === 'video' ? 'video' : 'audio';
    const captions = m.playable ? detectMediaCaptionsMissing(m) : undefined;
    if (captions) {
      findings.push(
        atFinding(ctx, mediaCaptionsMissingRule, {
          selector: m.selector,
          role: m.kind,
          tier: captions.tier,
          wcag: captions.wcag,
          confidence: captions.tier === 'likely' ? 0.75 : 0.5,
          message: `This ${m.live ? 'live ' : ''}video has no captions track${m.tracks.length ? ` (only ${m.tracks.join(', ')})` : ''}. If it has speech or meaningful sound, Deaf and hard of hearing people miss it.`,
          question:
            'Does this video have accurate captions for all speech and meaningful sounds (a captions track, open captions in the picture, or captions in the live stream), or no audio at all?',
          evidence: {
            html: m.html,
            data: {
              tracks: m.tracks,
              transcript: m.transcript,
              ...(m.textGap ? { textGap: gapEvidence(m.textGap) } : {}),
            },
          },
        }),
      );
    }
    const alternative = m.playable ? detectMediaAlternativeMissing(m) : undefined;
    if (alternative) {
      findings.push(
        atFinding(ctx, mediaAlternativeMissingRule, {
          selector: m.selector,
          role: m.kind,
          wcag: alternative.wcag,
          ...(alternative.tier ? { tier: alternative.tier } : {}),
          confidence: alternative.tier === 'likely' ? 0.7 : 0.5,
          message: m.textGap
            ? `The text next to this ${what} is offered as its alternative, but it leaves out ${m.textGap.missingWords.length} of the ${m.textGap.referenceWords} distinct words in the ${what}'s ${m.textGap.source === 'transcript' ? 'linked transcript' : `${m.textGap.source} track`}. People who rely on the text miss what it leaves out.`
            : m.kind === 'audio'
              ? 'This audio has no transcript next to it, so Deaf and hard of hearing people cannot get its content.'
              : m.transcript
                ? 'This video has a transcript but no audio description, so blind people may miss what is only shown on screen.'
                : 'This video has no audio description and no transcript next to it, so blind people may miss what is only shown on screen.',
          question: alternative.question,
          evidence: {
            html: m.html,
            data: {
              tracks: m.tracks,
              transcript: m.transcript,
              audioDescribed: m.audioDescribed,
              ...(m.textGap ? { textGap: gapEvidence(m.textGap) } : {}),
            },
          },
        }),
      );
    }
    if (detectAudioAutoplayNoControl(m)) {
      findings.push(
        atFinding(ctx, audioAutoplayNoControlRule, {
          selector: m.selector,
          role: m.kind,
          confidence: m.duration === null ? 0.7 : 0.85,
          message: `This ${what} starts playing sound by itself${m.loop ? ' on a loop' : ''}, with no controls and no pause, stop or mute button on the page. Screen reader users cannot hear their screen reader over it.`,
          evidence: {
            html: m.html,
            data: {
              autoplay: true,
              muted: false,
              loop: m.loop,
              duration: m.duration,
              ...(m.playedLength !== null ? { playedLength: m.playedLength } : {}),
            },
          },
        }),
      );
    }
  }

  const fields = await ctx.page.evaluate((max: number): RawField[] => {
    const h = window.__clearA11y!;
    const FIELD =
      'input:not([type]), input[type=text], input[type=email], input[type=tel], input[type=url], input[type=date], input[type=password], input[type=number], input[type=month], select, textarea';
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const rootOf = (el: Element): Document | ShadowRoot => {
      const root = el.getRootNode();
      return root instanceof ShadowRoot ? root : document;
    };
    // `closest` that carries on from a shadow root's host, so a field inside a web component is
    // still inside the page's fieldset, form, search landmark or `lang`.
    const closestDeep = (el: Element, sel: string): Element | null => {
      for (let n: Element | null = el; n;) {
        const hit = n.closest(sel);
        if (hit) return hit;
        const root = n.getRootNode();
        n = root instanceof ShadowRoot ? root.host : null;
      }
      return null;
    };
    const parentDeep = (el: Element): Element | null => {
      if (el.parentElement) return el.parentElement;
      const root = el.getRootNode();
      return root instanceof ShadowRoot ? root.host : null;
    };
    // Text as drawn: a <slot> shows the light-DOM content assigned to it, not its own children.
    const textOf = (n: Node | null | undefined): string => {
      if (!n) return '';
      if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? '';
      if (n instanceof HTMLSlotElement) {
        const assigned = n.assignedNodes({ flatten: true });
        return (assigned.length ? assigned : Array.from(n.childNodes)).map(textOf).join('');
      }
      if (n instanceof Element && n.matches('script, style, template')) return '';
      return Array.from(n.childNodes).map(textOf).join('');
    };
    // ids resolve in the element's own tree (document or shadow root).
    const textOfIds = (el: Element, ids: string | null) =>
      (ids ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => textOf(rootOf(el).getElementById(id)))
        .join(' ');

    // Fields in the document and in every open shadow root (web components). Closed roots, and
    // the browser's own (an <input>'s parts), are not reachable from the page.
    const all: HTMLInputElement[] = [];
    const walk = (root: Document | ShadowRoot) => {
      all.push(...Array.from(root.querySelectorAll<HTMLInputElement>(FIELD)));
      for (const el of Array.from(root.querySelectorAll('*')))
        if (el.shadowRoot && !h.inUserAgentShadow(el)) walk(el.shadowRoot);
    };
    walk(document);

    const ids = new Map<Element, number>();
    const keyOf = (el: Element | null) => {
      if (!el) return '';
      if (!ids.has(el)) ids.set(el, ids.size + 1);
      return String(ids.get(el));
    };
    // The field's group: its fieldset, or a role=group, crossing out of web components.
    const groupElOf = (el: Element) => {
      const parent = parentDeep(el);
      return parent ? closestDeep(parent, 'fieldset, [role=group], [role=radiogroup]') : null;
    };
    const groupName = (group: Element | null) => {
      if (!group) return '';
      const legend = group.tagName === 'FIELDSET' ? group.querySelector(':scope > legend') : null;
      return clean(
        textOf(legend) ||
          textOfIds(group, group.getAttribute('aria-labelledby')) ||
          group.getAttribute('aria-label'),
      );
    };
    const ownLabel = (el: HTMLInputElement) =>
      clean(
        Array.from(el.labels ?? [])
          .map(textOf)
          .join(' ') ||
          textOfIds(el, el.getAttribute('aria-labelledby')) ||
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('title'),
      );
    // The label a web component gives itself, for an inner field that has none of its own.
    const hostLabel = (host: Element) => {
      const byFor = host.id
        ? Array.from(rootOf(host).querySelectorAll('label[for]')).filter(
            (l) => l.getAttribute('for') === host.id,
          )
        : [];
      return clean(
        byFor.map(textOf).join(' ') ||
          textOfIds(host, host.getAttribute('aria-labelledby')) ||
          host.getAttribute('aria-label') ||
          host.getAttribute('label') ||
          textOf(host.closest('label')),
      );
    };

    return all
      .filter(
        (el) =>
          h.isVisible(el) &&
          !el.disabled &&
          !el.readOnly &&
          // One box of a split code or a partial-password prompt holds one character, not the
          // user's data: 1.3.5 doesn't apply (at/partial-password and at/split-code-paste do).
          !(el instanceof HTMLInputElement && el.maxLength === 1) &&
          !closestDeep(el, '[aria-hidden=true], [inert], [role=search], search') &&
          // Custom comboboxes turn browser autofill off on purpose: it would fight their own popup.
          el.getAttribute('role') !== 'combobox' &&
          !el.hasAttribute('aria-autocomplete'),
      )
      .slice(0, max)
      .map((el) => {
        const root = el.getRootNode();
        const host = root instanceof ShadowRoot ? root.host : null;
        // A token on the component reaches its field only when the component has one field.
        const single = root instanceof ShadowRoot && root.querySelectorAll(FIELD).length === 1;
        const group = groupElOf(el);
        const form = el.form ?? closestDeep(el, 'form');
        const passwords = el.form
          ? el.form.querySelectorAll('input[type=password]').length
          : all.filter((f) => f.getAttribute('type')?.toLowerCase() === 'password').length;
        return {
          selector: h.deepSelector(el),
          type:
            el.tagName === 'INPUT'
              ? (el.getAttribute('type') ?? 'text').toLowerCase()
              : el.tagName.toLowerCase(),
          label: ownLabel(el) || (host ? hostLabel(host) : ''),
          name: el.getAttribute('name') ?? '',
          id: el.id,
          autocomplete:
            el.getAttribute('autocomplete') ?? el.form?.getAttribute('autocomplete') ?? null,
          ...(host && single ? { hostAutocomplete: host.getAttribute('autocomplete') } : {}),
          ...(host ? { host: h.deepSelector(host), hostTag: host.localName } : {}),
          group: groupName(group),
          description: clean(textOfIds(el, el.getAttribute('aria-describedby'))).slice(0, 500),
          groupKey: keyOf(group),
          formKey: keyOf(form),
          lang: closestDeep(el, '[lang]')?.getAttribute('lang') ?? '',
          ...(el instanceof HTMLSelectElement
            ? { options: Array.from(el.options, (o) => o.text.trim()).slice(0, 30) }
            : {}),
          passwordFields: el.getAttribute('type')?.toLowerCase() === 'password' ? passwords : 0,
          html: h.snippet(el),
        };
      });
  }, MAX_ELEMENTS);

  // The token each field was already reported for, so the conflict check doesn't say it twice.
  const reported = new Map<string, string>();
  // What the other fields in each form ask: a card expiry needs card fields beside it, and a lone
  // "Country" picks something rather than asking for an address.
  const purposes = formPurposes(fields);
  for (const [i, raw] of fields.entries()) {
    const f = { ...raw, formPurposes: purposes[i] ?? [] };
    const what = f.label ? quote(f.label) : f.selector;
    const wrong = detectWrongPurpose(f);
    if (wrong) {
      reported.set(f.selector, wrong.expected);
      findings.push(
        atFinding(ctx, autocompleteWrongPurposeRule, {
          selector: f.selector,
          ...(f.label ? { name: f.label } : {}),
          tier: wrong.tier,
          confidence: wrong.tier === 'likely' ? 0.75 : 0.5,
          message: `The field ${what} asks for ${wrong.expected} but has autocomplete="${f.autocomplete}", which names ${wrong.found}.${wrong.reason ? ` ${wrong.reason}` : ''} Browsers fill in the wrong data and tools add the wrong icon.`,
          fix: `Use autocomplete="${wrong.expected}" (keep any "shipping", "billing", "home" or "work" prefix that applies).`,
          ...(wrong.tier === 'needs-review'
            ? {
                question: `Its autocomplete token names ${wrong.found}. Does this field ask for the user's ${wrong.expected}, not their ${wrong.found}?`,
              }
            : {}),
          evidence: {
            html: f.html,
            data: {
              expected: wrong.expected,
              found: wrong.found,
              autocomplete: f.autocomplete,
              from: wrong.source,
              ...(wrong.reason && f.description ? { hint: f.description } : {}),
              ...(f.group ? { group: f.group } : {}),
              ...(f.lang ? { lang: f.lang } : {}),
              ...(f.host ? { host: f.host } : {}),
            },
          },
        }),
      );
      continue;
    }
    const token = detectAutocompleteMissing(f);
    if (!token) continue;
    reported.set(f.selector, token);
    const tier = missingTokenTier(f.autocomplete, f.hostAutocomplete ?? null);
    const notForwarded = tokenNotForwarded(f);
    const has =
      f.autocomplete === null
        ? 'has no autocomplete attribute'
        : `has autocomplete="${f.autocomplete}"`;
    findings.push(
      atFinding(ctx, autocompleteMissingRule, {
        selector: f.selector,
        ...(f.label ? { name: f.label } : {}),
        tier,
        confidence: tier === 'likely' ? 0.7 : 0.5,
        message: notForwarded
          ? `The field ${what} is inside the <${f.hostTag}> web component, which has autocomplete="${f.hostAutocomplete}", but the field itself ${has}. The browser fills only the inner field, so the token on the component identifies nothing.`
          : tier === 'likely'
            ? `The field ${what} asks for personal data (${token}) but ${has}, so browsers and assistive tools cannot fill it in or identify its purpose.`
            : `The field ${what} seems to ask for the user's own ${token} but turns autofill off with autocomplete="off", so its purpose is not identified in code.`,
        ...(tier === 'needs-review'
          ? {
              question: `Does this field collect the user's own ${token}, with no good reason to turn autofill off (as there is for one-time codes or fields about someone else)? If so, it needs autocomplete="${token}" instead of "off".`,
            }
          : {}),
        fix: notForwarded
          ? `Put autocomplete="${token}" on the field inside the component's shadow root (for example, copy the component's autocomplete attribute to its inner <${f.type === 'select' || f.type === 'textarea' ? f.type : 'input'}>).`
          : `Add autocomplete="${token}".`,
        evidence: {
          html: f.html,
          data: {
            expected: token,
            autocomplete: f.autocomplete,
            ...(f.group ? { group: f.group } : {}),
            ...(f.lang ? { lang: f.lang } : {}),
            ...(f.host ? { host: f.host } : {}),
            ...(f.hostAutocomplete != null ? { hostAutocomplete: f.hostAutocomplete } : {}),
          },
        },
      }),
    );
  }

  const conflicts = detectTokenConflicts(
    fields.map((f) => {
      const expected = reported.get(f.selector);
      return {
        selector: f.selector,
        label: f.label,
        autocomplete: f.autocomplete,
        form: f.formKey,
        group: f.groupKey,
        groupName: f.group,
        ...(expected ? { expected } : {}),
      };
    }),
  );
  const byField = new Map(fields.map((f) => [f.selector, f]));
  for (const c of conflicts) {
    // A field already reported by the checks above gets one finding, not two.
    if (reported.has(c.selector)) continue;
    const f = byField.get(c.selector);
    if (!f) continue;
    const what = f.label ? quote(f.label) : f.selector;
    const message =
      c.kind === 'mixed-sections'
        ? `The field ${what} has autocomplete="${c.found}", but the other fields in its group${f.group ? ` ${quote(f.group)}` : ''} use ${c.expected?.includes('shipping') ? '"shipping"' : '"billing"'}. Autofill puts one address into the other's fields.`
        : c.kind === 'duplicate-purpose'
          ? `The field ${what} has autocomplete="${c.found}", the same token as another field in its form, so autofill puts the same value in both.`
          : c.whole
            ? `The field ${what} has the whole autocomplete="${c.found}" next to fields with its parts, so autofill puts the whole value into one part.`
            : `The field ${what} has autocomplete="${c.found}", one part of a split field, but ${c.expected ? `no field in its ${f.group ? 'group' : 'form'} has ${c.expected}` : 'the other parts have no tokens'}. Autofill fills one part and leaves the rest.`;
    const fix =
      c.kind === 'mixed-sections'
        ? `Use autocomplete="${c.expected}" so the whole group is one address.`
        : c.kind === 'duplicate-purpose'
          ? 'If the fields ask for different things, give each its own token, or tell them apart with section-*, "home", "work" or "mobile".'
          : c.expected
            ? `Give the missing part autocomplete="${c.expected}".`
            : 'Give each part of the split field its own part token.';
    findings.push(
      atFinding(ctx, autocompleteConflictRule, {
        selector: c.selector,
        ...(f.label ? { name: f.label } : {}),
        tier: c.tier,
        confidence: c.tier === 'likely' ? 0.7 : 0.5,
        message,
        fix,
        ...(c.tier === 'needs-review'
          ? {
              question:
                c.kind === 'duplicate-purpose'
                  ? `Do these fields ask for the same ${c.found.split(/\s+/).pop()}? If not, one of them has a token that names the wrong purpose.`
                  : `Is one of the other fields in this form the ${c.expected ?? 'missing part'}? If so, it needs ${c.expected ? `autocomplete="${c.expected}"` : 'its part token'}.`,
            }
          : {}),
        evidence: {
          html: f.html,
          data: {
            conflict: c.kind,
            found: c.found,
            ...(c.expected ? { expected: c.expected } : {}),
            related: c.related,
            ...(f.group ? { group: f.group } : {}),
          },
        },
      }),
    );
  }
  return findings;
}
