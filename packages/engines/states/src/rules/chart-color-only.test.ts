import {
  chartColorOnlyRule,
  detectCanvasChartColorOnly,
  detectChartColorOnly,
  type CanvasChartInput,
  sameColor,
  type ChartColorOnlyInput,
  type ChartSeries,
  type LegendKey,
} from './chart-color-only.js';

// A red and a green of about the same lightness (each over 5:1 on white, 1.01:1 apart).
const RED = 'rgb(200, 30, 30)';
const GREEN = 'rgb(0, 120, 0)';
const BLUE = 'rgb(30, 90, 200)';
// A dark and a light blue, 3.35:1 apart: the difference survives grayscale.
const NAVY = 'rgb(0, 51, 102)';
const SKY = 'rgb(0, 140, 200)';

const SOLID = '|2|||||||1';

function line(color: string, over: Partial<ChartSeries> = {}): ChartSeries {
  return { kind: 'line', color, look: SOLID, pattern: false, labelled: false, marks: 1, ...over };
}

function bar(color: string, over: Partial<ChartSeries> = {}): ChartSeries {
  return {
    kind: 'bar',
    color,
    look: '|0||||||rx0|1',
    pattern: false,
    labelled: false,
    marks: 4,
    ...over,
  };
}

const swatch = (color: string, text: string, look = 'span|12|12|0px|false|none'): LegendKey => ({
  color,
  look,
  text,
});

function chart(over: Partial<ChartColorOnlyInput> = {}): ChartColorOnlyInput {
  return {
    series: [line(RED), line(GREEN), line(BLUE)],
    legend: [swatch(RED, 'Search'), swatch(GREEN, 'Social'), swatch(BLUE, 'Email')],
    table: false,
    chartLike: true,
    ...over,
  };
}

