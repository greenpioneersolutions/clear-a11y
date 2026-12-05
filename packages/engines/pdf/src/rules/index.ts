import type { RuleMeta } from '@clear-a11y/core';
import { ENGINE_NAME } from '../lib/engine-name.js';

const rule = (r: Omit<RuleMeta, 'engine'>): RuleMeta => ({ ...r, engine: ENGINE_NAME });

/**
 * PDF rules. Each groups the veraPDF PDF/UA-1 checks that fail the same success criterion (see
 * `PDF_UA1_MAP` in lib/mapping.ts). Only `pdf/figure-alt` is a `violation`: a Figure tag is
 * content the author declared meaningful, so a missing alternative fails 1.1.1 with no judgment
 * involved. The others are `likely`, because a PDF can sometimes meet the criterion another way
 * (a title in the document information dictionary, a tab order that already follows the
 * structure).
 *
 * The rules are written here rather than with the rule generator: their seeded barriers live in
 * the fixture PDFs (fixtures/scripts/build-pdfs.mjs), not in one HTML page per rule.
 */
export const rules: RuleMeta[] = [
  rule({
    id: 'pdf/figure-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    title: 'PDF figure without alternative text',
    description:
      'A Figure tag in the PDF has no Alt or ActualText, so screen reader users hear nothing (or only "graphic") where the image is.',
    fix: 'Give every tagged figure alternative text that says what the image shows or does (in Acrobat: Accessibility > Set Alternate Text). Mark purely decorative images as artifacts instead.',
  }),
  rule({
    id: 'pdf/alt-text',
    wcag: ['1.1.1'],
    tier: 'likely',
    title: 'PDF formula, media or annotation without a text alternative',
    description:
      'A formula, media clip or annotation in the PDF has no text alternative, so assistive technology users miss what it shows or says.',
    fix: 'Add an Alt entry to Formula tags and media clips, and a Contents description to annotations.',
  }),
  rule({
    id: 'pdf/untagged',
    wcag: ['1.3.1'],
    tier: 'likely',
    title: 'PDF content is not tagged',
    description:
      'The PDF, or some content in it, is not tagged and not marked as an artifact. Screen readers then guess the reading order and get no headings, lists or tables.',
    fix: 'Export a tagged PDF from the authoring tool (Word: "Document structure tags for accessibility"), or tag it in Acrobat. Mark headers, footers and decoration as artifacts.',
  }),
  rule({
    id: 'pdf/tag-structure',
    wcag: ['1.3.1'],
    tier: 'likely',
    title: 'PDF tag tree is malformed',
    description:
      'The PDF tag tree mixes artifacts with real content, uses custom tags not mapped to standard types, or leaves annotations outside the tag tree, so assistive technology can misread the structure.',
    fix: 'Map custom tags to standard PDF tags (RoleMap), keep artifacts out of tagged content, and nest annotations in Annot tags.',
  }),
  rule({
    id: 'pdf/document-title',
    wcag: ['2.4.2'],
    tier: 'likely',
    title: 'PDF document title is missing or not shown',
    description:
      'The PDF has no title in its metadata, or tells viewers to show the file name instead of the title, so people cannot tell documents apart in tabs, windows and screen reader announcements.',
    fix: 'Set a descriptive document title (File > Properties > Title) and turn on "Show document title" in the initial view (DisplayDocTitle).',
  }),
  rule({
    id: 'pdf/language',
    wcag: ['3.1.1'],
    tier: 'likely',
    title: 'PDF language is not set',
    description:
      'The PDF does not say what language its text is in, so screen readers may read it with the wrong voice and pronunciation.',
    fix: 'Set the document language (File > Properties > Advanced > Language, which sets /Lang in the catalog).',
  }),
  rule({
    id: 'pdf/language-of-parts',
    wcag: ['3.1.2'],
    tier: 'likely',
    title: 'PDF alternative text, bookmark or field has no language',
    description:
      'Alternative text, bookmarks, annotation descriptions or form field names have no language, so screen readers may pronounce them wrongly.',
    fix: 'Set the document language, and a Lang entry on parts written in another language.',
  }),
  rule({
    id: 'pdf/table-structure',
    wcag: ['1.3.1'],
    tier: 'likely',
    title: 'PDF table structure is broken',
    description:
      'A PDF table is not tagged as Table > TR > TH/TD, has rows of different lengths, or has header cells without a scope, so screen reader users cannot tell which header a cell belongs to.',
    fix: 'Tag tables as Table with TR rows of TH and TD cells, give header cells a Scope, and keep rows and columns regular.',
  }),
  rule({
    id: 'pdf/list-structure',
    wcag: ['1.3.1'],
    tier: 'likely',
    title: 'PDF list or table of contents structure is broken',
    description:
      'A PDF list or table of contents is not tagged as L > LI > Lbl/LBody (or TOC > TOCI), so screen readers cannot announce it as a list or say how many items it has.',
    fix: 'Tag lists as L with LI items containing Lbl and LBody, and tables of contents as TOC with TOCI items.',
  }),
  rule({
    id: 'pdf/heading-structure',
    wcag: ['1.3.1'],
    tier: 'likely',
    title: 'PDF headings are inconsistent',
    description:
      'The PDF mixes numbered headings (H1-H6) with unnumbered H tags, skips heading levels in a weakly structured document, or puts several H tags in one section, so heading navigation is unreliable.',
    fix: 'Use H1-H6 tags in order (or H tags nested in sections), not both.',
  }),
  rule({
    id: 'pdf/link',
    wcag: ['2.4.4', '4.1.2'],
    tier: 'likely',
    title: 'PDF link is not tagged or has no description',
    description:
      'A link annotation in the PDF is not inside a Link tag or has no Contents description, so screen readers announce it without a role or a purpose.',
    fix: 'Tag every link with a Link tag that holds the link text and the link annotation, and give the annotation a Contents description of where it goes.',
  }),
  rule({
    id: 'pdf/form-field',
    wcag: ['4.1.2'],
    tier: 'likely',
    title: 'PDF form field has no name',
    description:
      'A PDF form field has no tooltip (TU) or alternative description, or is not inside a Form tag, so screen readers announce it without saying what to enter.',
    fix: 'Give every form field a tooltip that names it (TU), and tag its widget with a Form tag.',
  }),
  rule({
    id: 'pdf/tab-order',
    wcag: ['2.4.3'],
    tier: 'likely',
    title: 'PDF tab order may not follow the structure',
    description:
      'A page with links or form fields does not set its tab order to follow the document structure, so keyboard users may move through them in an order that does not match the reading order.',
    fix: 'Set the tab order of every page with links or fields to "Use document structure" (/Tabs /S).',
  }),
  rule({
    id: 'pdf/wcag-machine',
    wcag: ['1.3.1', '1.4.3', '1.4.4', '1.4.10', '2.4.9', '4.1.2'],
    tier: 'likely',
    title: 'PDF fails a WCAG machine check',
    description:
      "A check of veraPDF's experimental WCAG 2.2 machine profile failed (only when `pdf.profile` points at that profile). The finding's success criterion is the one the check names.",
    fix: 'Follow the veraPDF message in the finding; the check names the success criterion it tests.',
  }),
];

/** Rule metadata by id. */
export const RULES_BY_ID: ReadonlyMap<string, RuleMeta> = new Map(rules.map((r) => [r.id, r]));
