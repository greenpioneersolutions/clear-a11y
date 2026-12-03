import { WIDGET_KINDS } from './types.js';
import { WIDGET_CONTRACT_KNOWLEDGE } from './contract-knowledge.js';

describe('widget contract knowledge', () => {
  it('covers every executable widget kind with local contract facts and authoritative links', () => {
    expect(Object.keys(WIDGET_CONTRACT_KNOWLEDGE)).toEqual([...WIDGET_KINDS]);
    for (const kind of WIDGET_KINDS) {
      const record = WIDGET_CONTRACT_KNOWLEDGE[kind];
      expect(record.name).toBe(kind);
      expect(record.relatedRuleIds.length).toBeGreaterThan(0);
      expect(record.wcag.length).toBeGreaterThan(0);
      expect(record.interactions.length).toBeGreaterThan(0);
      expect(record.apgLink).toMatch(/^https:\/\/www\.w3\.org\/WAI\/ARIA\/apg\/patterns\//);
      expect(record.interactions.every(({ action, expected }) => action && expected)).toBe(true);
    }
  });

  it('uses the rule and criterion mapping defined by the executable contracts', () => {
    expect(WIDGET_CONTRACT_KNOWLEDGE.tabs).toMatchObject({
      relatedRuleIds: ['widgets/tabs-keyboard', 'widgets/tabs-selected-state'],
      wcag: ['2.1.1', '4.1.2'],
    });
    expect(WIDGET_CONTRACT_KNOWLEDGE.dialog.wcag).toEqual(['2.4.3', '4.1.2']);
    expect(WIDGET_CONTRACT_KNOWLEDGE.grid.wcag).toEqual(['2.1.1']);
  });
});
