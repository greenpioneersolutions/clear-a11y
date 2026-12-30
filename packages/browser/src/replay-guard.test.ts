import { replayGuardAction } from './replay-guard.js';

const allowed = ['https://shop.test/basket'];
const req = (method: string, url: string, navigation = false, resourceType = 'fetch') => ({
  method,
  url,
  navigation,
  resourceType,
});

describe('replayGuardAction (ADR 0035, Amendment 2)', () => {
  it('aborts and counts every request that could change something, to any origin', () => {
    for (const method of ['POST', 'put', 'PATCH', 'DELETE']) {
      expect(replayGuardAction(req(method, 'https://shop.test/api/save'), allowed)).toBe(
        'abort-counted',
      );
    }
    expect(replayGuardAction(req('POST', 'https://other.example/api'), allowed)).toBe(
      'abort-counted',
    );
    // A form posted into a new tab is a document request: aborted and counted too.
    expect(
      replayGuardAction(req('POST', 'https://shop.test/search', true, 'document'), allowed),
    ).toBe('abort-counted');
  });

  it('aborts telemetry (sendBeacon, <a ping>) without counting it', () => {
    expect(
      replayGuardAction(req('POST', 'https://stats.example/collect', false, 'ping'), allowed),
    ).toBe('abort');
  });

  it('keeps every frame from going to another document', () => {
    expect(replayGuardAction(req('GET', 'https://shop.test/orders', true), allowed)).toBe('stay');
    expect(replayGuardAction(req('GET', 'https://evil.test/basket', true), allowed)).toBe('stay');
    // An iframe loading GET /logout is a navigation too.
    expect(replayGuardAction(req('GET', 'https://shop.test/logout', true), allowed)).toBe('stay');
    // The same document, or a fragment of it, may load.
    expect(replayGuardAction(req('GET', 'https://shop.test/basket#top', true), allowed)).toBe(
      'pass',
    );
  });

  it('lets reads through', () => {
    expect(replayGuardAction(req('GET', 'https://shop.test/app.js'), allowed)).toBe('pass');
    expect(replayGuardAction(req('HEAD', 'https://shop.test/ping'), allowed)).toBe('pass');
  });
});
