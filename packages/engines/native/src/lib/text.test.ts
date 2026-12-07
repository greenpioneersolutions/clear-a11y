import { labelContains, normalizeText } from './text.js';

describe('normalizeText', () => {
  it('lower-cases, strips punctuation and collapses whitespace', () => {
    expect(normalizeText('  Send   Message! ')).toBe('send message');
    expect(normalizeText('Save, then\tcontinue…')).toBe('save then continue');
  });

  it('joins words split by apostrophes, straight or curly', () => {
    expect(normalizeText("Don't send")).toBe('dont send');
    expect(normalizeText('Don’t send')).toBe('dont send');
  });

  it('turns other punctuation and symbols into word breaks', () => {
    expect(normalizeText('e-mail')).toBe('e mail');
    expect(normalizeText('Next →')).toBe('next');
    expect(normalizeText('$5 / month')).toBe('5 month');
  });

  it('drops icon-font glyphs (private use) and zero-width characters', () => {
    expect(normalizeText('')).toBe('');
    expect(normalizeText('Cart‍')).toBe('cart');
  });

  it('folds compatibility forms such as full-width letters', () => {
    expect(normalizeText('ＳＥＮＤ')).toBe('send');
  });

  it('returns an empty string for empty or whitespace-only input', () => {
    expect(normalizeText('')).toBe('');
    expect(normalizeText('   \n ')).toBe('');
  });
});

describe('labelContains', () => {
  it('is false when the label does not include the visible text', () => {
    expect(labelContains('Submit form', 'Send')).toBe(false);
  });

  it('matches ignoring case and punctuation', () => {
    expect(labelContains('SEND!', 'Send')).toBe(true);
    expect(labelContains('Send message', 'send')).toBe(true);
    expect(labelContains('Buy: add to cart, now', 'Add to cart')).toBe(true);
  });

  it('matches whole words only', () => {
    expect(labelContains('Sender', 'Send')).toBe(false);
    expect(labelContains('Resend code', 'Send')).toBe(false);
    expect(labelContains('Send code', 'Send')).toBe(true);
  });

  it('needs every visible word, in order', () => {
    expect(labelContains('Add item', 'Add to cart')).toBe(false);
    expect(labelContains('Cart add to', 'Add to cart')).toBe(false);
  });

  it('treats visible text with nothing speakable in it as contained', () => {
    expect(labelContains('Close', '×')).toBe(true);
    expect(labelContains('Cart', '')).toBe(true);
    expect(labelContains('Anything', '')).toBe(true);
  });

  it('is false for an empty label when there is visible text', () => {
    expect(labelContains('', 'Send')).toBe(false);
  });
});
