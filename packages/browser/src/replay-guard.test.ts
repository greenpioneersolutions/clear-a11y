import { replayGuardAction } from './replay-guard.js';

const page = 'https://shop.test/basket';
const allowed = ['https://shop.test/basket'];
const req = (method: string, url: string, mainFrameNavigation = false) => ({
  method,
  url,
  mainFrameNavigation,
});

describe('replayGuardAction (ADR 0035, Amendment 2)', () => {
  it('aborts every request that could change something, counting the page’s own', () => {
    for (const method of ['POST', 'put', 'PATCH', 'DELETE']) {
      expect(replayGuardAction(req(method, 'https://shop.test/api/save'), page, allowed)).toBe(
        'abort-counted',
      );
    }
    // A beacon to another origin is aborted too, but not counted: they go out on any click.
    expect(replayGuardAction(req('POST', 'https://stats.example/collect'), page, allowed)).toBe(
      'abort',
    );
  });

  it('keeps the page from leaving for another document', () => {
    expect(replayGuardAction(req('GET', 'https://shop.test/orders', true), page, allowed)).toBe(
      'stay',
    );
    expect(replayGuardAction(req('GET', 'https://evil.test/basket', true), page, allowed)).toBe(
      'stay',
    );
    // The same document, or a fragment of it, may load.
    expect(replayGuardAction(req('GET', 'https://shop.test/basket#top', true), page, allowed)).toBe(
      'pass',
    );
  });

  it('lets reads through', () => {
    expect(replayGuardAction(req('GET', 'https://shop.test/app.js'), page, allowed)).toBe('pass');
    expect(replayGuardAction(req('HEAD', 'https://shop.test/ping'), page, allowed)).toBe('pass');
    // A frame inside the page may load another document: only the main frame is held.
    expect(replayGuardAction(req('GET', 'https://shop.test/frame.html'), page, allowed)).toBe(
      'pass',
    );
  });
});
