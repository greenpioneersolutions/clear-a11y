import { decodeSvgDataUri, svgTextOf } from './svg-text.js';

describe('svgTextOf', () => {
  it('reads the words of <text> elements, with their tspans', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="150">
      <rect width="600" height="150" fill="#7a1f1f"/>
      <text x="24" y="64" font-size="36">Summer sale: 50% off <tspan font-weight="bold">all jackets</tspan></text>
      <text x="24" y="112">This weekend only</text>
    </svg>`;
    expect(svgTextOf(svg)).toBe('Summer sale: 50% off all jackets This weekend only');
  });

  it('reads <foreignObject> HTML and decodes entities', () => {
    expect(
      svgTextOf(
        '<svg><foreignObject width="100" height="40"><p>Fish &amp; chips &#163;5 &#xA3;6</p></foreignObject></svg>',
      ),
    ).toBe('Fish & chips £5 £6');
  });

  it('ignores <title>, <desc>, <textPath>-like names and self-closing text', () => {
    expect(svgTextOf('<svg><title>Logo</title><desc>A logo</desc><path d="M0 0"/></svg>')).toBe('');
    expect(svgTextOf('<svg><textarea>no</textarea><text/></svg>')).toBe('');
    expect(svgTextOf('')).toBe('');
  });

  it('stops at unclosed markup', () => {
    expect(svgTextOf('<svg><text x="1">Open')).toBe('');
    expect(svgTextOf('<svg><text x="1"')).toBe('');
  });

  it('stays fast on long adversarial markup', () => {
    const start = Date.now();
    svgTextOf('<text '.repeat(50_000));
    svgTextOf(`<svg><text>${'<'.repeat(90_000)}</text></svg>`);
    svgTextOf(`<text>${'&#1'.repeat(30_000)}</text>`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('decodeSvgDataUri', () => {
  it('decodes plain, percent-encoded and base64 SVG data: URIs', () => {
    expect(decodeSvgDataUri('data:image/svg+xml;utf8,<svg><text>WCAG Rocks</text></svg>')).toBe(
      '<svg><text>WCAG Rocks</text></svg>',
    );
    expect(decodeSvgDataUri('data:image/svg+xml,%3Csvg%3E%3Ctext%3EHi%3C/text%3E%3C/svg%3E')).toBe(
      '<svg><text>Hi</text></svg>',
    );
    const b64 = Buffer.from('<svg><text>Sale</text></svg>').toString('base64');
    expect(decodeSvgDataUri(`data:image/svg+xml;base64,${b64}`)).toBe(
      '<svg><text>Sale</text></svg>',
    );
  });

  it('keeps markup with a stray percent sign and ignores other URIs', () => {
    expect(decodeSvgDataUri('data:image/svg+xml,<svg><text>50% off</text></svg>')).toBe(
      '<svg><text>50% off</text></svg>',
    );
    expect(decodeSvgDataUri('data:image/png;base64,iVBORw0KGgo=')).toBe('');
    expect(decodeSvgDataUri('https://example.com/a.svg')).toBe('');
  });

  it('reads text from the ACT example as the engine does', () => {
    const uri = `data:image/svg+xml;utf8,
	<svg xmlns='http://www.w3.org/2000/svg' height='20px' width='80px'>
	  <text x='0' y='15'>WCAG Rocks</text>
	</svg>`;
    expect(svgTextOf(decodeSvgDataUri(uri))).toBe('WCAG Rocks');
  });
});
