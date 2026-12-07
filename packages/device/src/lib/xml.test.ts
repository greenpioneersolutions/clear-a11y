import { decodeEntities, parseXml, stripSpecialSections } from './xml.js';

describe('parseXml', () => {
  it('parses nesting, attributes and self-closing elements', () => {
    const root = parseXml(
      `<?xml version="1.0" encoding="UTF-8"?><hierarchy rotation="0"><node text="A" bounds="[0,0][1,1]"><node text='B'/></node><node/></hierarchy>`,
    );
    expect(root.name).toBe('hierarchy');
    expect(root.attributes).toEqual({ rotation: '0' });
    expect(root.children).toHaveLength(2);
    expect(root.children[0].attributes.text).toBe('A');
    expect(root.children[0].children[0].attributes.text).toBe('B');
  });

  it('decodes entities in attribute values', () => {
    const root = parseXml('<a label="Tom &amp; Jerry &lt;3 &#233;&#x41;"/>');
    expect(root.attributes.label).toBe('Tom & Jerry <3 éA');
  });

  it('skips comments and CDATA', () => {
    const root = parseXml('<a><!-- <b/> --><![CDATA[<c/>]]><d/></a>');
    expect(root.children.map((c) => c.name)).toEqual(['d']);
  });

  it('throws on unbalanced or empty documents', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/Malformed XML/);
    expect(() => parseXml('<a>')).toThrow(/not closed/);
    expect(() => parseXml('')).toThrow(/no root/);
    expect(() => parseXml('<a/><b/>')).toThrow(/more than one root/);
  });
});

describe('decodeEntities', () => {
  it('drops unknown or out-of-range references instead of expanding them', () => {
    expect(decodeEntities('&#x110000;x')).toBe('x');
    expect(decodeEntities('&nbsp;')).toBe('&nbsp;');
  });
});

describe('stripSpecialSections', () => {
  it('removes processing instructions, comments, CDATA and the doctype, any case', () => {
    expect(
      stripSpecialSections(
        '<?xml version="1.0"?><!doctype x><a><!-- <b/> --><![CDATA[<c/>]]><d/></a>',
      ),
    ).toBe('<a><d/></a>');
  });

  it('keeps ordinary tags and text, and drops an unterminated section to the end', () => {
    expect(stripSpecialSections('a < b <x/>')).toBe('a < b <x/>');
    expect(stripSpecialSections('<a/><!-- never closed <b/>')).toBe('<a/>');
  });

  it('stays correct on many repeated openers', () => {
    expect(stripSpecialSections('<?'.repeat(50_000))).toBe('');
    expect(stripSpecialSections(`<r>${'<!-'.repeat(10_000)}</r>`)).toBe(
      `<r>${'<!-'.repeat(10_000)}</r>`,
    );
  });
});
