import {
  MAX_SECTION_CHARS,
  ONE_WORD_MIN_SECTION_WORDS,
  contentWords,
  firstSentence,
  headingSectionOverlap,
  isSectionMismatch,
  stem,
  stemsMatch,
  type SectionOverlap,
} from './heading-overlap.js';
import { ensureToolkit } from './page-toolkit.js';
import { callOnce, cappedIfFull, isDefaultState, quote, takeUpTo, type Judge } from './types.js';

/** Most headings, labels and buttons one page read returns: headings, labels, then buttons. */
export const MAX_ITEMS_READ = 300;

/** Words that describe nothing when they are the whole heading or label (numbering aside). */
const VAGUE = new Set([
  'section',
  'title',
  'heading',
  'header',
  'untitled',
  'label',
  'field',
  'input',
  'text',
  'info',
  'information',
  'details',
  'misc',
  'miscellaneous',
  'other',
  'stuff',
  'more',
  'content',
  'item',
  'value',
  'data',
  'name',
  'click',
  'here',
  'new',
  'test',
  'lorem ipsum',
  'step',
  'tab',
  'part',
  'panel',
  'block',
  'box',
  'group',
  'button',
]);

/** Number words and ordinals that only count ("Step three", "Second section"). */
const NUMBER_WORDS = new Set([
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
]);
const ROMAN = new Set(['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']);

