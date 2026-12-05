import { createVoiceEngine, ENGINE_NAME } from './engine.js';

describe('createVoiceEngine', () => {
  it('exposes the engine name', () => {
    expect(createVoiceEngine().name).toBe(ENGINE_NAME);
  });
});