describe('states/chart-color-only', () => {
  it('has rule metadata', () => {
    expect(chartColorOnlyRule.id).toBe('states/chart-color-only');
    expect(chartColorOnlyRule.wcag).toEqual(['1.4.1']);
    expect(chartColorOnlyRule.tier).toBe('likely');
  });

  it('reports lines told apart only by colour, keyed by swatches, as likely', () => {
    const hit = detectChartColorOnly(chart());
    expect(hit?.tier).toBe('likely');
    expect(hit?.kind).toBe('line');
    expect(hit?.legend).toBe('swatch-only');
    expect(hit?.colors).toEqual([RED, GREEN, BLUE]);
    expect(hit?.keys).toEqual(['Search', 'Social', 'Email']);
    expect(hit?.grayscale.survives).toBe(false);
  });

  it('asks a person when a data table sits next to the chart', () => {
    expect(detectChartColorOnly(chart({ table: true }))?.tier).toBe('needs-review');
  });

  it('asks a person when there is no legend', () => {
    const hit = detectChartColorOnly(chart({ legend: [] }));
    expect(hit?.tier).toBe('needs-review');
    expect(hit?.legend).toBe('none');
  });

  it('asks a person when the legend keys differ in shape', () => {
    const hit = detectChartColorOnly(
      chart({
        legend: [
          swatch(RED, 'Search', 'line|solid'),
          swatch(GREEN, 'Social', 'line|dashed'),
          swatch(BLUE, 'Email', 'line|dotted'),
        ],
      }),
    );
    expect(hit?.tier).toBe('needs-review');
    expect(hit?.legend).toBe('other');
  });

  it('leaves out series with a direct label, and asks about the rest', () => {
    const hit = detectChartColorOnly(
      chart({ series: [line(RED, { labelled: true }), line(GREEN), line(BLUE)] }),
    );
    expect(hit?.tier).toBe('needs-review');
    expect(hit?.labelled).toBe(1);
    expect(hit?.colors).toEqual([GREEN, BLUE]);
  });

  it('passes a chart whose series are all labelled directly', () => {
    const labelled = { labelled: true };
    expect(
      detectChartColorOnly(
        chart({ series: [line(RED, labelled), line(GREEN, labelled), line(BLUE, labelled)] }),
      ),
    ).toBeUndefined();
  });

  it('passes lines told apart by line style or markers (G111)', () => {
    expect(
      detectChartColorOnly(
        chart({
          series: [
            line(RED),
            line(GREEN, { look: '6,4|2|||||||1' }),
            line(BLUE, { look: '|2||||circle||1' }),
          ],
        }),
      ),
    ).toBeUndefined();
  });

  it('passes bars painted with a pattern (G111)', () => {
    expect(
      detectChartColorOnly(
        chart({
          series: [bar(RED), bar('url("#hatch")', { pattern: true })],
          legend: [swatch(RED, '2025'), swatch('url("#hatch")', '2026')],
        }),
      ),
    ).toBeUndefined();
  });

  it('passes colours 3:1 or more apart in lightness: the difference survives grayscale', () => {
    expect(
      detectChartColorOnly(
        chart({
          series: [line(NAVY), line(SKY)],
          legend: [swatch(NAVY, 'Members'), swatch(SKY, 'Guests')],
        }),
      ),
    ).toBeUndefined();
  });

  it('reports bars told apart only by colour when a legend keys them', () => {
    const hit = detectChartColorOnly(
      chart({
        series: [bar('rgb(110, 60, 160)'), bar('rgb(190, 80, 0)')],
        legend: [swatch('rgb(110, 60, 160)', 'Online'), swatch('rgb(190, 80, 0)', 'In store')],
      }),
    );
    expect(hit?.tier).toBe('likely');
    expect(hit?.kind).toBe('bar');
  });

  it('leaves bars of many colours with no legend alone (decoration or named categories)', () => {
    expect(
      detectChartColorOnly(chart({ series: [bar(RED), bar(GREEN), bar(BLUE)], legend: [] })),
    ).toBeUndefined();
  });

  it('leaves lines with no legend alone when the SVG does not look like a chart', () => {
    expect(detectChartColorOnly(chart({ legend: [], chartLike: false }))).toBeUndefined();
  });

  it('needs two series of one look', () => {
    expect(detectChartColorOnly(chart({ series: [line(RED)] }))).toBeUndefined();
    expect(
      detectChartColorOnly(chart({ series: [line(RED), line('rgb(201, 31, 31)')] })),
    ).toBeUndefined();
  });

  it('reads bar charts built from HTML elements like SVG bars (#200)', () => {
    // The look of an HTML bar: corner radius, outline, opacity.
    const htmlBar = (color: string, over: Partial<ChartSeries> = {}) =>
      bar(color, { look: '4||1', ...over });
    const legend = [
      swatch('rgb(110, 60, 160)', 'New', 'span|12|12|2px|false|none'),
      swatch('rgb(190, 80, 0)', 'Returning', 'span|12|12|2px|false|none'),
    ];
    expect(
      detectChartColorOnly(
        chart({ series: [htmlBar('rgb(110, 60, 160)'), htmlBar('rgb(190, 80, 0)')], legend }),
      )?.tier,
    ).toBe('likely');
    // Striped bars (a background image) are a pattern: G111.
    expect(
      detectChartColorOnly(
        chart({
          series: [
            htmlBar('rgb(110, 60, 160)'),
            htmlBar('repeating-linear-gradient(45deg, rgb(190, 80, 0) 0px', { pattern: true }),
          ],
          legend,
        }),
      ),
    ).toBeUndefined();
    // Words on the bars name the series.
    expect(
      detectChartColorOnly(
        chart({
          series: [
            htmlBar('rgb(110, 60, 160)', { labelled: true }),
            htmlBar('rgb(190, 80, 0)', { labelled: true }),
          ],
          legend,
        }),
      ),
    ).toBeUndefined();
  });

  describe('canvas charts (#200)', () => {
    const canvas = (over: Partial<CanvasChartInput> = {}): CanvasChartInput => ({
      colors: [RED, GREEN, BLUE],
      legend: [swatch(RED, 'Search'), swatch(GREEN, 'Social'), swatch(BLUE, 'Email')],
      table: false,
      chartLike: false,
      ...over,
    });

    it('asks about canvas colours that look alike in grayscale, keyed by swatches', () => {
      const hit = detectCanvasChartColorOnly(canvas());
      expect(hit?.tier).toBe('needs-review');
      expect(hit?.legend).toBe('swatch-only');
      expect(hit?.keys).toEqual(['Search', 'Social', 'Email']);
      expect(hit?.colors.sort()).toEqual([BLUE, GREEN, RED].sort());
    });

    it('matches legend swatches to canvas pixels that paint the same', () => {
      const hit = detectCanvasChartColorOnly(
        canvas({ colors: ['rgb(201, 31, 29)', 'rgb(1, 121, 2)'] }),
      );
      expect(hit?.keys).toEqual(['Search', 'Social']);
    });

    it('asks about a canvas named as a chart with no legend it can read', () => {
      const hit = detectCanvasChartColorOnly(canvas({ legend: [], chartLike: true, table: true }));
      expect(hit?.legend).toBe('none');
      expect(hit?.keys).toEqual([]);
      expect(hit?.table).toBe(true);
      expect(detectCanvasChartColorOnly(canvas({ legend: [] }))).toBeUndefined();
    });

    it('leaves a canvas alone when its legend keys differ in shape or line style', () => {
      expect(
        detectCanvasChartColorOnly(
          canvas({
            legend: [
              swatch(RED, 'Search', 'line|24|2|'),
              swatch(GREEN, 'Social', 'line|24|2|6,4'),
              swatch(BLUE, 'Email', 'line|24|2|2,3'),
            ],
            chartLike: true,
          }),
        ),
      ).toBeUndefined();
    });

    it('leaves a canvas alone when its colours stay 3:1 apart in grayscale', () => {
      expect(
        detectCanvasChartColorOnly(
          canvas({
            colors: [NAVY, SKY],
            legend: [swatch(NAVY, 'Members'), swatch(SKY, 'Guests')],
          }),
        ),
      ).toBeUndefined();
    });

    describe('line styles the page stroked (#200)', () => {
      const stroke = (color: string, dash: number[] = [], width = 3) => ({ color, dash, width });
      const axis = stroke('rgb(68, 68, 68)', [], 1);

      it('leaves a canvas alone when a dashed line sits next to a solid one (G111)', () => {
        expect(
          detectCanvasChartColorOnly(
            canvas({
              colors: [RED, GREEN],
              legend: [swatch(RED, 'Search'), swatch(GREEN, 'Social')],
              strokes: [axis, stroke(RED), stroke(GREEN, [8, 4])],
            }),
          ),
        ).toBeUndefined();
      });

      it('leaves a canvas alone when one line is at least twice as wide', () => {
        expect(
          detectCanvasChartColorOnly(
            canvas({
              colors: [RED, GREEN],
              legend: [],
              chartLike: true,
              strokes: [stroke(RED, [], 1.5), stroke(GREEN, [], 4)],
            }),
          ),
        ).toBeUndefined();
      });

      it('matches the stroke colour to the colour the pixels show', () => {
        expect(
          detectCanvasChartColorOnly(
            canvas({
              colors: ['rgb(201, 31, 29)', 'rgb(1, 121, 2)'],
              strokes: [stroke(RED), stroke(GREEN, [2, 3])],
            }),
          ),
        ).toBeUndefined();
      });

      it('still asks when the lines share a line style, and says the page drew them alike', () => {
        const hit = detectCanvasChartColorOnly(
          canvas({ strokes: [axis, stroke(RED), stroke(GREEN), stroke(BLUE, [], 4)] }),
        );
        expect(hit?.tier).toBe('needs-review');
        expect(hit?.lineStyles).toBe('same');
        expect(hit?.colors.sort()).toEqual([BLUE, GREEN, RED].sort());
      });

      it('asks only about the pairs no line style tells apart', () => {
        // Red is dashed: red-green and red-blue are told apart, green-blue is not.
        const hit = detectCanvasChartColorOnly(
          canvas({ strokes: [stroke(RED, [6, 3]), stroke(GREEN), stroke(BLUE)] }),
        );
        expect(hit?.colors.sort()).toEqual([BLUE, GREEN].sort());
        expect(hit?.grayscale.collapsed).toHaveLength(1);
      });

      it('does not count a series drawn partly solid and partly dashed as told apart', () => {
        const hit = detectCanvasChartColorOnly(
          canvas({
            colors: [RED, GREEN],
            legend: [swatch(RED, 'Actual'), swatch(GREEN, 'Plan')],
            strokes: [stroke(RED), stroke(RED, [4, 4]), stroke(GREEN)],
          }),
        );
        expect(hit).toBeDefined();
      });

      it('keeps line styles unknown when a colour was never stroked (bars, areas)', () => {
        const hit = detectCanvasChartColorOnly(
          canvas({
            colors: [RED, GREEN],
            legend: [swatch(RED, 'Search'), swatch(GREEN, 'Social')],
            strokes: [axis, stroke(RED)],
          }),
        );
        expect(hit?.lineStyles).toBe('unknown');
        expect(detectCanvasChartColorOnly(canvas())?.lineStyles).toBe('unknown');
      });
    });

    it('leaves a canvas of one colour or of many colours (a picture or heat map) alone', () => {
      expect(detectCanvasChartColorOnly(canvas({ colors: [RED] }))).toBeUndefined();
      const many = Array.from({ length: 9 }, (_, i) => `rgb(${200 - i * 5}, ${30 + i * 10}, 30)`);
      expect(detectCanvasChartColorOnly(canvas({ colors: many, chartLike: true }))).toBe(undefined);
    });
  });

  it('matches colours that paint the same', () => {
    expect(sameColor('rgb(200, 30, 30)', 'rgb(205, 35, 25)')).toBe(true);
    expect(sameColor(RED, GREEN)).toBe(false);
    expect(sameColor('url("#hatch")', RED)).toBe(false);
  });
});
