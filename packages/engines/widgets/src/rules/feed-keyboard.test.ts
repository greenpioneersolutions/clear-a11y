import { evaluateFeed, feedKeyboardRule, type FeedObservation } from './feed-keyboard.js';

const obs = (over: Partial<FeedObservation> = {}): FeedObservation => ({
  feed: '#news',
  after: '#footer-about',
  articlesBefore: 5,
  articlesAfter: 30,
  presses: 60,
  reachedAfter: false,
  escape: 'inside',
  steps: [],
  ...over,
});

describe('widgets/feed-keyboard', () => {
  it('has rule metadata', () => {
    expect(feedKeyboardRule.id).toBe('widgets/feed-keyboard');
    expect(feedKeyboardRule.wcag).toEqual(['2.1.1']);
    expect(feedKeyboardRule.tier).toBe('likely');
  });

  it('reports a feed that keeps loading so Tab never gets past it, with no Control+End', () => {
    const [p] = evaluateFeed(obs());
    expect(p).toMatchObject({ tier: 'likely', wcag: ['2.1.1'], selector: '#news' });
    expect(p?.message).toContain('5 at the start, 30 after 60 presses of Tab');
    expect(p?.message).toContain('"#footer-about"');
  });

  it('accepts a feed Tab gets past', () => {
    expect(evaluateFeed(obs({ reachedAfter: true }))).toEqual([]);
  });

  it('accepts a long feed that did not grow during the walk', () => {
    expect(evaluateFeed(obs({ articlesAfter: 5, escape: null }))).toEqual([]);
  });

  it('accepts a growing feed that Control+End leaves', () => {
    expect(evaluateFeed(obs({ escape: 'after' }))).toEqual([]);
  });

  it('reports when Control+End moves focus anywhere but past the feed', () => {
    expect(evaluateFeed(obs({ escape: 'before' }))).toHaveLength(1);
    expect(evaluateFeed(obs({ escape: 'none' }))).toHaveLength(1);
  });
});
