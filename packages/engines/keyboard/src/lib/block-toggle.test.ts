import { describe, expect, it } from 'vitest';
import { MAX_GAP_CHARS, type LeadingStopFacts } from '../rules/skip-link-missing.js';
import { MAX_STOPS_BETWEEN_TOGGLE_AND_BLOCK, toggledBlock } from './block-toggle.js';

const control = (gapChars: number | null = 0): LeadingStopFacts => ({
  inNav: false,
  linkLike: false,
  gapChars,
});
const navLink = (gapChars: number | null = 0): LeadingStopFacts => ({
  inNav: true,
  linkLike: true,
  gapChars,
});
const contentLink = (gapChars: number | null = 0): LeadingStopFacts => ({
  inNav: false,
  linkLike: true,
  gapChars,
});

describe('toggledBlock', () => {
  it('starts the block right after the toggle when a block starts there', () => {
    // A "Hide menu" button followed by its menu.
    expect(toggledBlock([control(), navLink(), navLink(), navLink(), contentLink(400)], 0)).toEqual(
      { start: 1, length: 3 },
    );
  });

  it('keeps the old reading when the block starts right after the toggle, whatever the gap', () => {
    expect(toggledBlock([control(), navLink(500), navLink()], 0)).toEqual({ start: 1, length: 2 });
  });

  it('steps over an unrelated control between the toggle and the menu (ACT 3e12e1 Passed Example 3)', () => {
    // "Toggle table of content" link, "Toggle extra content" button, then the chapter link.
    const facts = [contentLink(null), control(0), navLink(9), contentLink(300)];
    expect(toggledBlock(facts, 0)).toEqual({ start: 2, length: 1 });
  });

  it(`steps over at most ${MAX_STOPS_BETWEEN_TOGGLE_AND_BLOCK} controls`, () => {
    expect(toggledBlock([control(), control(), control(), navLink()], 0)).toEqual({
      start: 3,
      length: 1,
    });
    expect(toggledBlock([control(), control(), control(), control(), navLink()], 0)).toBeNull();
  });

  it('does not step over content between the toggle and the menu', () => {
    // A paragraph of content before the next control: it isn't the page header any more.
    expect(toggledBlock([control(), control(MAX_GAP_CHARS + 1), navLink()], 0)).toBeNull();
    // Content between the control and the menu.
    expect(toggledBlock([control(), control(), navLink(MAX_GAP_CHARS + 1)], 0)).toBeNull();
    // A stop that comes before the previous one in the document.
    expect(toggledBlock([control(), control(null), navLink()], 0)).toBeNull();
    expect(toggledBlock([control(), control(), navLink(null)], 0)).toBeNull();
  });

  it('accepts short text between the stops (a label or a separator)', () => {
    expect(toggledBlock([control(), control(MAX_GAP_CHARS), navLink(MAX_GAP_CHARS)], 0)).toEqual({
      start: 2,
      length: 1,
    });
  });

  it('reads from the toggle it is given', () => {
    const facts = [contentLink(), control(), control(), navLink(), navLink()];
    expect(toggledBlock(facts, 1)).toEqual({ start: 3, length: 2 });
    expect(toggledBlock(facts, 2)).toEqual({ start: 3, length: 2 });
  });

  it('finds nothing when no stop follows the toggle or none starts a block', () => {
    expect(toggledBlock([control()], 0)).toBeNull();
    expect(toggledBlock([], 0)).toBeNull();
    expect(toggledBlock([control(), control(), control()], 0)).toBeNull();
  });
});
