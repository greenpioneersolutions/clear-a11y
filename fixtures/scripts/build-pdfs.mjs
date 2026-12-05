#!/usr/bin/env node
// Builds the fixture PDFs in fixtures/site/pdf/ from scratch, with no dependencies, so every byte
// is ours (no third-party font or document licence) and the files are reproducible:
//
//   node fixtures/scripts/build-pdfs.mjs          # write the PDFs
//   node fixtures/scripts/build-pdfs.mjs --check  # exit 1 if a checked-in PDF is out of date
//
// - accessible.pdf: a tagged PDF that passes veraPDF's PDF/UA-1 profile (title, language,
//   structure tree, heading, paragraph, figure with alt text, a tagged link with a description).
// - barriers.pdf: two pages with known failures (see fixtures/expected-pdf/barriers.json).
//
// Text uses a tiny self-made Type 3 font: every printable ASCII character is drawn as a block. A
// Type 3 font counts as embedded, and its ToUnicode map lets screen readers and validators read
// the real text, which is all these fixtures need.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'pdf');

/** A PDF under construction: numbered objects, written with a correct xref table. */
class Pdf {
  objects = [];
  /** Reserves an object number, so objects can refer to each other before they are written. */
  ref() {
    this.objects.push(null);
    return this.objects.length;
  }
  set(n, body) {
    this.objects[n - 1] = body;
    return n;
  }
  add(body) {
    return this.set(this.ref(), body);
  }
  stream(dict, data) {
    const bytes = Buffer.from(data, 'latin1');
    return `<< ${dict} /Length ${bytes.length} >>\nstream\n${data}\nendstream`;
  }
  build(root) {
    const parts = ['%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'];
    let offset = Buffer.byteLength(parts[0], 'latin1');
    const offsets = [];
    this.objects.forEach((body, i) => {
      if (body === null) throw new Error(`object ${i + 1} was reserved but never written`);
      const text = `${i + 1} 0 obj\n${body}\nendobj\n`;
      offsets.push(offset);
      parts.push(text);
      offset += Buffer.byteLength(text, 'latin1');
    });
    const id = createHash('md5').update(parts.join(''), 'latin1').digest('hex');
    const xref = [
      'xref',
      `0 ${this.objects.length + 1}`,
      '0000000000 65535 f ',
      ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `),
      'trailer',
      `<< /Size ${this.objects.length + 1} /Root ${root} 0 R /ID [<${id}> <${id}>] >>`,
      'startxref',
      String(offset),
      '%%EOF',
      '',
    ].join('\n');
    return Buffer.from(parts.join('') + xref, 'latin1');
  }
}

const pdfString = (s) => `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;

/** The self-made Type 3 font: printable ASCII, each glyph a 500 x 700 block, space empty. */
function addFont(pdf) {
  const space = pdf.add(pdf.stream('', '600 0 0 0 0 0 d1'));
  const block = pdf.add(pdf.stream('', '600 0 50 0 550 700 d1\n50 0 500 700 re f'));
  const codes = [];
  for (let c = 32; c <= 126; c++) codes.push(c);
  const name = (c) => `g${c}`;
  const toUnicode = pdf.add(
    pdf.stream(
      '',
      [
        '/CIDInit /ProcSet findresource begin',
        '12 dict begin',
        'begincmap',
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
        '/CMapName /Adobe-Identity-UCS def',
        '/CMapType 2 def',
        '1 begincodespacerange',
        '<00> <FF>',
        'endcodespacerange',
        '1 beginbfrange',
        '<20> <7E> <0020>',
        'endbfrange',
        'endcmap',
        'CMapName currentdict /CMap defineresource pop',
        'end',
        'end',
      ].join('\n'),
    ),
  );
  return pdf.add(
    [
      '<< /Type /Font /Subtype /Type3 /Name /F1',
      '/FontBBox [0 0 600 700] /FontMatrix [0.001 0 0 0.001 0 0]',
      `/CharProcs << ${codes.map((c) => `/${name(c)} ${c === 32 ? space : block} 0 R`).join(' ')} >>`,
      `/Encoding << /Type /Encoding /Differences [32 ${codes.map((c) => `/${name(c)}`).join(' ')}] >>`,
      `/FirstChar 32 /LastChar 126 /Widths [${codes.map(() => 600).join(' ')}]`,
      `/ToUnicode ${toUnicode} 0 R /Resources << >> >>`,
    ].join('\n'),
  );
}

function addMetadata(pdf, { title, lang }) {
  const xmp = [
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">',
    ...(title
      ? [
          `<dc:title><rdf:Alt><rdf:li xml:lang="${lang ?? 'x-default'}">${title}</rdf:li></rdf:Alt></dc:title>`,
        ]
      : []),
    '<pdfuaid:part>1</pdfuaid:part>',
    '</rdf:Description>',
    '</rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ].join('\n');
  return pdf.add(pdf.stream('/Type /Metadata /Subtype /XML', xmp));
}

/**
 * Text and drawing helpers for one page's content stream. `tagged(tag, mcid, body)` wraps content
 * in a marked-content sequence; `artifact(body)` marks decoration; anything else is untagged.
 */
const text = (x, y, size, s) => `BT /F1 ${size} Tf ${x} ${y} Td ${pdfString(s)} Tj ET`;
const tagged = (tag, mcid, body) => `/${tag} << /MCID ${mcid} >> BDC\n${body}\nEMC`;
const artifact = (body) => `/Artifact BMC\n${body}\nEMC`;
const chart = (x, y) =>
  [
    `0.2 0.4 0.8 rg ${x} ${y} 40 60 re f`,
    `${x + 50} ${y} 40 100 re f`,
    `${x + 100} ${y} 40 140 re f`,
    '0 g',
  ].join('\n');

/**
 * Writes the document: `pages` is a list of { content, mcids: [structElem refs by MCID],
 * annots: [annotation refs], tabs }. Returns the catalog object number.
 */
function finish(pdf, { pages, structRoot, parentTree, lang, displayDocTitle, metadata, font }) {
  const pagesRef = pdf.ref();
  const pageRefs = pages.map((p) => {
    const content = pdf.add(pdf.stream('', p.content));
    return pdf.set(
      p.ref,
      [
        `<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 612 792]`,
        `/Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R`,
        p.structParents !== undefined ? `/StructParents ${p.structParents}` : '',
        p.annots?.length ? `/Annots [${p.annots.map((a) => `${a} 0 R`).join(' ')}]` : '',
        p.tabs ? `/Tabs /${p.tabs}` : '',
        '>>',
      ].join(' '),
    );
  });
  pdf.set(
    pagesRef,
    `<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`,
  );
  const parentTreeRef = pdf.add(
    `<< /Nums [${parentTree.map(([key, value]) => `${key} ${value}`).join(' ')}] >>`,
  );
  pdf.set(
    structRoot.ref,
    `<< /Type /StructTreeRoot /K ${structRoot.kids} /ParentTree ${parentTreeRef} 0 R /ParentTreeNextKey ${parentTree.length} >>`,
  );
  return pdf.add(
    [
      `<< /Type /Catalog /Pages ${pagesRef} 0 R /StructTreeRoot ${structRoot.ref} 0 R`,
      '/MarkInfo << /Marked true >>',
      `/Metadata ${metadata} 0 R`,
      lang ? `/Lang ${pdfString(lang)}` : '',
      `/ViewerPreferences << /DisplayDocTitle ${displayDocTitle} >>`,
      '>>',
    ].join(' '),
  );
}

/** Adds a structure element; `kids` is the raw /K value. */
function elem(pdf, ref, { type, parent, page, kids, alt }) {
  return pdf.set(
    ref,
    [
      `<< /Type /StructElem /S /${type} /P ${parent} 0 R`,
      page ? `/Pg ${page} 0 R` : '',
      `/K ${kids}`,
      alt ? `/Alt ${pdfString(alt)}` : '',
      '>>',
    ].join(' '),
  );
}

function accessible() {
  const pdf = new Pdf();
  const font = addFont(pdf);
  const metadata = addMetadata(pdf, { title: 'Annual report 2026', lang: 'en-GB' });
  const root = pdf.ref();
  const doc = pdf.ref();
  const page = pdf.ref();
  const [h1, p, fig, linkP, link] = [pdf.ref(), pdf.ref(), pdf.ref(), pdf.ref(), pdf.ref()];
  const annot = pdf.add(
    [
      '<< /Type /Annot /Subtype /Link /Rect [72 560 400 576] /Border [0 0 0]',
      `/Contents ${pdfString('Read the full accounts on our website')}`,
      '/A << /S /URI /URI (https://example.com/accounts) >>',
      `/StructParent 1 /P ${page} 0 R >>`,
    ].join(' '),
  );
  elem(pdf, h1, { type: 'H1', parent: doc, page, kids: '0' });
  elem(pdf, p, { type: 'P', parent: doc, page, kids: '1' });
  elem(pdf, fig, {
    type: 'Figure',
    parent: doc,
    page,
    kids: '2',
    alt: 'Bar chart: sales grew each quarter, from 60 to 140 units.',
  });
  elem(pdf, linkP, { type: 'P', parent: doc, page, kids: `[${link} 0 R]` });
  elem(pdf, link, {
    type: 'Link',
    parent: linkP,
    page,
    kids: `[3 << /Type /OBJR /Obj ${annot} 0 R >>]`,
  });
  elem(pdf, doc, {
    type: 'Document',
    parent: root,
    kids: `[${[h1, p, fig, linkP].map((r) => `${r} 0 R`).join(' ')}]`,
  });
  const content = [
    tagged('H1', 0, text(72, 720, 24, 'Annual report 2026')),
    tagged('P', 1, text(72, 690, 12, 'Sales grew in every quarter this year.')),
    tagged('Figure', 2, chart(72, 590 - 160)),
    tagged('Link', 3, text(72, 564, 12, 'Read the full accounts')),
    artifact(text(72, 40, 9, 'Page 1')),
  ].join('\n');
  const catalog = finish(pdf, {
    font,
    metadata,
    lang: 'en-GB',
    displayDocTitle: true,
    structRoot: { ref: root, kids: `${doc} 0 R` },
    parentTree: [
      [0, `[${h1} 0 R ${p} 0 R ${fig} 0 R ${link} 0 R]`],
      [1, `${link} 0 R`],
    ],
    pages: [{ ref: page, content, structParents: 0, annots: [annot], tabs: 'S' }],
  });
  return pdf.build(catalog);
}

/**
 * Seeded failures (fixtures/expected-pdf/barriers.json):
 * - no document title in the metadata, and the viewer shows the file name (2.4.2);
 * - no document language (3.1.1);
 * - page 1: a link annotation without a description, and no tab order set for the page (2.4.4, 2.4.3);
 * - page 2: a figure with no alt text (1.1.1) and a paragraph that is not tagged at all (1.3.1);
 * - page 2: a table whose cells are not in rows (1.3.1).
 */
function barriers() {
  const pdf = new Pdf();
  const font = addFont(pdf);
  const metadata = addMetadata(pdf, {});
  const root = pdf.ref();
  const doc = pdf.ref();
  const page1 = pdf.ref();
  const page2 = pdf.ref();
  const [h1, p, linkP, link, h2, fig, table, td1, td2] = Array.from({ length: 9 }, () => pdf.ref());
  const annot = pdf.add(
    [
      '<< /Type /Annot /Subtype /Link /Rect [72 650 300 666] /Border [0 0 0]',
      '/A << /S /URI /URI (https://example.com/apply) >>',
      `/StructParent 2 /P ${page1} 0 R >>`,
    ].join(' '),
  );
  elem(pdf, h1, { type: 'H1', parent: doc, page: page1, kids: '0' });
  elem(pdf, p, { type: 'P', parent: doc, page: page1, kids: '1' });
  elem(pdf, linkP, { type: 'P', parent: doc, page: page1, kids: `[${link} 0 R]` });
  elem(pdf, link, {
    type: 'Link',
    parent: linkP,
    page: page1,
    kids: `[2 << /Type /OBJR /Obj ${annot} 0 R >>]`,
  });
  elem(pdf, h2, { type: 'H2', parent: doc, page: page2, kids: '0' });
  elem(pdf, fig, { type: 'Figure', parent: doc, page: page2, kids: '1' });
  elem(pdf, table, {
    type: 'Table',
    parent: doc,
    page: page2,
    kids: `[${td1} 0 R ${td2} 0 R]`,
  });
  elem(pdf, td1, { type: 'TD', parent: table, page: page2, kids: '2' });
  elem(pdf, td2, { type: 'TD', parent: table, page: page2, kids: '3' });
  elem(pdf, doc, {
    type: 'Document',
    parent: root,
    kids: `[${[h1, p, linkP, h2, fig, table].map((r) => `${r} 0 R`).join(' ')}]`,
  });
  const content1 = [
    tagged('H1', 0, text(72, 720, 24, 'Grant application guide')),
    tagged('P', 1, text(72, 690, 12, 'Apply before the end of March.')),
    tagged('Link', 2, text(72, 654, 12, 'Click here')),
  ].join('\n');
  const content2 = [
    tagged('H2', 0, text(72, 720, 18, 'How grants were spent')),
    tagged('Figure', 1, chart(72, 520)),
    text(72, 480, 12, 'This paragraph was never tagged.'),
    tagged('TD', 2, text(72, 440, 12, 'Training')),
    tagged('TD', 3, text(250, 440, 12, '40 percent')),
  ].join('\n');
  const catalog = finish(pdf, {
    font,
    metadata,
    displayDocTitle: false,
    structRoot: { ref: root, kids: `${doc} 0 R` },
    parentTree: [
      [0, `[${h1} 0 R ${p} 0 R ${link} 0 R]`],
      [1, `[${h2} 0 R ${fig} 0 R ${td1} 0 R ${td2} 0 R]`],
      [2, `${link} 0 R`],
    ],
    pages: [
      { ref: page1, content: content1, structParents: 0, annots: [annot] },
      { ref: page2, content: content2, structParents: 1 },
    ],
  });
  return pdf.build(catalog);
}

const files = { 'accessible.pdf': accessible(), 'barriers.pdf': barriers() };
const check = process.argv.includes('--check');
let stale = 0;
mkdirSync(OUT, { recursive: true });
for (const [name, bytes] of Object.entries(files)) {
  const path = join(OUT, name);
  if (check) {
    let current;
    try {
      current = readFileSync(path);
    } catch {
      current = undefined;
    }
    if (!current?.equals(bytes)) {
      console.error(`${path} is out of date: run node fixtures/scripts/build-pdfs.mjs`);
      stale++;
    }
  } else {
    writeFileSync(path, bytes);
    console.log(`wrote ${path} (${bytes.length} bytes)`);
  }
}
process.exit(stale ? 1 : 0);
