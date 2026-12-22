import type { PageContext } from '@clear-a11y/browser';
import type { Finding, Tier } from '@clear-a11y/core';
import { announcementOrderRule } from '../rules/announcement-order.js';
import { announcementRedundantRule } from '../rules/announcement-redundant.js';
import { headingOutlineRule } from '../rules/heading-outline.js';
import { landmarkNavigationRule } from '../rules/landmark-navigation.js';
import { readingOrderRule } from '../rules/reading-order.js';
import type { AtConfig } from './config.js';
import { atFinding, quote } from './findings.js';
import { itemBoxesOf } from './order-shots.js';
import { outlineReview } from './outline-review.js';
import {
  duplicateLandmarks,
  findRedundancies,
  findReorderedContainers,
  outlineProblems,
  outlineText,
  parseHeading,
  parseLandmark,
  partsOutOfOrder,
  spokenText,
  type Heading,
  type Landmark,
  type VirtualReading,
} from './spoken.js';
import { orderMeaning } from './order-meaning.js';
import { readWithVirtualScreenReader } from './virtual-reader.js';

/** Where findings from the virtual screen reader come from, in `evidence.data.source`. */
export const VIRTUAL_SOURCE = 'virtual-screen-reader';

/**
 * Every rule `virtualFindings` can produce. These are the only checks that read the virtual
 * reading, so a truncated reading reports `cap` for each of them and not for the whole engine.
 */
export const VIRTUAL_RULE_IDS: readonly string[] = [
  readingOrderRule.id,
  headingOutlineRule.id,
  landmarkNavigationRule.id,
  announcementRedundantRule.id,
  announcementOrderRule.id,
];

/**
 * The virtual screen reader is a model of a screen reader, so what it finds is never more than
 * `likely`: a person or a real screen reader confirms it.
 */
export const capVirtualTier = (tier: Tier): Tier => (tier === 'violation' ? 'likely' : tier);

const list = (xs: readonly string[], max = 6) =>
  xs
    .slice(0, max)
    .map((x) => quote(x, 40))
    .join(', ') + (xs.length > max ? ', …' : '');

