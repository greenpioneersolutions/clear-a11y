import type { FocusStop } from '@clear-a11y/core';
import { describe, expect, it } from 'vitest';
import { missingStopsMessage, OVERLAY_FALLBACK_MESSAGE, showFocusPath } from './overlay.js';
import type { ScriptInjectionLike, ScriptingLike } from './scripting.js';

/** A fake chrome.scripting: the overlay is already installed, and the drawing call answers `answer`. */
function scriptingAnswering(answer: unknown): ScriptingLike & { calls: ScriptInjectionLike[] } {
  const calls: ScriptInjectionLike[] = [];
  return {
    calls,
    async executeScript(injection) {
      calls.push(injection);
      // The first call probes for the installed overlay.
      return [{ result: calls.length === 1 ? true : answer }];
    },
  };
}

const STOPS: FocusStop[] = [{ index: 0, selector: '#a' }];

describe('showFocusPath', () => {
  it('passes through the number of stops that are not on the page', async () => {
    await expect(
      showFocusPath(1, STOPS, scriptingAnswering({ ok: true, missing: 2 })),
    ).resolves.toEqual({
      missing: 2,
    });
  });

  it('reports 0 missing when the overlay does not say', async () => {
    await expect(showFocusPath(1, STOPS, scriptingAnswering({ ok: true }))).resolves.toEqual({
      missing: 0,
    });
    await expect(
      showFocusPath(1, STOPS, scriptingAnswering({ ok: true, missing: 'x' })),
    ).resolves.toEqual({
      missing: 0,
    });
  });

  it("throws the overlay's message, or a fallback when it gave no answer", async () => {
    await expect(
      showFocusPath(1, STOPS, scriptingAnswering({ ok: false, message: 'No stops.' })),
    ).rejects.toThrow('No stops.');
    await expect(showFocusPath(1, STOPS, scriptingAnswering(undefined))).rejects.toThrow(
      OVERLAY_FALLBACK_MESSAGE,
    );
  });
});

describe('missingStopsMessage', () => {
  it('uses the singular for one stop and the plural otherwise', () => {
    expect(missingStopsMessage(1)).toBe('1 focus stop is not on the page now.');
    expect(missingStopsMessage(3)).toBe('3 focus stops are not on the page now.');
  });
});
