import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  cueWords,
  detectSensoryReferences,
  MAX_TEXT,
  sensoryReferenceRule,
  SENSORY_HINTS,
  type SensoryPage,
} from '../rules/sensory-reference.js';
import { atFinding, quote } from './findings.js';

/** Most text blocks read per page, so huge pages stay fast. */
const MAX_BLOCKS = 400;

/** Most names of other elements read per page. */
const MAX_NAMES = 600;

/** Most at/sensory-reference findings per page. */
const MAX_FINDINGS = 10;

interface RawBlock {
  selector: string;
  html: string;
  text: string;
  lang: string;
  /** Indexes into `names` of elements inside the block or around it: they don't name the thing. */
  exclude: number[];
}

interface RawSensory {
  blocks: RawBlock[];
  names: string[];
  landmarks: SensoryPage['landmarks'];
}

/** The text's language is English, or not given. */
export const isEnglish = (lang: string) => lang === '' || /^en(-|$)/i.test(lang.trim());

/**
 * at/sensory-reference (1.3.3): text blocks whose sentences point at something by its position,
 * shape, size or a sound, with nothing else in the sentence naming it. The page only collects
 * visible text (code examples left out), the names of headings, controls, images and frames, and
 * landmark counts; the decision is the pure `detectSensoryReferences`, so page text can't change
 * what the check does.
 */
export async function runSensoryChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate(
    ({ maxBlocks, maxNames, maxText, hints }): RawSensory => {
      const h = window.__clearA11y!;
      const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      const offscreen = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0;
      };
      const shown = (el: Element) =>
        h.isVisible(el) && !offscreen(el) && !el.closest('[aria-hidden=true], [inert]');
      const byIds = (ids: string | null) =>
        (ids ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ');

      // Names of other things on the page: what a sentence can name instead of a position.
      const NAMED = [
        'h1, h2, h3, h4, h5, h6, [role=heading]',
        'a[href], button, summary, [role=button], [role=link], [role=tab], [role=menuitem]',
        'input[type=submit], input[type=button], input[type=reset], input[type=image]',
        'img[alt], [role=img][aria-label], svg[aria-label], iframe[title], label, legend',
        'nav[aria-label], aside[aria-label], section[aria-label], [role=navigation][aria-label]',
        '[role=complementary][aria-label], [role=region][aria-label], [role=search][aria-label]',
      ].join(', ');
      const namedEls: Element[] = [];
      const names: string[] = [];
      for (const el of Array.from(document.querySelectorAll(NAMED))) {
        if (names.length >= maxNames) break;
        if (el.localName !== 'iframe' && !shown(el)) continue;
        const input = el instanceof HTMLInputElement ? el.value : '';
        const text = el instanceof HTMLElement ? el.innerText : el.textContent;
        const name = clean(
          el.getAttribute('aria-label') ||
            byIds(el.getAttribute('aria-labelledby')) ||
            el.getAttribute('alt') ||
            (el.localName === 'iframe' ? el.getAttribute('title') : '') ||
            input ||
            text ||
            el.getAttribute('title'),
        ).slice(0, 200);
        if (!name) continue;
        namedEls.push(el);
        names.push(name);
      }

      const count = (sel: string) =>
        Array.from(document.querySelectorAll(sel)).filter((el) => shown(el)).length;
      const landmarks = {
        navigation: count('nav, [role=navigation]'),
        complementary: count('aside, [role=complementary]'),
        search: count('search, [role=search]'),
      };

      // Text blocks. Words in code, kbd, samp and pre are examples, not instructions: left out.
      const SKIP =
        'code, kbd, samp, pre, script, style, noscript, template, svg, [aria-hidden=true]';
      const visibleParent = new Map<Element, boolean>();
      const blocks: RawBlock[] = [];
      const candidates = document.querySelectorAll(
        'p, li, dd, dt, td, th, figcaption, caption, label, legend, blockquote',
      );
      for (const block of Array.from(candidates).slice(0, maxBlocks * 5)) {
        if (blocks.length >= maxBlocks) break;
        const quick = (block.textContent ?? '').slice(0, maxText).toLowerCase();
        if (!hints.some((w) => quick.includes(w))) continue;
        if (block.querySelector('p, li, dd, td, blockquote') || !shown(block)) continue;
        const parts: string[] = [];
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const parent = n.parentElement;
          if (!parent || parent.closest(SKIP)) continue;
          let ok = visibleParent.get(parent);
          if (ok === undefined) {
            ok = parent === block || h.isVisible(parent);
            visibleParent.set(parent, ok);
          }
          if (ok) parts.push(n.textContent ?? '');
        }
        const text = clean(parts.join('')).slice(0, maxText);
        if (text.length < 8) continue;
        const exclude: number[] = [];
        namedEls.forEach((el, i) => {
          if (block.contains(el) || el.contains(block)) exclude.push(i);
        });
        blocks.push({
          selector: h.selector(block),
          html: h.snippet(block),
          text,
          lang: block.closest('[lang]')?.getAttribute('lang') ?? '',
          exclude,
        });
      }
      return { blocks, names, landmarks };
    },
    { maxBlocks: MAX_BLOCKS, maxNames: MAX_NAMES, maxText: MAX_TEXT, hints: SENSORY_HINTS },
  );

  const findings: Finding[] = [];
  for (const block of raw.blocks) {
    if (findings.length >= MAX_FINDINGS) break;
    if (!isEnglish(block.lang)) continue;
    const skip = new Set(block.exclude);
    const page: SensoryPage = {
      names: raw.names.filter((_, i) => !skip.has(i)),
      landmarks: raw.landmarks,
    };
    const ref = detectSensoryReferences(block.text, page)[0];
    if (!ref) continue;
    const { what, sense } = cueWords(ref);
    const who =
      sense === 'hear'
        ? "People who are deaf or hard of hearing, or who have the sound off, can't follow it."
        : "Screen reader users can't see where things are or what they look like, and on a small screen or when zoomed the layout changes, so they may not know what it means.";
    findings.push(
      atFinding(ctx, sensoryReferenceRule, {
        selector: block.selector,
        confidence: 0.5,
        message: `This text points at something only by ${what} (${quote(ref.phrase, 60)}): ${quote(ref.sentence, 160)}. Nothing else in the sentence names it. ${who}`,
        question: `This text points at something only by ${what}: ${quote(ref.sentence, 160)}. Can someone who can't ${sense} that still tell what it means, from a name, a label or a heading?`,
        evidence: {
          html: block.html,
          data: {
            kind: ref.kind,
            cue: ref.cue,
            phrase: ref.phrase,
            ...(ref.noun ? { noun: ref.noun } : {}),
            ...(ref.place ? { place: ref.place } : {}),
            sentence: ref.sentence,
          },
        },
      }),
    );
  }
  return findings;
}
