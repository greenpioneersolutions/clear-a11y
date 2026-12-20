import { zoomLayouts } from './resize.js';

describe('zoomLayouts', () => {
  it('checks half the desktop viewport and 200% of a 1024 × 640 window', () => {
    expect(zoomLayouts({ width: 1280, height: 800 })).toEqual([
      { width: 640, height: 400, window: { width: 1280, height: 800 }, scale: 2 },
      { width: 512, height: 320, window: { width: 1024, height: 640 }, scale: 2.5 },
    ]);
  });

  it('checks one layout when the viewport is already 1024 px wide', () => {
    expect(zoomLayouts({ width: 1024, height: 768 })).toEqual([
      { width: 512, height: 384, window: { width: 1024, height: 768 }, scale: 2 },
    ]);
  });

  it('checks none from a viewport narrower than 1024 px', () => {
    expect(zoomLayouts({ width: 390, height: 844 })).toEqual([]);
  });

  it('scales the second layout from a wide viewport', () => {
    expect(zoomLayouts({ width: 1920, height: 1080 })[1]?.scale).toBe(3.75);
  });
});