/** Pure: findings from one virtual reading of the page. */
export function virtualFindings(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  reading: VirtualReading,
): Finding[] {
  const out: Finding[] = [];
  const add = (f: Finding) => {
    f.tier = capVirtualTier(f.tier);
    f.evidence.data = { source: VIRTUAL_SOURCE, ...(f.evidence.data ?? {}) };
    out.push(f);
  };

  // A control whose name pieces are reordered is one announcement: at/announcement-order
  // reports it, so the reading-order check skips it.
  const controls = new Set(
    reading.items.flatMap((i) => (i.nameParts && i.selector ? [i.selector] : [])),
  );
  for (const c of findReorderedContainers(reading.items)) {
    if (controls.has(c.container)) continue;
    const spoken = c.spoken.map((s) => s.phrase);
    const shown = c.visual.map((s) => s.phrase);
    const itemBoxes = itemBoxesOf(c.spoken.map((s) => s.rect));
    const data = {
      reorderedBy: c.kind,
      direction: c.direction,
      spokenOrder: spoken,
      visualOrder: shown,
      // Each item's box in reading order, for the numbers the report draws on the crop.
      ...(itemBoxes ? { itemBoxes } : {}),
    };
    // Whether the order can change the meaning decides the tier and the question (1.3.2).
    const meaning = orderMeaning(c);
    // Controls on their own (buttons, links, fields with their labels) say what they are
    // wherever they are read: their order is a focus order question (2.4.3, engine-keyboard).
    if (meaning.kind === 'controls') continue;
    // Numbered items shown in sequence and read out of it: the change of meaning is not in doubt.
    if (meaning.kind === 'numbered') {
      add(
        atFinding(ctx, readingOrderRule, {
          selector: c.container,
          tier: 'likely',
          confidence: 0.75,
          message: `The page shows these numbered items in order (${list(shown)}), but a screen reader reads them as ${list(spoken)} (${c.kind}). A blind user hears the steps out of sequence.`,
          evidence: {
            announcement: spoken.join(' / '),
            data: { ...data, meaning: meaning.kind, sequence: 'numbers read out of order' },
          },
        }),
      );
      continue;
    }
    const order = `A screen reader reads these items as ${list(spoken)}, but the page shows them as ${list(shown)} (${c.kind}).`;
    const asked =
      meaning.kind === 'continuation'
        ? {
            confidence: 0.7,
            message: `${order} On screen ${quote(meaning.from, 50)} runs on into ${quote(meaning.to, 50)}, but a screen reader reads them apart, so a blind user hears the sentence broken up.`,
            question: `On screen ${quote(meaning.from, 50)} runs on into ${quote(meaning.to, 50)}, and a screen reader reads them apart. Does reading these items in the order ${list(spoken, 3)} change their meaning?`,
            extra: { from: meaning.from, to: meaning.to },
          }
        : meaning.kind === 'text-among-fields'
          ? {
              confidence: 0.65,
              message: `${order} The text ${quote(meaning.text, 50)} is read next to a different form field than the one it is shown with, so a blind user may take it as being about the wrong field.`,
              question: `The text ${quote(meaning.text, 50)} is shown among form fields in a different place than a screen reader reads it. Does reading it in the order ${list(spoken, 3)} change which field it seems to be about?`,
              extra: { text: meaning.text },
            }
          : {
              confidence: 0.6,
              message: `${order} A blind user hears them in a different order than everyone else sees them.`,
              question: `Does reading these items in the order ${list(spoken, 3)} change their meaning compared with the order on screen?`,
              extra: {},
            };
    add(
      atFinding(ctx, readingOrderRule, {
        selector: c.container,
        confidence: asked.confidence,
        message: asked.message,
        question: asked.question,
        evidence: {
          announcement: spoken.join(' / '),
          data: { ...data, meaning: meaning.kind, ...asked.extra },
        },
      }),
    );
  }

  const headings: Array<Heading & { selector?: string }> = reading.headings.flatMap((s) => {
    const h = parseHeading(s.phrase);
    return h ? [{ ...h, ...(s.selector ? { selector: s.selector } : {}) }] : [];
  });
  const outline = outlineText(headings);
  const problems = outlineProblems(headings);
  for (const p of problems) {
    if (!p.heading.selector || p.kind !== 'empty') continue;
    add(
      atFinding(ctx, headingOutlineRule, {
        selector: p.heading.selector,
        role: 'heading',
        tier: 'likely',
        confidence: 0.75,
        message: `Heading navigation stops on a level ${p.heading.level} heading that has no text: a screen reader says only "heading, level ${p.heading.level}", so the user doesn't know what the section is.`,
        evidence: {
          announcement: `heading, level ${p.heading.level}`,
          data: { problem: 'empty', level: p.heading.level, outline },
        },
      }),
    );
  }
  const outlineQuestion = outlineReview(ctx, problems, headings, reading.items, outline);
  if (outlineQuestion) add(outlineQuestion);

  const landmarks: Array<Landmark & { selector?: string }> = reading.landmarks.flatMap((s) => {
    const l = parseLandmark(s.phrase);
    return l ? [{ ...l, ...(s.selector ? { selector: s.selector } : {}) }] : [];
  });
  for (const d of duplicateLandmarks(landmarks)) {
    const l = d.landmark as Landmark & { selector?: string };
    if (!l.selector) continue;
    const said = l.name ? `"${l.role}, ${l.name}"` : `"${l.role}"`;
    add(
      atFinding(ctx, landmarkNavigationRule, {
        selector: l.selector,
        role: l.role,
        ...(l.name ? { name: l.name } : {}),
        confidence: 0.6,
        message: `Landmark navigation announces ${d.same.length + 1} landmarks as ${said}. A screen reader user jumping between landmarks can't tell which one this is.`,
        question: `Can a screen reader user tell this ${l.role} landmark apart from the other ${said} without a name of its own?`,
        evidence: {
          announcement: said.slice(1, -1),
          data: {
            landmarks: landmarks.map((x) => (x.name ? `${x.role}, ${x.name}` : x.role)),
            same: d.same.map((x) => (x as { selector?: string }).selector).filter(Boolean),
          },
        },
      }),
    );
  }

  for (const r of findRedundancies(reading.items)) {
    if (!r.item.selector) continue;
    const said = r.item.phrase.replace(/\s+/g, ' ').trim();
    if (r.kind === 'doubled-name') {
      add(
        atFinding(ctx, announcementRedundantRule, {
          selector: r.item.selector,
          name: spokenText(said),
          wcag: ['1.1.1'],
          confidence: 0.6,
          message: `A screen reader announces ${quote(said)}: the same words twice, usually an icon whose alt text repeats the text next to it.`,
          question: `Is the image inside this control decorative here, so its alt text should be empty?`,
          evidence: { announcement: said, data: { kind: r.kind } },
        }),
      );
    } else if (r.kind === 'repeated') {
      add(
        atFinding(ctx, announcementRedundantRule, {
          selector: r.item.selector,
          role: 'image',
          name: spokenText(said),
          wcag: ['1.1.1'],
          confidence: 0.5,
          message: `A screen reader says ${quote(said)} and then ${quote(r.text.phrase)} right after it: the alt text repeats the text next to the image.`,
          question: `Does the image add anything the text after it doesn't say? If not, should its alt text be empty?`,
          evidence: { announcement: `${said} / ${r.text.phrase}`, data: { kind: r.kind } },
        }),
      );
    } else {
      add(
        atFinding(ctx, announcementRedundantRule, {
          selector: r.item.selector,
          wcag: ['2.4.4'],
          confidence: 0.5,
          message: `A screen reader reads ${r.words} words every time it reaches this control: ${quote(said, 100)}.`,
          question: `Would a shorter name (only the title of what it links to) say what this control does?`,
          evidence: { announcement: said, data: { kind: r.kind, words: r.words } },
        }),
      );
    }
  }

  const checked = new Set<string>();
  for (const it of reading.items) {
    if (!it.selector || !it.nameParts || checked.has(it.selector)) continue;
    checked.add(it.selector);
    if (!partsOutOfOrder(it.nameParts)) continue;
    const spoken = it.nameParts.map((p) => p.text);
    const itemBoxes = itemBoxesOf(it.nameParts.map((p) => p.rect));
    const shown = [...it.nameParts]
      .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
      .map((p) => p.text);
    add(
      atFinding(ctx, announcementOrderRule, {
        selector: it.selector,
        name: spoken.join(' '),
        confidence: 0.7,
        message: `A screen reader announces ${quote(it.phrase)}, but the control shows ${quote(shown.join(' '))}. The pieces of its name are read in a different order than they appear.`,
        evidence: {
          announcement: it.phrase,
          data: {
            spokenParts: spoken,
            visualParts: shown,
            ...(itemBoxes ? { itemBoxes } : {}),
          },
        },
      }),
    );
  }
  return out;
}

/** Reads the page with the virtual screen reader and turns what it hears into findings. */
export async function runVirtualChecks(ctx: PageContext, config: AtConfig): Promise<Finding[]> {
  if (!config.virtualScreenReader) return [];
  let reading: VirtualReading;
  try {
    reading = await readWithVirtualScreenReader(ctx.page, { maxStops: config.virtualMaxStops });
  } catch (e) {
    ctx.log.warn(`engine-at: the virtual screen reader could not read ${ctx.url}: ${String(e)}`);
    // The read didn't finish, so the virtual rules didn't look at this page view: their
    // findings can't be called fixed by their absence here.
    for (const ruleId of VIRTUAL_RULE_IDS) ctx.reportIncomplete?.('incomplete', { ruleId });
    return [];
  }
  if (reading.truncated) {
    ctx.log.info(
      `engine-at: the virtual screen reader stopped after ${config.virtualMaxStops} stops on ${ctx.url}`,
    );
    // `at.virtualMaxStops` is a read cap: the rest of the page went unread, so its findings
    // can't be called fixed by their absence on this page view.
    for (const ruleId of VIRTUAL_RULE_IDS) ctx.reportIncomplete?.('cap', { ruleId });
  }
  return virtualFindings(ctx, reading);
}
