import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ExternalSuiteSchema, getSuccessCriterion, LAYERS, RECALL_KINDS } from '@clear-a11y/core';
import {
  actGroup,
  actScope,
  AAA,
  ACT_LAYER_OVERRIDES,
  autocompleteOf,
  buildExternalExpected,
  LAYER_BY_SC,
  PACE_SAMPLE,
  paceScope,
  parseBadReport,
  parseCsv,
  setAutocomplete,
} from '../scripts/external-expected.mjs';
import { externalDir, externalExpectedDir } from './index.js';

const built = buildExternalExpected();
const ids = Object.keys(built);
const notice = readFileSync(join(externalDir, '..', '..', 'NOTICE'), 'utf-8');

describe('external suites', () => {
  it('has one suite file per vendored source', () => {
    expect(readdirSync(externalExpectedDir).sort()).toEqual(ids.map((id) => `${id}.json`).sort());
    expect(
      readdirSync(externalDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort(),
    ).toEqual([...ids].sort());
  });

  it.each(ids)('%s matches what the generator builds from the source list (no drift)', (id) => {
    const onDisk = readFileSync(join(externalExpectedDir, `${id}.json`), 'utf-8');
    expect(onDisk, 'run: node fixtures/scripts/external-expected.mjs').toBe(built[id]);
  });

  it.each(ids)('%s is valid, licensed, attributed and points at vendored pages', (id) => {
    const suite = ExternalSuiteSchema.parse(JSON.parse(built[id] as string));
    const root = join(externalDir, id);
    expect(suite.source.id).toBe(id);
    expect(existsSync(join(root, suite.source.licenseFile)), 'license file').toBe(true);
    expect(existsSync(join(root, 'SOURCE.md')), 'SOURCE.md').toBe(true);
    expect(notice, 'NOTICE attribution').toContain(`fixtures/external/${id}`);
    expect(suite.pages.length).toBeGreaterThan(0);
    for (const page of suite.pages) {
      expect(existsSync(join(root, suite.source.siteDir, page.page)), page.page).toBe(true);
      expect(page.source, page.page).toMatch(/^https:\/\//);
      if (page.correctPattern) expect(page.issues).toEqual([]);
      else expect(page.issues.length, page.page).toBeGreaterThan(0);
      for (const issue of page.issues) {
        expect(issue.source, issue.id).toMatch(/^https:\/\//);
        expect(LAYERS as readonly string[]).toContain(issue.layer);
        for (const sc of [...issue.wcag, ...(page.scope ?? [])]) {
          expect(getSuccessCriterion(sc), `${issue.id}: unknown SC ${sc}`).toBeDefined();
          expect(AAA.has(sc), `${issue.id}: ${sc} is AAA`).toBe(false);
        }
        if (page.scope)
          expect(
            issue.wcag.some((sc) => page.scope?.includes(sc)),
            issue.id,
          ).toBe(true);
        // Split recall (#204, #208): an issue of a criterion in RECALL_KINDS names its kind, and a
        // kind must be one of its primary criterion's kinds.
        const kinds = (RECALL_KINDS as Record<string, Record<string, string>>)[issue.wcag[0] ?? ''];
        if (kinds || issue.kind)
          expect(Object.keys(kinds ?? {}), `${issue.id}: kind "${issue.kind}"`).toContain(
            issue.kind,
          );
      }
    }
    for (const e of suite.excluded) expect(e.reason.length, e.item).toBeGreaterThan(10);
  });

  it('puts every ACT example in the objective or subjective group of its rule (#187)', () => {
    const suite = ExternalSuiteSchema.parse(JSON.parse(built['act-rules'] as string));
    const groups = JSON.parse(
      readFileSync(join(externalDir, 'act-rules', 'rule-groups.json'), 'utf-8'),
    ) as { rules: Record<string, { group: string }> };
    for (const page of suite.pages) {
      const rule = page.page.split('/')[4] as string;
      expect(page.group, page.page).toBe(groups.rules[rule]?.group);
    }
    expect(new Set(suite.pages.map((p) => p.group))).toEqual(new Set(['objective', 'subjective']));
    // Rules whose outcome needs a person: descriptive text, decorative images, media alternatives.
    for (const rule of ['qt1vmo', 'b49b2e', '5effbb', 'c4a8a4', 'e88epe', 'c5a4ea'])
      expect(groups.rules[rule]?.group, rule).toBe('subjective');
    for (const rule of ['23a2a8', '97a4e1', 'afw4f7', '73f2c2', 'b5c3f8'])
      expect(groups.rules[rule]?.group, rule).toBe('objective');
  });

  it('derives an ACT rule group from its input aspects unless an override says why', () => {
    const rules = {
      lang: { group: 'subjective', inputAspects: ['DOM Tree', 'Language'] },
      dom: { group: 'objective', inputAspects: ['DOM Tree'] },
      media: { group: 'subjective', inputAspects: ['Audio output'] },
      wrong: { group: 'objective', inputAspects: ['Language'] },
      excused: { group: 'objective', inputAspects: ['Language'], override: 'measured ratio' },
      needless: { group: 'objective', inputAspects: ['DOM Tree'], override: 'not needed' },
      odd: { group: 'maybe', inputAspects: [] },
    };
    expect(actGroup('lang', rules)).toBe('subjective');
    expect(actGroup('dom', rules)).toBe('objective');
    expect(actGroup('media', rules)).toBe('subjective');
    expect(actGroup('excused', rules)).toBe('objective');
    expect(() => actGroup('wrong', rules)).toThrow(/add an override/);
    expect(() => actGroup('needless', rules)).toThrow(/follows from its input aspects/);
    expect(() => actGroup('odd', rules)).toThrow(/group "maybe"/);
    expect(() => actGroup('missing', rules)).toThrow(/no entry/);
  });

  it('gives every WCAG 2.2 A/AA criterion an expected layer', () => {
    for (const [sc, layer] of Object.entries(LAYER_BY_SC)) {
      expect(getSuccessCriterion(sc), sc).toBeDefined();
      expect(LAYERS as readonly string[]).toContain(layer);
    }
  });

  it('reads a W3C BAD evaluation report row by row', () => {
    const html = `
      <tr class="criterion fail"><td></td><td>1.3.1</td><th><a href="#">Info and Relationships</a></th><td>... <em>(Level A)</em></td><td>Fail</td></tr>
      <tr class="evaluation fail"><td></td><td></td><th>Failures</th><td colspan="2"><ul>
        <li><a href="#">Failure F2</a> - text presentation</li><li>Failure F68 - labels</li></ul></td></tr>
      <tr class="criterion pass"><td></td><td>1.4.6</td><th>Contrast (Enhanced)</th><td><em>(Level AAA)</em></td><td>Pass</td></tr>`;
    expect(parseBadReport(html)).toEqual([
      {
        sc: '1.3.1',
        level: 'A',
        name: 'Info and Relationships',
        status: 'fail',
        failures: ['Failure F2 - text presentation', 'Failure F68 - labels'],
      },
      { sc: '1.4.6', level: 'AAA', name: 'Contrast (Enhanced)', status: 'pass', failures: [] },
    ]);
  });

  it('sets aside ACT passed examples with a checked, unlisted barrier on their only criteria', () => {
    const notes = JSON.parse(
      readFileSync(join(externalDir, 'act-rules', 'scoring.json'), 'utf-8'),
    ) as Record<
      string,
      { rule: string; example: string; unlisted?: Array<{ wcag: string[]; checked: string }> }
    >;
    const suite = ExternalSuiteSchema.parse(JSON.parse(built['act-rules'] as string));
    const paths = Object.keys(notes);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const unlisted = notes[path]?.unlisted ?? [];
      const page = suite.pages.find((p) => p.page.endsWith(path));
      if (page) {
        // Some criteria are left: the unlisted ones are out of the page's scope.
        for (const sc of unlisted.flatMap((u) => u.wcag)) expect(page.scope).not.toContain(sc);
      } else {
        const note = notes[path];
        const entry = suite.excluded.find(
          (e) =>
            e.item.startsWith(`ACT rule ${note?.rule} `) && e.item.endsWith(`: ${note?.example}`),
        );
        expect(entry, path).toBeDefined();
        for (const u of unlisted) expect(entry?.reason).toContain(u.checked);
      }
    }
  });

  it('labels ACT failed examples relabelled in scoring.json with their layer and a reason (#400)', () => {
    const notes = JSON.parse(
      readFileSync(join(externalDir, 'act-rules', 'scoring.json'), 'utf-8'),
    ) as Record<string, { rule: string; example: string; layer?: string; layerReason?: string }>;
    const suite = ExternalSuiteSchema.parse(JSON.parse(built['act-rules'] as string));
    const relabelled = Object.entries(notes).filter(([, n]) => n.layer);
    expect(relabelled.map(([, n]) => `${n.rule} ${n.example}`)).toEqual(
      expect.arrayContaining(['c5a4ea Failed Example 3', 'e7aa44 Failed Example 1']),
    );
    for (const [path, note] of relabelled) {
      expect(ACT_LAYER_OVERRIDES.has(note.layer as string), path).toBe(true);
      expect(note.layerReason?.length, path).toBeGreaterThan(20);
      const page = suite.pages.find((p) => p.page.endsWith(path));
      expect(page?.issues.map((i) => i.layer)).toEqual([note.layer]);
    }
  });

  it('scores the GOV.UK patterns on missing and wrong tokens, one issue per changed field (#208)', () => {
    const suite = ExternalSuiteSchema.parse(JSON.parse(built['govuk-patterns'] as string));
    const passing = suite.pages.filter((p) => p.correctPattern);
    const barriers = suite.pages.filter((p) => !p.correctPattern);
    expect(passing.map((p) => p.page)).toContain('patterns/email-addresses/default/index.html');
    for (const page of barriers)
      expect(page.page, 'barrier copies live under token-removed/ or token-wrong/').toMatch(
        /^token-(removed|wrong)\//,
      );
    for (const page of suite.pages) expect(page.scope).toEqual(['1.3.5']);
    const issues = barriers.flatMap((p) => p.issues.map((i) => ({ page: p.page, ...i })));
    for (const i of issues) {
      expect(i.wcag).toEqual(['1.3.5']);
      expect(i.selector, i.id).toMatch(/^#[a-z0-9-]+$/);
      expect(i.kind, i.id).toBe(i.page.startsWith('token-removed/') ? 'missing' : 'wrong');
      expect(i.source, i.id).toMatch(/^https:\/\/design-system\.service\.gov\.uk\//);
    }
    expect(issues.filter((i) => i.kind === 'missing')).toHaveLength(12);
    expect(issues.filter((i) => i.kind === 'wrong')).toHaveLength(7);
  });

  it('changes only the autocomplete attribute of the named field', () => {
    const html =
      '<label for="email">Email</label><input id="email-hint"><input class="x" id="email" type="email" autocomplete="email"><input id="tel" autocomplete="tel">';
    expect(autocompleteOf(html, 'email')).toBe('email');
    expect(setAutocomplete(html, 'email', null)).toBe(
      '<label for="email">Email</label><input id="email-hint"><input class="x" id="email" type="email"><input id="tel" autocomplete="tel">',
    );
    expect(autocompleteOf(setAutocomplete(html, 'email', 'name'), 'email')).toBe('name');
    expect(autocompleteOf(setAutocomplete(html, 'email', 'name'), 'tel')).toBe('tel');
    expect(() => setAutocomplete(html, 'email-hint', null)).toThrow(/no autocomplete/);
    expect(() => setAutocomplete(html, 'missing', null)).toThrow(/one element/);
    // Long adversarial input: plain index scans, no backtracking.
    const long = `<input id="a"${' autocomplete'.repeat(20000)}>`;
    expect(autocompleteOf(long, 'a')).toBe(null);
  });

  it("scores the PACE sample on its schema checks scored 0, with Table B.1's criteria (#502)", () => {
    const suite = ExternalSuiteSchema.parse(JSON.parse(built['pace'] as string));
    const map = JSON.parse(readFileSync(join(externalDir, 'pace', 'wcag-map.json'), 'utf-8'))
      .checks as Record<string, { wcag: string[]; kind?: string }>;
    expect(PACE_SAMPLE).toEqual({ condition: 'Unguided', variant: 'Unspecified', rep: 1 });
    expect(suite.pages.length).toBeGreaterThan(250);
    for (const page of suite.pages) {
      expect(page.page, 'sampled path').toMatch(
        /^[a-z0-9.-]+\/[^/]+\/cond_001\/G1\/C\d\d\/rep_01\//,
      );
      expect(page.scope?.length, page.page).toBeGreaterThan(0);
      expect(page.source).toBe('https://doi.org/10.5281/zenodo.21303068');
      for (const issue of page.issues) {
        const check = issue.id.split('/').pop()?.toUpperCase().replace(/-/g, '_') ?? '';
        expect(map[check]?.wcag, issue.id).toEqual(issue.wcag);
        expect(issue.selector, 'the per-check file names no element').toBe('*');
        expect(issue.description, issue.id).toContain('scored 0');
        expect(issue.kind).toBe(map[check]?.kind);
      }
    }
    // Never scored: checks Table B.1 maps to no criterion, partial scores, and not-applicable 2s.
    const ids = suite.pages.flatMap((p) => p.issues.map((i) => i.id));
    expect(ids.some((id) => /doc-valid-html|id-uniqueness/.test(id))).toBe(false);
    expect(suite.excluded.some((e) => e.item.startsWith('DOC_VALID_HTML'))).toBe(true);
    expect(suite.excluded.some((e) => e.item.includes('scored 1'))).toBe(true);
    expect(suite.excluded.some((e) => e.item.includes(', not applicable ('))).toBe(true);
  });

  it('scopes a PACE output to its checks, leaving out criteria a partial check shares', () => {
    expect(
      paceScope([
        { score: 2, wcag: ['4.1.2'] },
        { score: 1, wcag: ['3.3.2', '1.3.1'] },
        { score: 2, wcag: ['1.3.1', '4.1.2'] },
      ]),
    ).toEqual(['4.1.2']);
    expect(
      paceScope([
        { score: 0, wcag: ['1.3.1', '3.3.2', '4.1.2'] },
        { score: 1, wcag: ['3.3.2', '1.3.1'] },
      ]),
    ).toEqual(['1.3.1', '3.3.2', '4.1.2']);
    expect(paceScope([{ score: 1, wcag: ['3.3.2'] }])).toEqual([]);
  });

  it('parses CSV with quoted fields, doubled quotes and CRLF, one character at a time', () => {
    expect(parseCsv('\ufeffa,b,c\r\n1,"x, ""y""",\n"multi\nline",2,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, "y"', ''],
      ['multi\nline', '2', '3'],
    ]);
    expect(() => parseCsv('a,"open')).toThrow(/unterminated/);
    // Long adversarial input: a linear scan, no backtracking.
    const long = `${'"",'.repeat(50000)}\n`;
    expect(parseCsv(long)[0]).toHaveLength(50001);
  });

  it("keeps only an ACT rule's A/AA conformance requirements", () => {
    expect(
      actScope({
        ruleAccessibilityRequirements: {
          'wcag20:2.4.4': { forConformance: true },
          'wcag20:2.4.9': { forConformance: true },
          'wcag20:4.1.2': { forConformance: true },
          'wcag20:1.3.1': {},
          'wcag-technique:H30': { forConformance: false },
        },
      }),
    ).toEqual(['2.4.4', '4.1.2']);
    expect(actScope({ ruleAccessibilityRequirements: null })).toEqual([]);
  });
});
