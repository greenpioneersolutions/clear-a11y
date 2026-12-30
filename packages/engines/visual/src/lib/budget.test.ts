import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { parseVisualConfig } from './config.js';
import { VisualRun } from './context.js';
import { checkNonTextContrast, checkTextContrast } from './contrast.js';
import { checkHoverContent, HoverMemory } from './hover.js';
import type {
  ContrastCandidate,
  ContrastCandidates,
  HoverTrigger,
  NonTextCandidate,
} from './probe.js';

/**
 * A page context whose `page.evaluate` answers in call order, recording every `reportIncomplete`.
 * Any call past the answers means a check went past the budget. The contrast checks save the
 * page's scroll positions first and put them back last (`SAVE` and `RESTORE`).
 */
function fakeRun(deadline: number, answers: unknown[], state = 'default') {
  const reports: IncompletePageReason[] = [];
  const queue = [...answers];
  const ctx = {
    url: 'https://a.test/',
    state,
    viewport: { name: 'desktop' },
    log: { debug: () => undefined, warn: () => undefined },
    page: {
      evaluate: async () => {
        if (!queue.length) throw new Error('unexpected page.evaluate: the budget was ignored');
        return queue.shift();
      },
    },
    reportIncomplete: (reason: IncompletePageReason) => reports.push(reason),
  } as unknown as PageContext;
  return { run: new VisualRun(ctx, parseVisualConfig(undefined), deadline), reports };
}

const box = { x: 10, y: 10, width: 40, height: 20 };
const SAVE = undefined;
const RESTORE = undefined;
const textCandidate = (color: string): ContrastCandidate => ({
  id: 1,
  selector: '#hero h1',
  clip: box,
  color,
  opacity: 1,
  fontSize: 16,
  fontWeight: 400,
  reason: 'background-image',
  text: 'Summer sale',
});
/** What the probe hands over for text contrast: the candidates, nothing capped or skipped. */
const found = (
  candidates: ContrastCandidate[],
  more: Partial<ContrastCandidates> = {},
): ContrastCandidates => ({ candidates, truncated: false, unmeasured: 0, ...more });
const fieldCandidate: NonTextCandidate = {
  id: 1,
  selector: '#email',
  box,
  borders: { top: 1, right: 1, bottom: 1, left: 1 },
  borderColors: { top: '#ddd', right: '#ddd', bottom: '#ddd', left: '#ddd' },
  shadow: false,
  kind: 'input',
};
const trigger: HoverTrigger = {
  id: 1,
  selector: '#help',
  source: 'css',
  signature: 'css|button.help|',
};
/** Trigger discovery stubbed out: it reads the page in many steps (#211). */
const discovered = (list: HoverTrigger[]) => async () => list;

describe('VisualRun.outOfTime', () => {
  it('reports the page view as cut short once, the first time the budget stops a check', () => {
    const { run, reports } = fakeRun(Date.now() + 1_000, []);
    expect(run.outOfTime(2_000)).toBe(true);
    expect(run.outOfTime(2_000)).toBe(true);
    expect(reports).toEqual(['time-budget']);
  });

  it('reports nothing while there is time left', () => {
    const { run, reports } = fakeRun(Date.now() + 60_000, []);
    expect(run.outOfTime(2_000)).toBe(false);
    expect(reports).toEqual([]);
  });
});

