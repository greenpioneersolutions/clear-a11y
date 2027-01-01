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
  confirmWithReaderActions,
  createAtEngine,
  readerPlan,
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

/**
 * Pages whose findings the real reader checks by pressing a control and listening
 * (`confirm-actions.ts`): 4.1.2 states (expanded, pressed, selected, checked) and silent status
 * and error messages (4.1.3).
 */
const ACTION_PAGES = [
  'at/expanded-state-missing.html',
  'at/toggle-state-missing.html',
  'at/toggle-state-not-updated.html',
  'at/state-missing.html',
  'at/state-missing-all-false.html',
  'at/status-message-not-announced.html',
  'at/error-not-announced.html',
];
/**
 * Each barrier page with its correct pattern, which uses the same selectors. The barrier page's
 * findings are checked against the correct pattern, where the reader should say the message or the
 * state after its press: this shows whether the reader's answer to its own press is heard at all.
 */
const CALIBRATION: [string, string][] = [
  ['at/status-message-not-announced.html', 'at/status-message-not-announced-ok.html'],
  ['at/error-not-announced.html', 'at/error-not-announced-ok.html'],
  ['at/expanded-state-missing.html', 'at/expanded-state-missing-ok.html'],
  ['at/toggle-state-not-updated.html', 'at/toggle-state-not-updated-ok.html'],
  // On the correct pattern the first tab is aria-selected="true", so the reader says "selected".
  ['at/state-missing.html', 'at/state-missing-ok.html'],
  ['at/state-missing-all-false.html', 'at/state-missing-ok.html'],
];
/** The probes that find those findings, without the slower field and transient-message probes. */
const ACTION_CONFIG = { probeFields: 0, transientMessages: 0, guidepupMaxStops: 20 };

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

async function open(
  path: string,
  at: Record<string, unknown> = {},
  probes = false,
  log?: (message: string) => void,
) {
  const { page, close } = await session.newPage(VIEWPORTS.desktop);
  const url = server.url(path);
  await gotoAndSettle(page, url);
  const ctx = createPageContext({
    page,
    url,
    viewport: VIEWPORTS.desktop,
    config: resolveConfig({ at: { ...(probes ? {} : { probeButtons: 0, probeForms: 0 }), ...at } }),
    artifacts: memoryArtifactSink(),
    ...(log ? { log: { ...silentLogger, debug: log, info: log, warn: log } } : {}),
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

describe.each(ACTION_PAGES)('real screen reader pressing controls on %s', (path) => {
  it('records what it said; only raises confidence, or lowers a contradicted likely', async () => {
    const plain = await open(path, ACTION_CONFIG, true);
    const without = await createAtEngine().run(plain.ctx);
    await plain.close();
    const steps: string[] = [];
    const live = await open(path, { ...ACTION_CONFIG, guidepup: true }, true, (m) =>
      steps.push(m.slice(0, 1000)),
    );
    const withReader = await createAtEngine().run(live.ctx);
    await live.close();

    // Recorded before the assertions, so a failing run still uploads what the reader said.
    report.push({
      page: path,
      kind: 'press',
      attempt: report.filter((r) => r['page'] === path).length + 1,
      steps: steps.filter((m) => m.startsWith('engine-at:')),
      findings: withReader.map((f) => ({
        ruleId: f.ruleId,
        selector: f.target.selector,
        tier: f.tier,
        confidence: f.confidence,
        confirmedBy: f.evidence.data?.['confirmedBy'] ?? null,
        contradictedBy: f.evidence.data?.['contradictedBy'] ?? null,
        announcement: f.evidence.announcement ?? null,
      })),
    });

    expect(without.length).toBeGreaterThan(0);
    // Never adds or removes a finding. Only a contradicted `likely` changes tier, to needs-review.
    const ids = (fs: readonly Finding[]) => fs.map((f) => `${f.id} ${f.ruleId}`).sort();
    expect(ids(withReader)).toEqual(ids(without));
    const before = new Map(without.map((f) => [f.id, f]));
    for (const f of withReader) {
      const was = before.get(f.id)!;
      if (f.evidence.data?.['contradictedBy']) {
        expect(f.confidence).toBe(was.confidence);
        expect(f.tier).toBe(was.tier === 'likely' ? 'needs-review' : was.tier);
      } else {
        expect(f.tier).toBe(was.tier);
        expect(f.confidence).toBeGreaterThanOrEqual(was.confidence);
      }
      // Chrome calls the focused tab selected when no tab carries aria-selected: not a
      // contradiction of at/state-missing.
      if (f.ruleId === 'at/state-missing' && f.evidence.data?.['implicitSelection'] === true)
        expect(f.evidence.data?.['contradictedBy']).toBeUndefined();
    }
  });
});

describe.each(CALIBRATION)('real screen reader on the correct pattern for %s', (barrier, ok) => {
  it('records what the reader says after pressing the correct pattern', async () => {
    const plain = await open(barrier, ACTION_CONFIG, true);
    const findings = (await createAtEngine().run(plain.ctx)).filter((f) => readerPlan(f));
    await plain.close();
    const steps: string[] = [];
    const reader = await loadGuidepup(true, silentLogger);
    expect(reader).toBeDefined();
    const live = await open(ok);
    const url = server.url(ok);
    const checked = await confirmWithReaderActions(
      reader!,
      live.page,
      findings,
      () => gotoAndSettle(live.page, url),
      { ...silentLogger, debug: (m: string) => void steps.push(m.slice(0, 1000)) },
    );
    await live.close();
    // On a correct pattern the reader must never confirm the barrier: a silence it confirms here
    // would be a log that missed the speech. Contradictions are recorded, not required.
    report.push({
      page: ok,
      kind: 'calibration',
      barrier,
      attempt: report.filter((r) => r['page'] === ok).length + 1,
      steps,
      findings: checked.map((f) => ({
        ruleId: f.ruleId,
        selector: f.target.selector,
        confirmedBy: f.evidence.data?.['confirmedBy'] ?? null,
        contradictedBy: f.evidence.data?.['contradictedBy'] ?? null,
        announcement: f.evidence.announcement ?? null,
      })),
    });
    expect(findings.length).toBeGreaterThan(0);
    expect(checked.filter((f) => f.evidence.data?.['confirmedBy'])).toEqual([]);
  });
});
