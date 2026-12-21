import { announcedStatus, describeStatus } from './status.js';

const result = (over: Partial<Parameters<typeof announcedStatus>[0]> = {}) => ({
  leftPage: false,
  announcements: [
    { politeness: 'polite' as const, text: 'Draft  saved.', selector: '#save-status' },
  ],
  unannounced: [],
  ...over,
});

describe('announcedStatus', () => {
  it('finds a string in an announcement, ignoring case and spacing', () => {
    expect(announcedStatus(result(), 'draft saved')).toBe(true);
    expect(announcedStatus(result(), 'Saved as draft')).toBe(false);
  });

  it('matches a regular expression, also a global one more than once', () => {
    const re = /saved/g;
    expect(announcedStatus(result(), re)).toBe(true);
    expect(announcedStatus(result(), re)).toBe(true);
    expect(announcedStatus(result(), /deleted/)).toBe(false);
  });

  it('without expected text, passes when something was announced and nothing went unannounced', () => {
    expect(announcedStatus(result())).toBe(true);
    expect(announcedStatus(result({ announcements: [] }))).toBe(false);
    expect(announcedStatus(result({ unannounced: ['1 item in your cart'] }))).toBe(false);
  });

  it('never passes when the action left the page', () => {
    expect(announcedStatus(result({ leftPage: true }))).toBe(false);
    expect(announcedStatus(result({ leftPage: true }), 'Draft saved')).toBe(false);
  });
});

describe('describeStatus', () => {
  it('lists what was announced and what was shown without an announcement', () => {
    expect(describeStatus(result({ unannounced: ['1 item in your cart'] }))).toBe(
      'Announced:\n  - polite: "Draft  saved."\nShown on screen but not announced:\n  - "1 item in your cart"',
    );
  });

  it('says so when nothing was announced', () => {
    expect(describeStatus(result({ announcements: [] }))).toBe('Announced:\n  (nothing)');
  });

  it('explains a page the action left', () => {
    expect(describeStatus(result({ leftPage: true }))).toMatch(/left the page/);
  });
});
