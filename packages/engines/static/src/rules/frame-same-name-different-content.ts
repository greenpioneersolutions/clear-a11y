import type { RuleMeta } from '@clear-a11y/core';

export const frameSameNameDifferentContentRule: RuleMeta = {
  id: 'static/frame-same-name-different-content',
  engine: 'engine-static',
  wcag: ['4.1.2'],
  tier: 'likely',
  title: 'Frames with one name and different content',
  description:
    "Two or more frames (`<iframe>` or `<frame>`) have the same accessible name, from `title`, `aria-label` or `aria-labelledby`, but load different pages: different addresses with different document titles and text. A screen reader lists them under one name, so people can't tell which frame holds what without going into each one. This is the failure in W3C ACT rule 4b1c6c. axe-core's `frame-title-unique` compares only `title` attributes and always asks; this check opens the frames it can read and answers.",
  fix: 'Give each frame a name that says what is in it, and make the names differ when the content differs ("Map of our shop", "Map of the pickup point"). Frames that load the same page may share a name.',
};

/** What the page tells us about one frame (read in the page by `collectFrames`). */
export interface FrameInfo {
  /** `window.__clearA11y.deepSelector`, or a path through frames joined with ` >>> `. */
  selector: string;
  /** Accessible name (`aria-labelledby`, then `aria-label`, then `title`), spaces collapsed. */
  name: string;
  /** Drawn on the page and not hidden from assistive technology. */
  rendered: boolean;
  /** Its document could be read (same origin, loaded). */
  readable: boolean;
  /** Address of the loaded document ("" when not readable). */
  url: string;
  /** Document title ("" when not readable or untitled). */
  title: string;
  /** Start of the document's text, spaces collapsed ("" when not readable). */
  text: string;
  /** The document's first `<h1>`, else its first heading of any level ("" when none). */
  heading?: string;
  /** Resolved `src`, or `srcdoc:` and a hash of the `srcdoc`. */
  src: string;
}

export type FrameVerdict = 'equivalent' | 'different' | 'unknown';

export interface FrameGroup {
  /** The shared name, as written by the first frame. */
  name: string;
  /** Indexes into the frame list, in page order. */
  frames: number[];
  verdict: FrameVerdict;
}

/**
 * Pure: do two frames show the same content? True when they load the same address (or the same
 * `srcdoc`), or both documents could be read and share their address, a non-empty title or the
 * same text (ACT 4b1c6c counts a copy of a page at another address as equivalent). False when
 * both could be read, both have a title or text, and none of that holds. Undefined otherwise
 * (another origin, not loaded, or nothing to compare): only a person can tell.
 */
export function sameContent(a: FrameInfo, b: FrameInfo): boolean | undefined {
  if (a.src && a.src === b.src) return true;
  if (!a.readable || !b.readable) return undefined;
  if (a.url && a.url === b.url && !a.url.startsWith('about:')) return true;
  if (a.title && a.title === b.title) return true;
  if (a.text && a.text === b.text) return true;
  if ((!a.title && !a.text) || (!b.title && !b.text)) return undefined;
  return false;
}

/** Pure: the name as compared (case and spacing don't matter). */
export function frameNameKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Pure: rendered frames grouped by accessible name (two or more per group), each with a verdict:
 * `equivalent` when every pair shows the same content, or when the name reads as an advertising
 * slot and every frame's own page reads as an advert (`isAdvertContent`): the frames then share a
 * purpose; `different` when some pair shows different content; `unknown` otherwise.
 */
export function groupFramesByName(frames: readonly FrameInfo[]): FrameGroup[] {
  const byName = new Map<string, number[]>();
  frames.forEach((f, i) => {
    const key = frameNameKey(f.name);
    if (!f.rendered || !key) return;
    byName.set(key, [...(byName.get(key) ?? []), i]);
  });
  const groups: FrameGroup[] = [];
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    let different = false;
    let unknown = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const same = sameContent(frames[list[i]!]!, frames[list[j]!]!);
        if (same === false) different = true;
        else if (same === undefined) unknown = true;
      }
    }
    const name = frames[list[0]!]!.name;
    // Different adverts under an advertising name serve the same purpose (ACT 4b1c6c, Passed
    // Example 8), when each frame's own page says it is an advert.
    const adverts =
      (different || unknown) &&
      isAdvertSlotName(name) &&
      list.every((i) => isAdvertContent(frames[i]!));
    groups.push({
      name,
      frames: list,
      verdict:
        adverts || (!different && !unknown) ? 'equivalent' : different ? 'different' : 'unknown',
    });
  }
  return groups;
}

/**
 * Pure: a name that reads as an advertising slot. Different adverts under one name can have the
 * same purpose (ACT 4b1c6c, Passed Example 8), so such a group is asked about, not reported.
 */
export function isAdvertSlotName(name: string): boolean {
  return /\b(?:ads?|adverts?|advertisements?|advertising|sponsored|promoted)\b/i.test(name);
}

/**
 * Pure: the page in a frame says it is an advert: its title, its first heading or the start of its
 * text reads as one ("Advertisement", "Sponsored"). Only a page that could be read can say so.
 */
export function isAdvertContent(frame: FrameInfo): boolean {
  if (!frame.readable) return false;
  return [frame.title, frame.heading ?? '', frame.text.slice(0, 200)].some(
    (t) => t !== '' && isAdvertSlotName(t.slice(0, 300)),
  );
}
