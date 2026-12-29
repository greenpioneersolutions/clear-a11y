import { createVisualEngine, ENGINE_NAME } from './engine.js';

describe('createVisualEngine', () => {
  it('exposes the engine name', () => {
    expect(createVisualEngine().name).toBe(ENGINE_NAME);
  });

  it('runs on recorded flow steps (it never loads a flow step again, ADR 0035)', () => {
    expect(createVisualEngine().runsOnFlowSteps).toBe(true);
  });
});