export interface RawHeadingOrLabel {
  selector: string;
  /**
   * `label` covers `<label>` elements and controls named by `aria-label` or `aria-labelledby`
   * (`nameSource` says which). `button` is a button's visible text.
   */
  kind: 'heading' | 'label' | 'legend' | 'button';
  text: string;
  level?: number;
  /** Headings: the first 200 characters of the section. Others: ''. */
  following: string;
  /** Headings: the section's text up to the next heading (read up to `MAX_SECTION_CHARS`). */
  section?: string;
  controlType?: string;
  /** Labels: the control's `name` attribute. */
  fieldName?: string;
  /** Labels: the control's `autocomplete` attribute. */
  autocomplete?: string;
  /** Labels named by ARIA instead of a `<label>` element. */
  nameSource?: 'aria-label' | 'aria-labelledby';
  html: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const isNumbering = (w: string): boolean =>
  /^\d+$/.test(w) ||
  /^\d+(?:st|nd|rd|th)$/.test(w) ||
  NUMBER_WORDS.has(w) ||
  ROMAN.has(w) ||
  (w.length === 1 && w >= 'a' && w <= 'z');

/**
 * The text without leading or trailing numbering, for the vague-word test: "section 2" ->
 * "section", "step 3" -> "step", "2nd tab" -> "tab", "part iv" -> "part". Expects `norm`ed text.
 */
export function withoutNumbering(normalized: string): string {
  const ws = normalized.split(' ').filter(Boolean);
  let start = 0;
  let end = ws.length;
  while (end > start && isNumbering(ws[end - 1]!)) end--;
  while (start < end && isNumbering(ws[start]!)) start++;
  return ws.slice(start, end).join(' ');
}

/** Words of an attribute value, split at punctuation and camelCase: "firstName" -> first, name. */
export function attributeWords(value: string): string[] {
  const out: string[] = [];
  let cur = '';
  let prevLower = false;
  for (const ch of value.slice(0, 120)) {
    const isAlnum = /[\p{L}\p{N}]/u.test(ch);
    const isUpper = ch !== ch.toLowerCase();
    if (!isAlnum || (isUpper && prevLower)) {
      if (cur) out.push(cur);
      cur = '';
    }
    if (isAlnum) cur += ch.toLowerCase();
    prevLower = isAlnum && !isUpper;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * A one-word label whose field's `name` and `autocomplete` share no word with it ("Menu" on
 * `name="fname"`). Only picks candidates for the judge; engine-at's purpose check is the
 * deterministic rule for this.
 */
export function labelAttributesDisagree(item: RawHeadingOrLabel): boolean {
  const topic = contentWords(item.text);
  if (topic.length !== 1) return false;
  const attrs = [
    ...attributeWords(item.fieldName ?? ''),
    ...attributeWords(item.autocomplete ?? ''),
  ].map(stem);
  if (!attrs.length) return false;
  const s = stem(topic[0]!);
  return !attrs.some((a) => stemsMatch(s, a));
}

/** The heading's word overlap with its section (from `section`, else the 200-character excerpt). */
export function overlapOf(item: RawHeadingOrLabel): SectionOverlap {
  return headingSectionOverlap(item.text, item.section ?? item.following);
}

/**
 * Suspicion score: vague words (numbering stripped), numeric text, duplicates on the page,
 * one-word or short text; headings also gain from real content under a one-word heading and from
 * sharing no words with a section of several sentences; one-word labels from field attributes
 * that disagree. Buttons count only vague and numeric text (repeated button names are
 * `voice/ambiguous-name`'s). Score 2 or more is sent to the judge; it never makes a finding.
 */
export function descriptiveScore(
  item: RawHeadingOrLabel,
  all: readonly RawHeadingOrLabel[],
): number {
  const n = norm(item.text);
  if (!n) return 0;
  const core = withoutNumbering(n);
  const vague = core !== '' && VAGUE.has(core) ? 4 : 0;
  const numeric = /^\d+$/.test(n) ? 3 : 0;
  if (item.kind === 'button') return vague + numeric;
  const wordCount = n.split(' ').length;
  const dupes = all.filter((o) => o !== item && o.kind === item.kind && norm(o.text) === n).length;
  let score =
    vague + numeric + (dupes > 0 ? 3 : 0) + (wordCount === 1 ? 1 : 0) + (n.length <= 3 ? 1 : 0);
  if (item.kind === 'heading') {
    const o = overlapOf(item);
    if (wordCount === 1 && o.sectionWords >= ONE_WORD_MIN_SECTION_WORDS) score += 1;
    if (isSectionMismatch(o)) score += 2;
  }
  if (item.kind === 'label' && wordCount === 1 && labelAttributesDisagree(item)) score += 1;
  return score;
}

/** Most suspicious first; ties keep document order. Items with no signal are not sent. */
export function pickDescriptiveCandidates(
  items: readonly RawHeadingOrLabel[],
  limit: number,
  capped?: () => void,
) {
  const suspicious = items
    .map((item, i) => ({ item, i, score: descriptiveScore(item, items) }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score || a.i - b.i);
  return takeUpTo(suspicious, limit, capped).map((x) => x.item);
}

/** What the judge is sent for one item. All of it is page data (delimited and guarded). */
export function descriptiveInput(
  item: RawHeadingOrLabel,
  items: readonly RawHeadingOrLabel[],
  pageTitle: string,
): Record<string, unknown> {
  const heading = item.kind === 'heading';
  const overlap = heading ? overlapOf(item) : undefined;
  return {
    kind: item.kind,
    text: item.text,
    ...(item.level !== undefined ? { level: item.level } : {}),
    ...(heading ? { followingContent: item.following } : {}),
    ...(overlap
      ? {
          sectionFirstSentence: firstSentence(item.section ?? item.following),
          sectionOverlap: {
            score: overlap.score,
            sharedWords: overlap.sharedWords,
            headingContentWords: overlap.headingContentWords,
            sectionSentences: overlap.sectionSentences,
          },
        }
      : {}),
    ...(item.controlType ? { controlType: item.controlType } : {}),
    ...(item.fieldName ? { fieldName: item.fieldName } : {}),
    ...(item.autocomplete ? { autocomplete: item.autocomplete } : {}),
    ...(item.nameSource ? { nameSource: item.nameSource } : {}),
    otherSameKindTexts: items
      .filter((o) => o !== item && o.kind === item.kind)
      .slice(0, 12)
      .map((o) => o.text),
    pageTitle,
  };
}

const partOf = (kind: unknown) =>
  kind === 'heading' ? 'section' : kind === 'button' ? 'action' : 'field';

const overlapOfInput = (input: Record<string, unknown>) =>
  input['sectionOverlap'] as
    { score: number; sharedWords: string[]; headingContentWords: number } | undefined;

/**
 * One sentence citing the word-overlap evidence for a heading, or '' for other kinds. The
 * quoted first sentence is page text: it is cut short and only ever shown to people.
 */
export function overlapNote(input: Record<string, unknown>): string {
  const o = overlapOfInput(input);
  if (!o) return '';
  const first = String(input['sectionFirstSentence'] ?? '');
  const starts = first ? `, which starts ${quote(first)}` : '';
  if (o.headingContentWords === 0) {
    return `The heading has no topic words of its own to match the section below it${starts}.`;
  }
  const n = o.headingContentWords;
  const shared = o.sharedWords.length;
  if (shared === 0) {
    return n === 1
      ? `The heading's one topic word does not appear in the section below it${starts}.`
      : `None of the heading's ${n} topic words appear in the section below it${starts}.`;
  }
  return `${shared} of the heading's ${n} topic word${n === 1 ? '' : 's'} ${shared === 1 ? 'appears' : 'appear'} in the section below it${starts}.`;
}

export const descriptiveJudge: Judge = {
  id: 'descriptive-headings-labels',
  wcag: ['2.4.6'],
  title: 'Heading or label does not describe its topic or purpose',
  promptVersion: 2,
  fix: 'Rewrite the heading or label so it says what the section is about or what to enter ("Delivery address", not "Section 2" or "Info").',
  runsIn: isDefaultState,
  async select(ctx, { limit, capped: report }) {
    const capped = callOnce(report);
    await ensureToolkit(ctx.page);
    const items = await ctx.page.evaluate(
      ({ max, maxSection }: { max: number; maxSection: number }): RawHeadingOrLabel[] => {
        const h = window.__clearA11y!;
        const t = window.__clearA11yAi!;
        const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
        const visible = (el: Element) => h.isVisible(el) && !t.hidden(el);
        const shown = new Map<Element, boolean>();
        const textShown = (el: Element): boolean => {
          let v = shown.get(el);
          if (v === undefined) {
            v = !el.closest('script, style, noscript, template, title, desc') && visible(el);
            shown.set(el, v);
          }
          return v;
        };
        // The heading's section: visible text after it, in document order, up to the next heading.
        const sectionText = (el: Element): string => {
          const walker = document.createTreeWalker(
            document.body,
            NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
          );
          walker.currentNode = el;
          let out = '';
          let visited = 0;
          for (
            let n = walker.nextNode();
            n && out.length < maxSection && visited < 2000;
            n = walker.nextNode(), visited++
          ) {
            if (el.contains(n)) continue;
            if (n instanceof Element) {
              if (n.matches(HEADING)) break;
              continue;
            }
            const parent = n.parentElement;
            if (parent && textShown(parent)) out += ` ${n.textContent ?? ''}`;
          }
          return t.clean(out, maxSection);
        };
        const headings = Array.from(document.querySelectorAll(HEADING))
          .filter(visible)
          .map((el) => {
            const section = sectionText(el);
            return {
              selector: h.selector(el),
              kind: 'heading' as const,
              text: t.clean((el as HTMLElement).innerText, 120),
              level: Number(el.getAttribute('aria-level') ?? el.tagName.slice(1)) || 2,
              following: t.clean(section, 200),
              section,
              html: h.snippet(el),
            };
          });
        const fieldFacts = (control: Element | null | undefined) => ({
          controlType: control
            ? (control.getAttribute('type') ??
              control.getAttribute('role') ??
              control.tagName.toLowerCase())
            : '',
          fieldName: t.clean(control?.getAttribute('name'), 80),
          autocomplete: t.clean(control?.getAttribute('autocomplete'), 80),
        });
        const labels = Array.from(document.querySelectorAll('label, legend'))
          .filter(visible)
          .map((el) => {
            const control =
              el instanceof HTMLLabelElement
                ? el.control
                : el.closest('fieldset')?.querySelector('input, select, textarea');
            return {
              selector: h.selector(el),
              kind: el.matches('legend') ? ('legend' as const) : ('label' as const),
              text: t.clean((el as HTMLElement).innerText, 120),
              following: '',
              ...fieldFacts(control),
              html: h.snippet(el),
            };
          });
        // Controls named by aria-labelledby or aria-label: that name overrides any <label>.
        const ariaNamed = Array.from(
          document.querySelectorAll(
            'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea, [role=textbox], [role=combobox], [role=searchbox], [role=spinbutton], [role=slider], [role=listbox], [role=checkbox], [role=radio], [role=switch]',
          ),
        )
          .filter((el) => el.hasAttribute('aria-labelledby') || el.hasAttribute('aria-label'))
          .filter(visible)
          .filter((el) => {
            // Already read as a <label> or <legend>: don't count the same words twice.
            const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
            const refs = ids.map((id) => document.getElementById(id));
            if (ids.length && refs.every((r) => r?.matches('label, legend'))) return false;
            const own = Array.from((el as HTMLInputElement).labels ?? []).map((l) =>
              t.clean(l.innerText, 120).toLowerCase(),
            );
            return !own.includes(t.clean(t.name(el), 120).toLowerCase());
          })
          .map((el) => {
            const source = el.hasAttribute('aria-labelledby')
              ? ('aria-labelledby' as const)
              : ('aria-label' as const);
            return {
              selector: h.selector(el),
              kind: 'label' as const,
              text: t.clean(t.name(el), 120),
              following: '',
              ...fieldFacts(el),
              nameSource: source,
              html: h.snippet(el),
            };
          })
          .filter((x) => x.text);
        const buttons = Array.from(
          document.querySelectorAll(
            'button, input[type=submit], input[type=button], input[type=reset], [role=button]',
          ),
        )
          .filter(visible)
          .map((el) => ({
            selector: h.selector(el),
            kind: 'button' as const,
            text: t.clean(
              el instanceof HTMLInputElement ? el.value : (el as HTMLElement).innerText,
              120,
            ),
            following: '',
            html: h.snippet(el),
          }))
          .filter((x) => x.text);
        return [...headings, ...labels, ...ariaNamed, ...buttons].slice(0, max);
      },
      { max: MAX_ITEMS_READ, maxSection: MAX_SECTION_CHARS },
    );
    cappedIfFull(items, MAX_ITEMS_READ, capped);
    const pageTitle = items.length ? await ctx.page.title().catch(() => '') : '';
    return pickDescriptiveCandidates(items, limit, capped).map((item) => ({
      selector: item.selector,
      role: item.kind === 'heading' ? 'heading' : item.kind,
      name: item.text,
      html: item.html,
      input: descriptiveInput(item, items, pageTitle),
    }));
  },
  subject: (c) =>
    c.input['kind'] === 'heading'
      ? 'This heading'
      : c.input['kind'] === 'button'
        ? 'This button'
        : 'This label',
  failMessage: (c, v) => {
    const note = overlapNote(c.input);
    return `The ${c.input['kind']} ${quote(c.input['text'])} does not describe its ${partOf(c.input['kind'])}: ${v.reason}${note ? ` ${note}` : ''} People who navigate by headings or labels can't tell the parts of the page apart.`;
  },
  question: (c) => {
    const note = overlapNote(c.input);
    const ask =
      c.input['kind'] === 'button'
        ? `Does the button ${quote(c.input['text'])} describe what it does?`
        : `Does the ${c.input['kind']} ${quote(c.input['text'])} describe the topic or purpose of its ${partOf(c.input['kind'])}?`;
    return note ? `${note} ${ask}` : ask;
  },
};
