import { TICKET_GROUPINGS, TicketsConfigSchema } from './tickets.js';

describe('TicketsConfigSchema grouping', () => {
  it('accepts every grouping, including instance', () => {
    expect(TICKET_GROUPINGS).toEqual(['finding', 'rule-page', 'instance']);
    for (const group of TICKET_GROUPINGS)
      expect(TicketsConfigSchema.parse({ group }).group).toBe(group);
  });

  it('defaults to one ticket per finding and rejects unknown groupings', () => {
    expect(TicketsConfigSchema.parse({}).group).toBe('finding');
    expect(TicketsConfigSchema.safeParse({ group: 'component' }).success).toBe(false);
  });
});
