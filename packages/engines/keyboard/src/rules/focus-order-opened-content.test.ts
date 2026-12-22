import {
  detectFocusOrderOpenedContent,
  focusOrderOpenedContentRule,
  isOpenedContentKind,
  stopsUntilContent,
  type ReachStep,
} from './focus-order-opened-content.js';

const out = (selector: string): ReachStep => ({ place: 'outside', selector, open: true });
const inside = (selector = '#menu a'): ReachStep => ({ place: 'inside', selector, open: true });

describe('keyboard/focus-order-opened-content', () => {
  it('has rule metadata', () => {
    expect(focusOrderOpenedContentRule.id).toBe('keyboard/focus-order-opened-content');
    expect(focusOrderOpenedContentRule.wcag).toEqual(['2.4.3']);
    expect(focusOrderOpenedContentRule.tier).toBe('likely');
  });

  it('runs in menu, popover, disclosure and accordion states, not dialogs or tabs', () => {
    for (const kind of ['menu', 'popover', 'disclosure', 'accordion']) {
      expect(isOpenedContentKind(kind)).toBe(true);
    }
    for (const kind of ['dialog', 'modal', 'tab', 'tooltip', 'default', undefined]) {
      expect(isOpenedContentKind(kind)).toBe(false);
    }
  });

  describe('stopsUntilContent', () => {
    it('counts the distinct stops before focus reaches the content', () => {
      expect(stopsUntilContent([out('#a'), out('#b'), inside()])).toEqual({
        outcome: 'reached',
        before: ['#a', '#b'],
      });
      expect(stopsUntilContent([inside()])).toEqual({ outcome: 'reached', before: [] });
    });

    it('tells content never reached from content that closed or came earlier', () => {
      expect(stopsUntilContent([out('#a'), out('#b')]).outcome).toBe('not-reached');
      expect(
        stopsUntilContent([out('#a'), { place: 'outside', selector: '#b', open: false }]),
      ).toEqual({ outcome: 'closed', before: ['#a'] });
      expect(stopsUntilContent([out('#a'), { place: 'none', selector: null, open: true }])).toEqual(
        { outcome: 'left-page', before: ['#a'] },
      );
    });

    it('counts a stop focus passes twice once', () => {
      expect(stopsUntilContent([out('#a'), out('#a'), inside()]).before).toEqual(['#a']);
    });
  });

  describe('detectFocusOrderOpenedContent', () => {
    it('reports nothing when the next Tab goes into the content (correct pattern)', () => {
      expect(detectFocusOrderOpenedContent({ outcome: 'reached', before: [] })).toBeNull();
    });

    it('asks when one or two stops come first', () => {
      expect(detectFocusOrderOpenedContent({ outcome: 'reached', before: ['#sort'] })).toBe(
        'needs-review',
      );
      expect(
        detectFocusOrderOpenedContent({ outcome: 'reached', before: ['#sort', '#share'] }),
      ).toBe('needs-review');
    });

    it('reports content far down the Tab order or never reached (menu appended to the body)', () => {
      expect(
        detectFocusOrderOpenedContent({ outcome: 'reached', before: ['#a', '#b', '#c'] }),
      ).toBe('likely');
      expect(detectFocusOrderOpenedContent({ outcome: 'not-reached', before: ['#a'] })).toBe(
        'likely',
      );
      expect(detectFocusOrderOpenedContent({ outcome: 'left-page', before: [] })).toBe('likely');
    });

    it('leaves content that closes when focus leaves its control to the widget contracts', () => {
      expect(detectFocusOrderOpenedContent({ outcome: 'closed', before: ['#a'] })).toBeNull();
    });
  });
});
