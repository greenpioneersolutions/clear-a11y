import {
  communicationScore,
  issueOfCommunication,
  pickCommunicationCandidates,
  wcagFor,
  type RawCommunication,
} from './aria-communication.js';

const item = (over: Partial<RawCommunication>): RawCommunication => ({
  selector: '#x',
  kind: 'label',
  text: 'Remove Waxed jacket from basket',
  role: 'button',
  visibleText: '',
  source: 'aria-label',
  context: '',
  heading: '',
  html: '',
  ...over,
});

describe('aria-communication candidate selection', () => {
  it('sends generic and mismatched labels, not clear ones or label-in-name cases', () => {
    expect(communicationScore(item({ text: 'Button' }))).toBe(3);
    expect(communicationScore(item({ text: 'Submit form', visibleText: 'Continue' }))).toBe(2);
    // The name contains the visible label: fine.
    expect(communicationScore(item({ text: 'Continue to payment', visibleText: 'Continue' }))).toBe(
      0,
    );
    // Symbol or partial overlap: label-in-name's question, not this judge's.
    expect(communicationScore(item({ text: 'Close dialog', visibleText: '×' }))).toBe(0);
    expect(communicationScore(item({ text: 'Quantity 2', visibleText: 'Qty 2' }))).toBe(0);
    // Landmarks are named for what they are.
    expect(
      communicationScore(
        item({ text: 'Checkout progress', role: 'nav', visibleText: 'Basket Delivery' }),
      ),
    ).toBe(0);
  });

  it('sends pointing or vague descriptions and messages without context', () => {
    const d = (text: string) => item({ kind: 'description', text, source: 'aria-describedby' });
    expect(communicationScore(d('See above'))).toBe(3);
    expect(communicationScore(d('Info'))).toBe(3);
    expect(communicationScore(d('Use at least 12 characters, including a number.'))).toBe(0);
    const m = (text: string) => item({ kind: 'message', text, source: 'announced' });
    expect(communicationScore(m('Done'))).toBe(3);
    expect(communicationScore(m('Copied'))).toBe(2);
    expect(communicationScore(m('Moving to the next step now'))).toBe(2);
    expect(communicationScore(m('Step 3 of 4: Payment. Check your order.'))).toBe(0);
    expect(communicationScore(m('Address saved: 10 Market Street, Leeds'))).toBe(0);
  });

  it('keeps page order, most suspicious first when over the limit, without duplicates', () => {
    const items = [
      item({ selector: '#a', text: 'Submit form', visibleText: 'Continue' }), // 2
      item({ selector: '#b', text: 'Button' }), // 3
      item({ selector: '#c', kind: 'message', text: 'Done' }), // 3
      item({ selector: '#c', kind: 'message', text: 'done' }), // duplicate
      item({ selector: '#d', text: 'Fine label here', visibleText: 'Fine label here' }), // 0
    ];
    expect(pickCommunicationCandidates(items, 8).map((i) => i.selector)).toEqual([
      '#a',
      '#b',
      '#c',
    ]);
    expect(pickCommunicationCandidates(items, 2).map((i) => i.selector)).toEqual(['#b', '#c']);
  });

  it('maps each kind to its success criteria and caps plain status messages at needs-review', () => {
    expect(wcagFor({ kind: 'label', text: 'Button', role: 'button' })).toEqual({
      wcag: ['2.4.6', '4.1.2'],
    });
    expect(wcagFor({ kind: 'description', text: 'See above', role: 'input' })).toEqual({
      wcag: ['2.4.6'],
    });
    expect(wcagFor({ kind: 'message', text: 'Error', role: 'status' })).toEqual({
      wcag: ['3.3.1'],
    });
    expect(
      wcagFor({ kind: 'message', text: 'Oops', role: 'div', politeness: 'assertive' }),
    ).toEqual({ wcag: ['3.3.1'] });
    expect(wcagFor({ kind: 'message', text: 'Done', role: 'status' })).toEqual({
      wcag: ['4.1.3'],
      maxTier: 'needs-review',
    });
  });

  it('maps unknown issue kinds to other', () => {
    expect(issueOfCommunication('process-missing')).toBe('process-missing');
    expect(issueOfCommunication('nope')).toBe('other');
  });
});
