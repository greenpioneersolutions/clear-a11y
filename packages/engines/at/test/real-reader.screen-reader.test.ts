import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveConfig, type Finding } from '@clear-a11y/core';
import {
  createPageContext,
  gotoAndSettle,
  launchBrowser,
  memoryArtifactSink,
  silentLogger,
  VIEWPORTS,
  type BrowserSession,
} from '@clear-a11y/browser';
import { startFixtureServer } from '@clear-a11y/test-utils';
import {
  confirmFindings,
  createAtEngine,
  loadGuidepup,
  MAX_CONFIRMED_SPEECH_CHARS,
  readAloud,
  spokenInOrder,
} from '../src/index.js';

/**
 * The real screen reader may only raise confidence on what the deterministic checks and the
 * virtual screen reader found. It needs a desktop session, a headed browser in front and
 * VoiceOver or NVDA set up for automation (`npx @guidepup/setup`), so only the opt-in workflow
 * runs this file.
 */
const PAGES = [
  'at/announcement-redundant.html',
  'at/reading-order.html',
  'at/announcement-order.html',
];

let session: BrowserSession;
let server: Awaited<ReturnType<typeof startFixtureServer>>;
const report: Array<Record<string, unknown>> = [];

beforeAll(async () => {
  session = await launchBrowser({ headless: false });
  server = await startFixtureServer();
  // Warm-up, not asserted: on a freshly started runner VoiceOver can stay on the window's
  // "web content" group for the first page it is moved into, however often it is moved.
  const reader = await loadGuidepup(true, silentLogger);
  const { page, close } = await session.newPage(VIEWPORTS.desktop);
  await gotoAndSettle(page, server.url('blank.html'));
  if (reader) await readAloud(reader, page, 5).catch(() => undefined);
  await close();
}, 120_000);
afterAll(async () => {
  const dir = join(import.meta.dirname, '../test-output/screen-reader');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'confirmations.json'), JSON.stringify(report, null, 2) + '\n');
  await session?.close();
  await server?.close();
});

async function open(path: string, at: Record<string, unknown> = {}) {
  const { page, close } = await session.newPage(VIEWPORTS.desktop);
  const url = server.url(path);
  await gotoAndSettle(page, url);
  const ctx = createPageContext({
    page,
    url,
    viewport: VIEWPORTS.desktop,
    config: resolveConfig({ at: { probeButtons: 0, probeForms: 0, ...at } }),
    artifacts: memoryArtifactSink(),
  });
  return { page, ctx, close };
}

/** True when the reader announced the heading as a heading, not just its words in a title. */
const announcedHeading = (log: readonly string[], heading: string) =>
  log.some((phrase) => /\bheading\b/i.test(phrase) && spokenInOrder([phrase], [heading]));

const brief = (fs: readonly Finding[]) => fs.map((f) => `${f.id} ${f.ruleId} ${f.tier}`).sort();

describe.each(PAGES)('real screen reader on %s', (path) => {
  it('reads the page and only raises confidence on existing findings', async () => {
    const plain = await open(path);
    const findings = await createAtEngine().run(plain.ctx);
    await plain.close();
    expect(findings.length).toBeGreaterThan(0);

    const steps: string[] = [];
    const reader = await loadGuidepup(true, {
      ...silentLogger,
      debug: (message: string) => void steps.push(message),
    });
    expect(reader).toBeDefined();
    const live = await open(path);
    const heading = ((await live.page.locator('h1').first().textContent()) ?? '').trim();
    const log = await readAloud(reader!, live.page, 150);
    await live.close();

    const confirmed = confirmFindings(findings, log, reader!.name);
    // Recorded before the assertions, so a failing run still uploads what the reader said.
    report.push({
      page: path,
      attempt: report.filter((r) => r['page'] === path).length + 1,
      reader: reader!.name,
      heading,
      readThePage: announcedHeading(log, heading),
      steps,
      spoken: log,
      findings: confirmed.map((f) => ({
        ruleId: f.ruleId,
        selector: f.target.selector,
        tier: f.tier,
        confidence: f.confidence,
        confirmedBy: f.evidence.data?.['confirmedBy'] ?? null,
        confirmedSpeech: f.evidence.data?.['confirmedSpeech'] ?? null,
      })),
    });

    // The reader read the page itself, not only the browser's tabs, toolbar or window title.
    expect(heading).not.toBe('');
    expect(announcedHeading(log, heading)).toBe(true);
    expect(brief(confirmed)).toEqual(brief(findings));
    confirmed.forEach((f, i) =>
      expect(f.confidence).toBeGreaterThanOrEqual(findings[i]!.confidence),
    );
    // A confirmed finding keeps the reader's own words, clipped (#398).
    for (const f of confirmed.filter((c) => c.evidence.data?.['confirmedBy'])) {
      const said = f.evidence.data?.['confirmedSpeech'];
      expect(typeof said).toBe('string');
      expect((said as string).length).toBeLessThanOrEqual(MAX_CONFIRMED_SPEECH_CHARS + 40);
    }
  });

  it('with at.guidepup on, the engine reports the same findings as without it', async () => {
    const plain = await open(path);
    const without = await createAtEngine().run(plain.ctx);
    await plain.close();
    const live = await open(path, { guidepup: true, guidepupMaxStops: 150 });
    const withReader = await createAtEngine().run(live.ctx);
    await live.close();
    expect(brief(withReader)).toEqual(brief(without));
  });
});
