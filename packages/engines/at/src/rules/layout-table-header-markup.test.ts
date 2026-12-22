import type { GridCell } from '../lib/table-grid.js';
import {
  detectLayoutTableHeaderMarkup,
  headerFacts,
  layoutTableHeaderMarkupRule,
  layoutTableMarkup,
  type LayoutTableInput,
} from './layout-table-header-markup.js';

const th = (text: string, o: Partial<GridCell> = {}): GridCell => ({
  kind: 'header',
  axis: 'col',
  text,
  control: false,
  colspan: 1,
  rowspan: 1,
  ...o,
});
const td = (text: string, o: Partial<GridCell> = {}): GridCell => th(text, { kind: 'data', ...o });

/** A layout table holding a survey question: a <th> title, radio buttons and a spacer image. */
const input = (o: Partial<LayoutTableInput> = {}): LayoutTableInput => ({
  presentation: false,
  headerCells: 1,
  caption: false,
  summary: false,
  cellCount: 6,
  headersLabelData: false,
  headersAreTitles: true,
  formControls: true,
  spacerImages: true,
  nestedTable: false,
  blockContent: false,
  ...o,
});

describe('at/layout-table-header-markup', () => {
  it('has rule metadata', () => {
    expect(layoutTableHeaderMarkupRule.id).toBe('at/layout-table-header-markup');
    expect(layoutTableHeaderMarkupRule.wcag).toEqual(['1.3.1']);
    expect(layoutTableHeaderMarkupRule.tier).toBe('needs-review');
  });

  it('finds a <th> used as a title in a table laid out around form fields', () => {
    expect(detectLayoutTableHeaderMarkup(input())).toBe('layout-signals');
    expect(layoutTableMarkup(input())).toEqual(['<th>']);
  });

  it('finds header markup in a presentation table', () => {
    const presentation = input({
      presentation: true,
      headerCells: 0,
      caption: true,
      headersLabelData: true,
    });
    expect(detectLayoutTableHeaderMarkup(presentation)).toBe('presentation');
    expect(layoutTableMarkup(presentation)).toEqual(['<caption>']);
  });

  it('finds a one-cell table whose only cell is a header', () => {
    expect(
      detectLayoutTableHeaderMarkup(
        input({ cellCount: 1, formControls: false, spacerImages: false }),
      ),
    ).toBe('single-cell');
  });

  it('finds a summary on a table laid out with nested tables and block content', () => {
    const summary = input({
      headerCells: 0,
      summary: true,
      headersAreTitles: false,
      formControls: false,
      spacerImages: false,
      nestedTable: true,
      blockContent: true,
    });
    expect(detectLayoutTableHeaderMarkup(summary)).toBe('layout-signals');
    expect(layoutTableMarkup(summary)).toEqual(['summary']);
  });

  it('leaves data tables alone: header cells that label data', () => {
    expect(detectLayoutTableHeaderMarkup(input({ headersLabelData: true }))).toBeNull();
  });

  it('leaves layout tables without data table markup alone', () => {
    expect(detectLayoutTableHeaderMarkup(input({ headerCells: 0 }))).toBeNull();
    expect(detectLayoutTableHeaderMarkup(input({ presentation: true, headerCells: 0 }))).toBeNull();
  });

  it('needs two layout signals when the page does not say', () => {
    expect(
      detectLayoutTableHeaderMarkup(input({ formControls: false, spacerImages: false })),
    ).toBeNull();
    expect(
      detectLayoutTableHeaderMarkup(input({ headersAreTitles: false, spacerImages: false })),
    ).toBeNull();
  });

  describe('header facts', () => {
    it('sees column headers above data as labelling data', () => {
      expect(
        headerFacts([
          [th('Item'), th('Cost')],
          [td('Lunch'), td('£6.99')],
        ]),
      ).toEqual({ headerCells: 2, cellCount: 4, headersLabelData: true, headersAreTitles: false });
    });

    it('sees a <th> alone in its row as a title, even above data', () => {
      const facts = headerFacts([[th('Time')], [td('05:41')], [td('06:12')]]);
      expect(facts).toMatchObject({ headersLabelData: false, headersAreTitles: true });
      // One signal is not enough: a one-column data table stays quiet.
      expect(
        detectLayoutTableHeaderMarkup({
          ...input(),
          ...facts,
          formControls: false,
          spacerImages: false,
        }),
      ).toBeNull();
    });

    it('sees a full-width <th> title above form fields as layout', () => {
      const facts = headerFacts([
        [th('Get our newsletter', { colspan: 2 })],
        [td('Email'), td('', { control: true })],
      ]);
      expect(facts).toMatchObject({ headersLabelData: false, headersAreTitles: true });
      expect(detectLayoutTableHeaderMarkup({ ...input(), ...facts, spacerImages: false })).toBe(
        'layout-signals',
      );
    });

    it('sees a <th> alone in its row, beside a spacer, as a title', () => {
      expect(
        headerFacts([
          [td(''), td('')],
          [th('Which is your favourite park?', { axis: 'row', colspan: 3 }), td('')],
          [td('', { control: true }), td('Riverside'), td('', { control: true }), td('Hill')],
        ]),
      ).toEqual({ headerCells: 1, cellCount: 8, headersLabelData: false, headersAreTitles: true });
    });

    it('sees a row header beside a field as labelling data', () => {
      expect(
        headerFacts([[th('Name', { axis: 'row' }), td('', { control: true })]]).headersLabelData,
      ).toBe(true);
    });
  });
});
