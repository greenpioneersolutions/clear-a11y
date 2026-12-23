import { createStaticEngine, ENGINE_NAME, sameOriginFrame } from './engine.js';

describe('createStaticEngine', () => {
  it('exposes the engine name and is read-only', () => {
    const engine = createStaticEngine();
    expect(engine.name).toBe(ENGINE_NAME);
    expect(engine.mutatesPage).toBe(false);
  });
});

describe('sameOriginFrame', () => {
  it('lets axe into frames of the same origin only', () => {
    expect(sameOriginFrame('http://127.0.0.1:4173', 'http://127.0.0.1:4173')).toBe(true);
    expect(sameOriginFrame('http://127.0.0.1:4173', 'https://maps.example')).toBe(false);
    expect(sameOriginFrame('http://127.0.0.1:4173', 'http://127.0.0.1:8080')).toBe(false);
  });

  it('never matches an opaque origin (sandboxed frames, data: frames, file pages)', () => {
    expect(sameOriginFrame('http://127.0.0.1:4173', 'null')).toBe(false);
    expect(sameOriginFrame('null', 'null')).toBe(false);
  });
});
