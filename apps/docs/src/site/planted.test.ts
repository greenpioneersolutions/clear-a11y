import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_PAGES } from './pages.ts';
import {
  comparePlanted,
  DEMO_PAGES,
  PLANTED,
  type PlantedProblem,
  type ScannedFinding,
} from './planted.ts';

const pagesDir = join(import.meta.dirname, '..', 'pages');
/** The page's source: `<name>.astro`, or `<name>/index.astro` for a section with pages under it. */
const pageSource = (path: string) => {
  if (path === '') return readFileSync(join(pagesDir, 'index.astro'), 'utf-8');
  const flat = join(pagesDir, `${path.slice(0, -1)}.astro`);
  return readFileSync(existsSync(flat) ? flat : join(pagesDir, path, 'index.astro'), 'utf-8');
};

const finding = (ruleId: string, tier: string, selector: string): ScannedFinding => ({
  ruleId,
  tier,
  target: { selector },
});

const sample: PlantedProblem[] = [
  {
    id: 'a',
    page: 'p/',
    wcag: ['1.4.3'],
    top25: 1,
    what: 'Faint text.',
    why: 'Common.',
    found: true,
    findings: [{ ruleId: 'static/color-contrast', tier: 'violation', selector: '#planted-a' }],
  },
  {
    id: 'b',
    page: 'p/',
    wcag: ['2.4.6'],
    top25: 15,
    what: 'Vague heading.',
    why: 'Only a person finds it today.',
    found: false,
    findings: [
      { ruleId: 'ai/descriptive-headings-labels', tier: 'likely', selector: '#planted-b' },
    ],
  },
  {
    id: 'c',
    page: 'q/',
    wcag: ['2.4.7'],
    top25: 6,
    what: 'No focus ring.',
    why: 'Common.',
    found: true,
    findings: [{ ruleId: 'keyboard/focus-not-visible', tier: 'violation', selector: '#planted-c' }],
  },
];
const clean = { unexpected: [], missing: [], nowFound: [] };

describe('comparePlanted', () => {
  it('passes when the scan finds exactly the planted problems, at any number of sizes', () => {
    const contrast = finding('static/color-contrast', 'violation', '#planted-a');
    expect(comparePlanted('p/', [contrast, contrast], sample)).toEqual(clean);
  });

  it('fails when a planted problem is no longer found (removed, or detection regressed)', () => {
    expect(comparePlanted('p/', [], sample)).toEqual({
      ...clean,
      missing: ['violation static/color-contrast #planted-a'],
    });
  });

  it('fails when an unplanned finding appears', () => {
    const findings = [
      finding('static/color-contrast', 'violation', '#planted-a'),
      finding('at/link-text-generic', 'likely', 'main > p > a'),
    ];
    expect(comparePlanted('p/', findings, sample)).toEqual({
      ...clean,
      unexpected: ['likely at/link-text-generic main > p > a'],
    });
  });

  it('fails when a planted problem is found at another tier or on another element', () => {
    expect(
      comparePlanted(
        'p/',
        [finding('static/color-contrast', 'needs-review', '#planted-a')],
        sample,
      ),
    ).toEqual({
      ...clean,
      unexpected: ['needs-review static/color-contrast #planted-a'],
      missing: ['violation static/color-contrast #planted-a'],
    });
    expect(
      comparePlanted('p/', [finding('static/color-contrast', 'violation', '#other')], sample),
    ).toEqual({
      ...clean,
      unexpected: ['violation static/color-contrast #other'],
      missing: ['violation static/color-contrast #planted-a'],
    });
  });

  it('fails when a problem listed as not found starts being found, so the list is updated', () => {
    const findings = [
      finding('static/color-contrast', 'violation', '#planted-a'),
      finding('ai/descriptive-headings-labels', 'likely', '#planted-b'),
    ];
    expect(comparePlanted('p/', findings, sample)).toEqual({
      ...clean,
      nowFound: ['likely ai/descriptive-headings-labels #planted-b'],
    });
  });

  it('only counts the problems planted on the page it checks', () => {
    expect(
      comparePlanted(
        'q/',
        [finding('keyboard/focus-not-visible', 'violation', '#planted-c')],
        sample,
      ),
    ).toEqual(clean);
    expect(comparePlanted('elsewhere/', [], sample)).toEqual(clean);
    expect(
      comparePlanted(
        'elsewhere/',
        [finding('static/color-contrast', 'violation', '#planted-a')],
        sample,
      ),
    ).toEqual({ ...clean, unexpected: ['violation static/color-contrast #planted-a'] });
  });
});

describe('the planted problems (ADR 0033)', () => {
  it('are allowed on the marketing pages only, which are exactly the site map’s pages', () => {
    expect([...DEMO_PAGES].sort()).toEqual(SITE_PAGES.map((p) => p.path).sort());
    for (const p of PLANTED) expect(DEMO_PAGES, p.id).toContain(p.page);
  });

  it('number 8 to 12, with at least one a person finds and Clear A11Y does not yet', () => {
    expect(PLANTED.length).toBeGreaterThanOrEqual(8);
    expect(PLANTED.length).toBeLessThanOrEqual(12);
    expect(PLANTED.some((p) => !p.found)).toBe(true);
  });

  it('have unique ids, come from the Top 25, and say what is wrong and why', () => {
    expect(new Set(PLANTED.map((p) => p.id)).size).toBe(PLANTED.length);
    for (const p of PLANTED) {
      expect(p.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(p.top25, p.id).toBeGreaterThanOrEqual(1);
      expect(p.top25, p.id).toBeLessThanOrEqual(25);
      expect(p.wcag.length, p.id).toBeGreaterThan(0);
      expect(p.what.length, p.id).toBeGreaterThan(20);
      expect(p.why.length, p.id).toBeGreaterThan(20);
      expect(p.findings.length, p.id).toBeGreaterThan(0);
    }
  });

  it('are marked in the page source, on an element with the id each finding targets', () => {
    for (const p of PLANTED) {
      const source = pageSource(p.page);
      // A Band heading is marked with its `planted` prop, which sets both attributes.
      const bandHeading = source.includes(`planted="${p.id}"`);
      if (!bandHeading) expect(source, p.id).toContain(`data-planted="${p.id}"`);
      for (const f of p.findings) {
        const id = /^#([\w-]+)$/.exec(f.selector)?.[1];
        expect(id, `${p.id}: target a planted element by its id`).toMatch(/^planted-/);
        if (bandHeading && id === `planted-${p.id}`) continue;
        expect(source, p.id).toContain(`id="${id}"`);
      }
    }
  });

  it('never list an AI rule as found: AI findings need a provider, and CI runs with none', () => {
    for (const p of PLANTED.filter((q) => q.found)) {
      for (const f of p.findings) expect(f.ruleId, p.id).not.toMatch(/^(ai|persona)\//);
    }
  });
});