describe('engine-visual time budget', () => {
  const spent = () => Date.now() - 1;

  it('reports a contrast check stopped with candidates left', async () => {
    const { run, reports } = fakeRun(spent(), [
      SAVE,
      found([textCandidate('rgb(0, 0, 0)')]),
      RESTORE,
    ]);
    await checkTextContrast(run);
    expect(reports).toEqual(['time-budget']);
  });

  it('counts text in a modern color syntax as work, not as skipped (#188)', async () => {
    const { run, reports } = fakeRun(spent(), [
      SAVE,
      found([textCandidate('oklch(0.97 0.01 90)')]),
      RESTORE,
    ]);
    await checkTextContrast(run);
    expect(reports).toEqual(['time-budget']);
  });

  it('does not report a contrast candidate that would be skipped anyway', async () => {
    const { run, reports } = fakeRun(spent(), [
      SAVE,
      found([textCandidate('transparent')]),
      RESTORE,
    ]);
    await checkTextContrast(run);
    expect(reports).toEqual([]);
  });

  it('reports text left over by the candidate cap (#188)', async () => {
    const { run, reports } = fakeRun(Date.now() + 60_000, [
      SAVE,
      found([], { truncated: true }),
      RESTORE,
    ]);
    await checkTextContrast(run);
    expect(reports).toEqual(['cap', 'cap', 'cap', 'cap']);
  });

  it('reports outlined text and colors it cannot read as incomplete, not as passed (#188)', async () => {
    const { run, reports } = fakeRun(Date.now() + 60_000, [
      SAVE,
      found([textCandidate('paint(sparkle)')], { unmeasured: 1 }),
      RESTORE,
    ]);
    await checkTextContrast(run);
    expect(reports).toEqual(['incomplete', 'incomplete']);
  });

  it('reports a non-text contrast check stopped with candidates left', async () => {
    const { run, reports } = fakeRun(spent(), [SAVE, [fieldCandidate], RESTORE]);
    await checkNonTextContrast(run);
    expect(reports).toEqual(['time-budget']);
  });

  it('reports a hover check stopped with triggers left', async () => {
    const { run, reports } = fakeRun(spent(), []);
    await checkHoverContent(run, discovered([trigger]));
    expect(reports).toEqual(['time-budget']);
  });

  it('reports once per page view when several checks are stopped', async () => {
    const { run, reports } = fakeRun(spent(), [
      SAVE,
      found([textCandidate('rgb(0, 0, 0)')]),
      RESTORE,
      SAVE,
      [fieldCandidate],
      RESTORE,
    ]);
    await checkTextContrast(run);
    await checkNonTextContrast(run);
    await checkHoverContent(run, discovered([trigger]));
    expect(reports).toEqual(['time-budget']);
  });

  it('does not report when there is nothing left to check', async () => {
    const { run, reports } = fakeRun(spent(), [SAVE, found([]), RESTORE, SAVE, [], RESTORE]);
    await checkTextContrast(run);
    await checkNonTextContrast(run);
    await checkHoverContent(run, discovered([]));
    expect(reports).toEqual([]);
  });

  it('reports components the trigger cap left untested, but not copies of a tested one (#211)', async () => {
    const copies = Array.from({ length: 20 }, (_, i) => ({ ...trigger, id: i + 1 }));
    const { run, reports } = fakeRun(spent(), []);
    await checkHoverContent(run, discovered(copies));
    expect(reports).toEqual(['time-budget']);

    const kinds = Array.from({ length: 8 }, (_, i) => ({
      ...trigger,
      id: i + 1,
      signature: `css|button.kind-${i}|`,
    }));
    const other = fakeRun(spent(), []);
    await checkHoverContent(other.run, discovered(kinds));
    // One per hover rule: dismissible, hoverable, persistent and off screen (#211 lead 2).
    expect(other.reports).toEqual(['cap', 'cap', 'cap', 'cap', 'time-budget']);
  });
});

describe('HoverMemory (#211)', () => {
  const ctx = (state: string, url = 'https://a.test/') =>
    ({ url, state, viewport: { name: 'desktop' } }) as unknown as PageContext;

  it('hands the components a page tested in its default state to its other states only', () => {
    const memory = new HoverMemory();
    expect(memory.testedInDefault(ctx('menu'))).toBeUndefined();
    memory.record(ctx('default'), ['css|button.help|']);
    memory.record(ctx('menu'), ['ignored']);
    expect([...(memory.testedInDefault(ctx('menu')) ?? [])]).toEqual(['css|button.help|']);
    expect(memory.testedInDefault(ctx('default'))).toBeUndefined();
    expect(memory.testedInDefault(ctx('menu', 'https://b.test/'))).toBeUndefined();
  });

  it('keeps the most recent pages only', () => {
    const memory = new HoverMemory(1);
    memory.record(ctx('default'), ['a']);
    memory.record(ctx('default', 'https://b.test/'), ['b']);
    expect(memory.testedInDefault(ctx('menu'))).toBeUndefined();
    expect([...(memory.testedInDefault(ctx('menu', 'https://b.test/')) ?? [])]).toEqual(['b']);
  });

  it('skips a component in another state once the default state tested it', async () => {
    const memory = new HoverMemory();
    memory.record(ctx('default'), [trigger.signature]);
    // No page.evaluate answers: testing the trigger again would throw.
    const { run, reports } = fakeRun(Date.now() + 60_000, [], 'menu');
    await checkHoverContent(run, discovered([trigger]), memory);
    expect(reports).toEqual([]);
    expect(run.findings).toEqual([]);
  });
});
