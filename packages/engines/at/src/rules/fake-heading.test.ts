import {
  detectFakeHeading,
  fakeHeadingRule,
  isLayoutTable,
  type FakeHeadingInput,
  type TableFacts,
} from './fake-heading.js';

const body = { length: 120, weight: 400, size: 16 };
const input = (o: Partial<FakeHeadingInput> = {}): FakeHeadingInput => ({
  text: 'Delivery and returns',
  lines: 1,
  length: 20,
  weight: 700,
  size: 16,
  interactive: false,
  bodySize: 16,
  next: body,
  ...o,
});

describe('at/fake-heading', () => {
  it('has rule metadata', () => {
    expect(fakeHeadingRule.id).toBe('at/fake-heading');
    expect(fakeHeadingRule.wcag).toEqual(['1.3.1']);
    expect(fakeHeadingRule.tier).toBe('needs-review');
  });

  it('flags short bold text followed by plain text', () => {
    expect(detectFakeHeading(input())).toBe(true);
  });

  it('flags short large text followed by body text', () => {
    expect(detectFakeHeading(input({ weight: 400, size: 24 }))).toBe(true);
  });

  it('allows a question as a heading', () => {
    expect(detectFakeHeading(input({ text: 'Can I return an item?' }))).toBe(true);
  });

  it('ignores text that ends like a sentence or a label', () => {
    expect(detectFakeHeading(input({ text: 'Your order has shipped.' }))).toBe(false);
    expect(detectFakeHeading(input({ text: 'Name:' }))).toBe(false);
    expect(detectFakeHeading(input({ text: 'Warning!' }))).toBe(false);
  });

  it('ignores long text and many words', () => {
    expect(detectFakeHeading(input({ text: 'a'.repeat(81) }))).toBe(false);
    expect(
      detectFakeHeading(
        input({ text: 'one two three four five six seven eight nine ten 11 12 13' }),
      ),
    ).toBe(false);
  });

  it('ignores text that labels a form control or group through aria-labelledby', () => {
    // <span id="region-label">Region</span> labelling a custom combobox or a radio group.
    expect(detectFakeHeading(input({ text: 'Region', labelsControl: true }))).toBe(false);
    expect(detectFakeHeading(input({ text: 'Region', labelsControl: false }))).toBe(true);
  });

  it('ignores text broken over lines', () => {
    expect(detectFakeHeading(input({ text: 'Advice line: 01632 960 000', lines: 2 }))).toBe(false);
  });

  it('ignores text holding a link or control', () => {
    expect(detectFakeHeading(input({ interactive: true }))).toBe(false);
  });

  it('needs plainer, longer text after it', () => {
    expect(detectFakeHeading(input({ next: null }))).toBe(false);
    expect(detectFakeHeading(input({ next: { ...body, weight: 700 } }))).toBe(false);
    expect(detectFakeHeading(input({ next: { ...body, length: 10 } }))).toBe(false);
  });

  it('ignores text that is only slightly larger', () => {
    expect(detectFakeHeading(input({ weight: 400, size: 18 }))).toBe(false);
  });

  it('ignores text with no letters, or mostly digits', () => {
    expect(detectFakeHeading(input({ text: '£12.99 / 3' }))).toBe(false);
    expect(detectFakeHeading(input({ text: 'Advice line (1) 269 24653 / (1) 269 2465' }))).toBe(
      false,
    );
    expect(detectFakeHeading(input({ text: 'Step 2 of 3' }))).toBe(true);
  });

  it('ignores a price written with a currency word or symbol', () => {
    // Pricing cards show the price large and bold above a note (static/color-contrast-ok.html).
    expect(detectFakeHeading(input({ text: '12 euros a month', weight: 700, size: 32 }))).toBe(
      false,
    );
    expect(detectFakeHeading(input({ text: 'From $9 per month' }))).toBe(false);
    expect(detectFakeHeading(input({ text: 'Only 15 GBP a year' }))).toBe(false);
    // A currency word with no amount is a title, and so is a number with no currency.
    expect(detectFakeHeading(input({ text: 'Paying in euros' }))).toBe(true);
    expect(detectFakeHeading(input({ text: 'Top 10 recipes for summer' }))).toBe(true);
  });

  describe('tables', () => {
    const layout: TableFacts = { presentation: false, dataRole: false, headers: false };
    const data: TableFacts = { presentation: false, dataRole: false, headers: true };

    it('tells layout tables from data tables by their markup', () => {
      expect(isLayoutTable(layout)).toBe(true);
      expect(isLayoutTable({ ...layout, presentation: true, headers: true })).toBe(true);
      expect(isLayoutTable(data)).toBe(false);
      expect(isLayoutTable({ ...layout, dataRole: true })).toBe(false);
    });

    it("flags a styled paragraph inside a page laid out in tables (W3C BAD's p.headline)", () => {
      // <p class="headline">Welcome to CityLights</p>: 24px Impact over 15px body text, inside
      // the nested layout tables that hold the whole page.
      const headline = input({
        text: 'Welcome to CityLights',
        weight: 400,
        size: 24,
        bodySize: 15,
        next: { length: 120, weight: 400, size: 15 },
        tables: [layout, layout, { ...layout, presentation: true }],
      });
      expect(detectFakeHeading(headline)).toBe(true);
      // <p class="subheadline">Elsewhere on the Web</p>: 20px.
      expect(detectFakeHeading({ ...headline, text: 'Elsewhere on the Web', size: 20 })).toBe(true);
    });

    it('leaves table cells and text in data tables to the table rules', () => {
      expect(detectFakeHeading(input({ inCell: true, tables: [layout] }))).toBe(false);
      expect(detectFakeHeading(input({ tables: [data] }))).toBe(false);
      // A layout table inside a data table cell is still data table content.
      expect(detectFakeHeading(input({ tables: [layout, data] }))).toBe(false);
      expect(detectFakeHeading(input({ tables: [] }))).toBe(true);
    });
  });
});
