import { toggleSafeToPress } from './toggle-probes.js';

describe('toggleSafeToPress', () => {
  it('presses preference switches and checkboxes', () => {
    for (const name of [
      'Auto-renew subscription',
      'Dark mode',
      'Send me the weekly newsletter',
      'Email me about orders',
      'Show prices with VAT',
    ]) {
      expect(toggleSafeToPress({ name, text: name }), name).toBe(true);
    }
  });

  it('never presses one named with the never-press list every engine shares (#119)', () => {
    for (const name of [
      'Delete data on sign-out',
      'Close my account',
      'Wipe history',
      'Unsubscribe from all emails',
      'Del\u200bete my data',
      'Ｄｅｌｅｔｅ my data',
    ]) {
      expect(toggleSafeToPress({ name, text: '' }), name).toBe(false);
      expect(toggleSafeToPress({ name: 'Option', text: name }), name).toBe(false);
    }
  });
});

describe('toggleSafeToPress with the text around the toggle', () => {
  it('reads aria-describedby text and the label or row it sits in', () => {
    const plain = { name: 'On', text: '' };
    expect(toggleSafeToPress(plain, ['', 'Delete my data On'])).toBe(false);
    expect(toggleSafeToPress(plain, ['Turning this on will wipe your history', ''])).toBe(false);
    expect(toggleSafeToPress(plain, ['', 'Dark mode On'])).toBe(true);
    expect(toggleSafeToPress(plain, [])).toBe(true);
  });
});
