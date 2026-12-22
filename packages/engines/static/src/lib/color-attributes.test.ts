import { colorWithoutBackgroundFindings, type ColorAttributeElement } from './color-attributes.js';

const page = { url: 'https://example.test/', state: 'default', viewport: 'desktop' };

const item = (o: Partial<ColorAttributeElement> & { selector: string; tag: string }) =>
  ({
    drawsBackgroundColor: false,
    drawsBackgroundImage: false,
    setsTextColor: false,
    hasText: true,
    ...o,
  }) as ColorAttributeElement;

const body = item({
  selector: 'body',
  tag: '<body bgcolor="#ffffff">',
  htmlBackground: '#ffffff',
  drawsBackgroundColor: true,
});
const font = (n: number) =>
  item({
    selector: `#note-${n}`,
    tag: '<font color="#1f3a5f">',
    htmlText: '#1f3a5f',
    setsTextColor: true,
  });

describe('colorWithoutBackgroundFindings', () => {
  it('asks one question per page, pointing at the first element other than <body>', () => {
    const [f, ...rest] = colorWithoutBackgroundFindings([body, font(1), font(2)], page);
    expect(rest).toEqual([]);
    expect(f?.ruleId).toBe('static/color-without-background');
    expect(f?.tier).toBe('needs-review');
    expect(f?.wcag).toEqual(['1.4.3', '1.4.8']);
    expect(f?.target.selector).toBe('#note-1');
    expect(f?.evidence.html).toBe('<font color="#1f3a5f">');
    expect(f?.evidence.data?.['count']).toBe(3);
    expect(f?.evidence.data?.['elements']).toEqual([
      { selector: '#note-1', tag: '<font color="#1f3a5f">', gap: 'text-without-background' },
      { selector: '#note-2', tag: '<font color="#1f3a5f">', gap: 'text-without-background' },
      { selector: 'body', tag: '<body bgcolor="#ffffff">', gap: 'background-without-text' },
    ]);
    expect(f?.message).toContain('3 elements with text get only half of a color pair');
    expect(f?.message).toContain(
      '`<body bgcolor="#ffffff">` sets a background color with no text color',
    );
    expect(f?.question).toMatch(/F24/);
    expect(f?.question).toMatch(/\?$/);
  });

  it('points at <body> when it is the only element', () => {
    const [f] = colorWithoutBackgroundFindings([body], page);
    expect(f?.target.selector).toBe('body');
    expect(f?.message).toContain('one element with text gets');
  });

  it('lists at most five elements and names three in the message', () => {
    const many = Array.from({ length: 8 }, (_, i) => font(i));
    const [f] = colorWithoutBackgroundFindings(many, page);
    expect(f?.evidence.data?.['count']).toBe(8);
    expect(f?.evidence.data?.['elements']).toHaveLength(5);
    expect(f?.message).toContain('and 5 more');
  });

  it('asks nothing when every pair is complete or the elements show no text', () => {
    const paired = item({
      selector: 'body',
      tag: '<body text="#000000" bgcolor="#D7D7CD">',
      htmlText: '#000000',
      htmlBackground: '#D7D7CD',
      drawsBackgroundColor: true,
      setsTextColor: true,
    });
    const border = item({
      selector: '#border',
      tag: '<td background="border.gif">',
      htmlImage: 'border.gif',
      drawsBackgroundImage: true,
      hasText: false,
    });
    expect(colorWithoutBackgroundFindings([paired, border], page)).toEqual([]);
    expect(colorWithoutBackgroundFindings([], page)).toEqual([]);
  });
});
