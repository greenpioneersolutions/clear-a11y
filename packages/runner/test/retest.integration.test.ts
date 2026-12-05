import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStaticServer, type StaticServer } from '@clear-a11y/browser';
import {
  createFinding,
  ScanResultSchema,
  type RetestItem,
  type RetestStatus,
  type ScanResult,
} from '@clear-a11y/core';
import { fixturesSiteDir } from '@clear-a11y/test-utils';
import { retest, scan, scanRepo } from '../src/index.js';

const config = { output: { screenshots: false } };
// The engines the retest fixture is built for. Pinned, so an engine added later (voice control, for
// one) can't change which findings the fixture's previous report holds.
const only = ['static', 'keyboard', 'at'];

describe('retest (integration)', () => {
  let dir: string;
  let server: StaticServer;
  let url: string;
  let before: ScanResult;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clear-a11y-retest-'));
    // One URL, two versions: scan the page before the fixes, then swap in the fixed page.
    await cp(join(fixturesSiteDir(), 'retest', 'before.html'), join(dir, 'wishlist.html'));
    server = await startStaticServer({ root: dir });
    url = server.url('/wishlist.html');
    before = await scan({ targets: [url], config, only, states: false });
    await cp(join(fixturesSiteDir(), 'retest', 'after.html'), join(dir, 'wishlist.html'));
  }, 120_000);

  afterAll(async () => {
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  });

  const statusOf = (items: readonly RetestItem[], selector: string): RetestItem => {
    const found = items.find((i) => i.previous.target.selector === selector);
    if (!found) throw new Error(`no retest item for ${selector}`);
    return found;
  };

  it('gives every previous finding a status, with fix checks and relocation', async () => {
    expect(before.findings.map((f) => f.target.selector).sort()).toEqual(
      ['#email', '#notify', '#print', '#promo', '#save', '#share', '#wishlist'].sort(),
    );
    // A finding on a page that no longer loads, and a manual finding from a guided review.
    const unreachable = createFinding({
      ...before.findings.find((f) => f.target.selector === '#print')!,
      id: undefined,
      page: { url: 'http://127.0.0.1:9/gone.html' },
    });
    const manual = createFinding({
      ruleId: 'manual/instructions-unclear',
      wcag: ['3.3.2'],
      tier: 'likely',
      confidence: 1,
      engine: 'human',
      page: { url },
      target: { selector: '#email', name: 'Get price alerts by email' },
      message: 'It is not clear how often price alerts are sent.',
    });
    const previous: ScanResult = {
      ...before,
      findings: [...before.findings, unreachable],
      pages: [...before.pages, { url: unreachable.page.url, viewport: 'desktop', states: [] }],
    };

    const result = await retest({
      previous,
      previousFile: '/some/where/report.json',
      review: { file: 'review-session.json', findings: [manual] },
      config,
      only,
      states: false,
    });

    expect(ScanResultSchema.safeParse(result).success).toBe(true);
    const r = result.retest!;
    expect(r.previous).toMatchObject({
      file: 'report.json',
      startedAt: before.startedAt,
      tool: before.tool,
      findings: 8,
      review: 'review-session.json',
      manualFindings: 1,
    });

    const expected: Record<string, RetestStatus> = {
      '#save': 'resolved',
      '#wishlist': 'resolved-differently',
      '#notify': 'still-open',
      '#share': 'changed',
      '#print': 'still-open',
      '#promo': 'element-removed',
      '#email': 'resolved',
    };
    const site = r.items.filter((i) => i.previous.page.url === url && !i.manual);
    for (const [selector, status] of Object.entries(expected))
      expect(`${selector}: ${statusOf(site, selector).status}`).toBe(`${selector}: ${status}`);

    const save = statusOf(site, '#save');
    expect(save.locatedBy).toBe('selector');
    expect(save.checks.map((c) => [c.id, c.passed])).toEqual([
      ['focusable', true],
      ['role', true],
      ['enter', true],
      ['space', true],
      ['native', true],
    ]);

    const wishlist = statusOf(site, '#wishlist');
    expect(wishlist.locatedBy).toBe('text');
    expect(wishlist.currentSelector).not.toBe('#wishlist');
    expect(wishlist.note).toMatch(/instead of a native control/);

    const notify = statusOf(site, '#notify');
    expect(notify.checks.find((c) => c.id === 'enter')?.passed).toBe(false);
    expect(notify.note).toMatch(/fix checks show the problem is still there/);

    const share = statusOf(site, '#share');
    expect(share.note).toContain('at/role-missing');
    expect(share.currentFindingIds).toHaveLength(1);

    expect(statusOf(site, '#promo').question).toMatch(/removed .* on purpose/);
    expect(statusOf(site, '#email').checks).toEqual([]);

    const gone = r.items.find((i) => i.previous.page.url === unreachable.page.url)!;
    expect(gone.status).toBe('not-verifiable');
    const manualItem = r.items.find((i) => i.manual)!;
    expect(manualItem).toMatchObject({ status: 'not-verifiable', manual: true });
    expect(manualItem.question).toMatch(/^Is this fixed/);

    expect(r.counts).toEqual({
      resolved: 2,
      'resolved-differently': 1,
      'still-open': 2,
      changed: 1,
      'element-removed': 1,
      'not-verifiable': 2,
    });
    // The role-missing finding on #share was not in the previous report.
    expect(r.newFindingIds).toEqual(share.currentFindingIds);
    expect(result.targets).toEqual(before.targets);
  });

  it('scan --previous: compares a scan of the given targets with the previous report', async () => {
    const result = await retest({
      previous: before,
      previousFile: 'report.json',
      targets: [url],
      config,
      only: ['static'],
      states: false,
    });
    const r = result.retest!;
    expect(statusOf(r.items, '#email').status).toBe('resolved');
    // The keyboard engine did not run, so its findings can't be re-checked.
    expect(statusOf(r.items, '#print')).toMatchObject({ status: 'not-verifiable' });
  });
});

describe('retest of a repo report (integration)', () => {
  let repo: string;
  beforeAll(async () => {
    repo = await mkdtemp(join(tmpdir(), 'clear-a11y-retest-repo-'));
    await cp(join(fixturesSiteDir(), '..', 'repos', 'react-sample'), repo, { recursive: true });
  });
  afterAll(() => rm(repo, { recursive: true, force: true }));

  it('matches source findings by file and line, and spots fixes and removed files', async () => {
    const before = (await scanRepo({ path: repo })).result;
    const card = before.findings.find((f) => f.source?.file === 'src/components/ProductCard.tsx');
    expect(card).toBeDefined();
    const file = join(repo, 'src', 'components', 'ProductCard.tsx');
    const original = await readFile(file, 'utf-8');
    // Two lines added at the top shift every finding: matching must tolerate it.
    await writeFile(file, `// edited\n// again\n${original}`);
    const result = await retest({ previous: before, previousFile: 'report.json' });
    const r = result.retest!;
    const sameFile = r.items.filter(
      (i) => i.previous.source?.file === 'src/components/ProductCard.tsx',
    );
    expect(sameFile.length).toBeGreaterThan(0);
    for (const i of sameFile) {
      expect(i.status).toBe('still-open');
      expect(i.locatedBy).toBe('source');
    }
    expect(
      r.newFindingIds.filter((id) => sameFile.some((i) => i.currentFindingIds.includes(id))),
    ).toEqual([]);
  }, 120_000);
});
