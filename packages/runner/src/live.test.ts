import type { Engine } from '@clear-a11y/browser';
import { splitEngines, viewportName } from './live.js';

const engine = (name: string, mutatesPage?: boolean): Engine => ({
  name,
  ...(mutatesPage === undefined ? {} : { mutatesPage }),
  run: async () => [],
});

describe('splitEngines', () => {
  it('runs only engines that declare mutatesPage: false in place', () => {
    const { inPlace, interactive } = splitEngines([
      engine('engine-static', false),
      engine('engine-keyboard', true),
      engine('engine-at'),
      engine('engine-voice', false),
    ]);
    expect(inPlace.map((e) => e.name)).toEqual(['engine-static', 'engine-voice']);
    // An engine that doesn't say is treated as interactive: it never runs on the user's page.
    expect(interactive.map((e) => e.name)).toEqual(['engine-keyboard', 'engine-at']);
  });
});

describe('viewportName', () => {
  it('uses our viewport names when the size matches', () => {
    expect(viewportName({ width: 1280, height: 800 })).toBe('desktop');
    expect(viewportName({ width: 320, height: 256 })).toBe('reflow');
  });
  it('names other sizes by their dimensions', () => {
    expect(viewportName({ width: 1280, height: 720 })).toBe('1280x720');
  });
});
