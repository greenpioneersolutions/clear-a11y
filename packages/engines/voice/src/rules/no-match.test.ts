import type { VoiceControl } from '../lib/types.js';
import { detectNoMatch, noMatchRule } from './no-match.js';

const c = (
  selector: string,
  name: string,
  visibleLabel: string,
  labelSource: VoiceControl['labelSource'] = 'content',
  role = 'button',
): VoiceControl => ({ selector, name, visibleLabel, labelSource, role, tag: 'button' });

describe('voice/no-match', () => {
  it('has rule metadata', () => {
    expect(noMatchRule.id).toBe('voice/no-match');
    expect(noMatchRule.wcag).toEqual(['2.5.3']);
    expect(noMatchRule.tier).toBe('likely');
  });

  it('flags a field whose adjacent text is not in its name', () => {
    const offers = c('#offers', 'Marketing consent', 'Email me offers', 'adjacent', 'checkbox');
    expect(detectNoMatch(offers, [offers])).toEqual({ phrase: 'Email me offers', reaches: [] });
  });

  it('says which control the phrase reaches instead', () => {
    const search = c('#search', 'Find products', 'Search');
    const tips = c('#tips', 'Search tips', 'Search tips', 'content', 'link');
    expect(detectNoMatch(search, [search, tips])).toEqual({ phrase: 'Search', reaches: [tips] });
  });

  it('does not flag names that start with or contain the visible label', () => {
    const a = c('#a', 'Search products', 'Search');
    const b = c('#b', 'Text me delivery updates by SMS', 'Text me delivery updates', 'adjacent');
    const d = c('#d', 'Place order and pay', 'Place order');
    expect(detectNoMatch(a, [a, b, d])).toBeUndefined();
    expect(detectNoMatch(b, [a, b, d])).toBeUndefined();
    expect(detectNoMatch(d, [a, b, d])).toBeUndefined();
  });

  it('counts a control offered among numbered choices as reachable', () => {
    const plain = c('#a', 'Read more', 'Read more', 'content', 'link');
    const labelled = c('#b', 'Read more about the roadmap', 'Read more', 'content', 'link');
    expect(detectNoMatch(labelled, [plain, labelled])).toBeUndefined();
  });

  it('accepts any line of a long label (cards say their first line)', () => {
    const card = c(
      '#card',
      'Ridge trail guide',
      'Ridge trail guide\nTwelve kilometres along the ridge with views over the valley',
    );
    expect(detectNoMatch(card, [card])).toBeUndefined();
  });

  it('skips icons, symbols, unnamed controls and controls without a visible label', () => {
    const icon = c('#x', 'Close', '×');
    const bold = c('#b', 'Bold', 'B');
    const unnamed = c('#u', '', 'Go');
    const none = c('#n', 'Email', '', 'none', 'textbox');
    for (const x of [icon, bold, unnamed, none]) expect(detectNoMatch(x, [x])).toBeUndefined();
  });
});
