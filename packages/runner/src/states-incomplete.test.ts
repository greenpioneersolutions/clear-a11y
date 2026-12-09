import type { IncompletePage } from '@clear-a11y/core';
import { ENGINE_NAME as STATES_ENGINE } from '@clear-a11y/engine-states';
import { expandStatesIncomplete } from './states-incomplete.js';

const URL = 'https://a.test/';
const entry = (over: Partial<IncompletePage> = {}): IncompletePage => ({
  url: URL,
  state: 'default',
  viewport: 'desktop',
  engine: STATES_ENGINE,
  reason: 'time-budget',
  ...over,
});
const page = {
  url: URL,
  viewport: 'desktop',
  states: ['default', 'form-empty#signup', 'disclosure:open#faq'],
};

describe('expandStatesIncomplete', () => {
  it('copies an engine-states entry on default onto every state of the page view', () => {
    expect(expandStatesIncomplete([entry()], page)).toEqual([
      entry(),
      entry({ state: 'form-empty#signup' }),
      entry({ state: 'disclosure:open#faq' }),
    ]);
  });

  it('leaves other engines, page views and states alone', () => {
    const others = [
      entry({ engine: 'engine-keyboard' }),
      entry({ viewport: 'mobile' }),
      entry({ url: 'https://a.test/other' }),
      entry({ state: 'form-empty#signup' }),
    ];
    expect(expandStatesIncomplete(others, page)).toEqual(others);
  });

  it('adds nothing when the page view has only its default state', () => {
    expect(expandStatesIncomplete([entry()], { ...page, states: ['default'] })).toEqual([entry()]);
  });
});
