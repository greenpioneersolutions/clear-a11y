import {
  complexImageKind,
  complexImageNoLongDescriptionRule,
  detectComplexImageNoLongDescription,
  isShortAlt,
  longDescriptionSource,
} from './complex-image-no-long-description.js';

describe('at/complex-image-no-long-description', () => {
  it('has rule metadata', () => {
    expect(complexImageNoLongDescriptionRule.id).toBe('at/complex-image-no-long-description');
    expect(complexImageNoLongDescriptionRule.wcag).toEqual(['1.1.1']);
    // Whether a short alt is enough is a judgment call.
    expect(complexImageNoLongDescriptionRule.tier).toBe('needs-review');
  });

  it('recognises charts, graphs, diagrams and maps from the alt, title or file name', () => {
    expect(complexImageKind({ alt: 'Sales chart 2025' })).toEqual({ kind: 'chart', from: 'text' });
    expect(complexImageKind({ alt: 'Bar chart of visitors' })?.kind).toBe('chart');
    expect(complexImageKind({ alt: 'Flowchart of the returns process' })?.kind).toBe('flowchart');
    expect(complexImageKind({ alt: 'Our organisation chart' })?.kind).toBe('org chart');
    expect(complexImageKind({ alt: 'Graph of rainfall' })?.kind).toBe('graph');
    expect(complexImageKind({ alt: 'Network diagram' })?.kind).toBe('diagram');
    expect(complexImageKind({ alt: 'Campus map' })?.kind).toBe('map');
    expect(complexImageKind({ alt: 'Scatter plot of height and weight' })?.kind).toBe('plot');
    expect(complexImageKind({ alt: 'Results', title: 'Survey infographic' })?.kind).toBe(
      'infographic',
    );
    expect(complexImageKind({ alt: 'Q3 results', src: '/img/q3-barchart.png' })).toEqual({
      kind: 'chart',
      from: 'file',
    });
    expect(complexImageKind({ alt: 'Visitors', src: '/img/VisitorsGraph.svg' })?.kind).toBe(
      'graph',
    );
  });

  it('leaves photos, icons and logos alone', () => {
    expect(complexImageKind({ alt: 'Photograph of the harbour at dusk' })).toBeUndefined();
    expect(complexImageKind({ alt: 'A graphic of a rocket' })).toBeUndefined();
    expect(complexImageKind({ alt: 'Map icon' })).toBeUndefined();
    expect(complexImageKind({ alt: 'Chart Industries logo' })).toBeUndefined();
    expect(complexImageKind({ alt: 'The plot of land behind the house' })).toBeUndefined();
    expect(complexImageKind({ alt: 'Team photo', src: '/img/sitemap.png' })).toBeUndefined();
  });

  it('tells a label from an alt that gives the content', () => {
    expect(isShortAlt('Sales chart 2025')).toBe(true);
    expect(isShortAlt('Bar chart showing quarterly revenue')).toBe(true);
    // Numbers: the alt gives the data or its trend.
    expect(isShortAlt('Sales rose from 50 in Q1 to 160 in Q4')).toBe(false);
    // Ten words or more: the alt describes the image.
    expect(isShortAlt('Street map with a marker on Market Street, next to the station')).toBe(
      false,
    );
  });

  it('detects a chart whose alt only names it, with nothing that describes it', () => {
    expect(
      detectComplexImageNoLongDescription({
        alt: 'Website visitors by month, 2025: bar chart',
        src: '/img/visitors.png',
        figcaption: 'Figure 1. Visitors',
        nearbyLinks: [{ text: 'Contact us', href: '/contact' }],
        nearbyText: ['We had a good year.'],
      }),
    ).toEqual({ kind: 'chart', from: 'text', words: 10 });
    expect(
      detectComplexImageNoLongDescription({ alt: 'Q3 results', src: '/img/q3-chart.png' }),
    ).toMatchObject({ kind: 'chart', from: 'file' });
    expect(detectComplexImageNoLongDescription({ alt: 'Map of the campus' })?.kind).toBe('map');
  });

  it('accepts every kind of long description', () => {
    const base = { alt: 'Sales chart 2025' };
    expect(longDescriptionSource({ ...base, hasLongdesc: true })).toBe('longdesc');
    expect(longDescriptionSource({ ...base, hasAriaDetails: true })).toBe('aria-details');
    expect(longDescriptionSource({ ...base, hasNearbyTable: true })).toBe('data table');
    expect(longDescriptionSource({ ...base, hasNearbyDetails: true })).toBe('details');
    expect(
      longDescriptionSource({ ...base, nearbyLinks: [{ text: 'Text description', href: '#d' }] }),
    ).toBe('link');
    expect(
      longDescriptionSource({ ...base, nearbyLinks: [{ text: 'Download', href: '/sales.csv' }] }),
    ).toBe('link');
    expect(longDescriptionSource({ alt: 'Sales chart 2025, described below' })).toBe(
      'text the alt points to',
    );
    expect(
      longDescriptionSource({
        ...base,
        describedBy:
          'Sales rose every quarter: 50 orders in Q1, 80 in Q2, 120 in Q3 and 160 in Q4, the best quarter since the shop opened.',
      }),
    ).toBe('text');
    expect(
      longDescriptionSource({
        ...base,
        figcaption:
          'Sales rose every quarter, from 50 orders in the first quarter to 160 in the last, with the biggest jump after the summer sale.',
      }),
    ).toBe('text');
    expect(
      longDescriptionSource({
        ...base,
        nearbyText: [
          'The chart shows that sales rose every quarter, from 50 orders in the first quarter to 160 in the last.',
        ],
      }),
    ).toBe('text that refers to the image');
    expect(longDescriptionSource(base)).toBeUndefined();
  });

  it('does not flag the correct pattern', () => {
    for (const input of [
      // Not complex.
      { alt: 'Five team members in front of the office' },
      // Decorative or missing alt: other rules.
      { alt: '', src: '/img/sales-chart.png' },
      // The alt gives the data.
      { alt: 'Brain donations for May: 13, June: 13, July: 12, August: 8', src: '/chart1.png' },
      // Only the file name says chart, and the alt is a description.
      {
        alt: 'Plattegrond met de ingang links en de garderobe rechts',
        src: '/img/sales-chart.svg',
      },
      // A URL as alt: at/alt-text-suspicious reports it.
      { alt: 'https://cdn.example.com/charts/size-chart-v3.png' },
      // A data table sits next to it.
      { alt: 'Sales chart 2025', hasNearbyTable: true },
    ]) {
      expect(detectComplexImageNoLongDescription(input), input.alt).toBeUndefined();
    }
  });
});
