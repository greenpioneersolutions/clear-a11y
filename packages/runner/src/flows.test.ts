import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import {
  createFinding,
  createRedactionSet,
  FlowRunSchema,
  parseFlow,
  SCAN_RESULT_SCHEMA_VERSION,
  type Flow,
  type ScanResult,
} from '@clear-a11y/core';
import {
  askGit,
  flowStopMessage,
  flowViewports,
  formatFlowSummary,
  loadFlowFiles,
  notStartedRun,
  prepareFlows,
  readFlowSecrets,
  redactFinding,
  redactingLogger,
  redactScanResult,
  secretNames,
  secretsFileGitProblem,
  shortValueWarnings,
  type SecretsFileDeps,
} from './flows.js';
import { flowBudgetMs, pageChangedProblem, replayWarning } from './flow-run.js';
import { sendsPageContent } from './scan.js';

const SECRET = 'correct-horse-battery';

const flowJson = (id = 'shop', steps?: unknown[]) => ({
  format: 'clear-a11y-flow',
  version: 1,
  id,
  name: 'Shop',
  start: 'https://shop.test/sign-in',
  steps: steps ?? [
    { do: 'type', target: { label: 'Email' }, value: '${env:CLEAR_A11Y_FLOW_SHOP_USER}' },
    { do: 'type', target: { label: 'Password' }, value: '${secret:shop-password}' },
    { do: 'click', target: { role: 'button', name: 'Sign in' } },
    { do: 'scan', state: 'basket' },
  ],
});

function flowOf(json: unknown = flowJson()): Flow {
  const parsed = parseFlow(json);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.flow;
}

describe('loadFlowFiles', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'flows-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('reads valid flows and names each problem file without quoting it', async () => {
    await writeFile(join(dir, 'a.flow.json'), JSON.stringify(flowJson('a')));
    await writeFile(join(dir, 'dup.flow.json'), JSON.stringify(flowJson('a')));
    await writeFile(
      join(dir, 'bad.flow.json'),
      `{"format":"clear-a11y-flow","version":1,"id":"${SECRET}"`,
    );
    await writeFile(join(dir, 'big.flow.json'), ' '.repeat(300 * 1024));
    const { flows, problems } = await loadFlowFiles(
      ['a.flow.json', 'dup.flow.json', 'bad.flow.json', 'big.flow.json', 'missing.flow.json'],
      dir,
    );
    expect(flows.map((f) => [f.file, f.flow.id])).toEqual([['a.flow.json', 'a']]);
    expect(problems.map((p) => p.file)).toEqual([
      'dup.flow.json',
      'bad.flow.json',
      'big.flow.json',
      'missing.flow.json',
    ]);
    expect(problems[0]?.message).toContain('already used by a.flow.json');
    expect(problems[2]?.message).toContain('256 KiB');
    expect(problems[3]?.message).toBe('the flow file could not be read');
  });
});

describe('secrets file', () => {
  it('refuses a file git tracks or would not ignore, and allows it outside a repository', () => {
    const path = '.clear-a11y/secrets.json';
    expect(secretsFileGitProblem(path, { kind: 'repo', tracked: true, ignored: true })).toContain(
      'git rm --cached',
    );
    expect(secretsFileGitProblem(path, { kind: 'repo', tracked: false, ignored: false })).toContain(
      '.gitignore',
    );
    expect(secretsFileGitProblem(path, { kind: 'repo', tracked: false, ignored: true })).toBe(
      undefined,
    );
    expect(secretsFileGitProblem(path, { kind: 'not-a-repo' })).toBeUndefined();
    expect(secretsFileGitProblem(path, { kind: 'no-git' })).toBeUndefined();
  });

  it('asks git with the file name as one argument after --', async () => {
    const calls: string[][] = [];
    const answer = await askGit('/repo/.clear-a11y/secrets.json', async (args, cwd) => {
      calls.push([cwd, ...args]);
      if (args[0] === 'ls-files') return { code: 1 };
      return { code: 0 };
    });
    expect(answer).toEqual({ kind: 'repo', tracked: false, ignored: true });
    expect(calls).toContainEqual(['/repo/.clear-a11y', 'check-ignore', '-q', '--', 'secrets.json']);
    expect(await askGit('/x/s.json', async () => ({ code: 'missing' }))).toEqual({
      kind: 'no-git',
    });
    expect(
      await askGit('/x/s.json', async () => ({
        code: 128,
        stderr: 'fatal: not a git repository (or any of the parent directories): .git\n',
      })),
    ).toEqual({ kind: 'not-a-repo' });
  });

  it('refuses the file when git fails for any other reason', async () => {
    const dubious = await askGit('/x/s.json', async () => ({
      code: 128,
      stderr: "fatal: detected dubious ownership in repository at '/x'\n",
    }));
    expect(dubious).toEqual({
      kind: 'error',
      message: "fatal: detected dubious ownership in repository at '/x'",
    });
    expect(secretsFileGitProblem('s.json', dubious)).toContain('dubious ownership');
    const checkFailed = await askGit('/x/s.json', async (args) =>
      args[0] === 'check-ignore' ? { code: 128, stderr: 'fatal: bad\n' } : { code: 0 },
    );
    expect(checkFailed).toEqual({ kind: 'error', message: 'fatal: bad' });
  });

  interface FakeFile {
    mode?: number;
    missing?: boolean;
  }
  const deps = (
    file: FakeFile = {},
    over: Partial<SecretsFileDeps> = {},
  ): SecretsFileDeps & { reads: number; opens: number; closes: number } => {
    const d = {
      reads: 0,
      opens: 0,
      closes: 0,
      askGit: async () => ({ kind: 'repo' as const, tracked: false, ignored: true }),
      open: async () => {
        if (file.missing) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        d.opens++;
        return {
          stat: async () => ({ mode: file.mode ?? 0o100600, isFile: () => true }),
          readText: async () => {
            d.reads++;
            return JSON.stringify({ 'shop-password': SECRET, other: 'not-kept' });
          },
          close: async () => {
            d.closes++;
          },
        };
      },
      platform: 'linux' as NodeJS.Platform,
      ...over,
    };
    return d;
  };

  it('is not read when no flow uses a secret', async () => {
    const d = deps();
    expect(await readFlowSecrets('s.json', [], '/x', d)).toEqual({ ok: true, secrets: {} });
    expect(d.reads).toBe(0);
  });

  it('keeps only the names the flows use', async () => {
    expect(await readFlowSecrets('s.json', ['shop-password'], '/x', deps())).toEqual({
      ok: true,
      secrets: { 'shop-password': SECRET },
    });
  });

  it('refuses a file others can read, except on Windows, and never quotes its contents', async () => {
    const open = deps({ mode: 0o100644 });
    const refused = await readFlowSecrets('s.json', ['shop-password'], '/x', open);
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).toContain('chmod 600');
    expect(JSON.stringify(refused)).not.toContain(SECRET);
    expect(open.reads).toBe(0);
    expect(open.closes).toBe(open.opens);
    const windows = deps({ mode: 0o100644 }, { platform: 'win32' });
    expect(await readFlowSecrets('s.json', ['shop-password'], '/x', windows)).toMatchObject({
      ok: true,
    });
  });

  it('refuses a tracked file before reading it', async () => {
    const tracked = deps(
      {},
      { askGit: async () => ({ kind: 'repo', tracked: true, ignored: false }) },
    );
    expect(await readFlowSecrets('s.json', ['shop-password'], '/x', tracked)).toMatchObject({
      ok: false,
    });
    expect(tracked.reads).toBe(0);
    expect(tracked.closes).toBe(1);
  });

  it('checks and reads the file through one handle, then closes it', async () => {
    const d = deps();
    await readFlowSecrets('s.json', ['shop-password'], '/x', d);
    expect({ opens: d.opens, reads: d.reads, closes: d.closes }).toEqual({
      opens: 1,
      reads: 1,
      closes: 1,
    });
  });

  it('refuses a file that fails to open for a reason other than its absence', async () => {
    const denied = deps(
      {},
      { open: async () => Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' })) },
    );
    expect(await readFlowSecrets('s.json', ['shop-password'], '/x', denied)).toEqual({
      ok: false,
      error: 'the secrets file s.json could not be read',
    });
  });

  it('reads a missing file as empty, with a warning', async () => {
    const missing = deps({ missing: true });
    expect(await readFlowSecrets('s.json', ['shop-password'], '/x', missing)).toMatchObject({
      ok: true,
      secrets: {},
      warning: expect.stringContaining('does not exist'),
    });
  });

  it('warns when git is not installed', async () => {
    const noGit = deps({}, { askGit: async () => ({ kind: 'no-git' }) });
    expect(await readFlowSecrets('s.json', ['shop-password'], '/x', noGit)).toMatchObject({
      ok: true,
      warning: expect.stringContaining('git was not found'),
    });
  });
});

describe('prepareFlows', () => {
  it('resolves every value before the first step and builds the redaction set', () => {
    const flow = flowOf();
    const { prepared, redaction } = prepareFlows([{ flow, file: 'shop.flow.json' }], {
      env: { CLEAR_A11Y_FLOW_SHOP_USER: 'reader@example.test' },
      secrets: { 'shop-password': SECRET },
    });
    expect(prepared[0]?.problem).toBeUndefined();
    expect(prepared[0]?.usesPlaceholders).toBe(true);
    expect(prepared[0]?.values?.get(1)).toBe(SECRET);
    expect(redaction.redact(`typed ${SECRET}`)).toBe('typed [redacted]');
    expect(secretNames([{ flow }])).toEqual(['shop-password']);
  });

  it('names a missing placeholder, never a value, and leaves other flows alone', () => {
    const other = flowOf(flowJson('other', [{ do: 'scan', state: 'home' }]));
    const { prepared } = prepareFlows([{ flow: flowOf() }, { flow: other }], {
      env: {},
      secrets: { 'shop-password': SECRET },
    });
    expect(prepared[0]?.problem).toContain('${env:CLEAR_A11Y_FLOW_SHOP_USER}');
    expect(prepared[0]?.problem).not.toContain(SECRET);
    expect(prepared[0]?.values).toBeUndefined();
    expect(prepared[1]?.problem).toBeUndefined();
    expect(prepared[1]?.usesPlaceholders).toBe(false);
  });

  it('stops flows that use a secret when the secrets file was refused', () => {
    const { prepared } = prepareFlows(
      [{ flow: flowOf() }],
      { env: { CLEAR_A11Y_FLOW_SHOP_USER: 'x@y.test' } },
      's.json is tracked by git',
    );
    expect(prepared[0]?.problem).toBe('s.json is tracked by git');
  });

  it('warns about values too short to redact in text, by placeholder', () => {
    const redaction = createRedactionSet([{ placeholder: '${secret:pin}', value: '123' }]);
    expect(shortValueWarnings(redaction)).toEqual([expect.stringContaining('${secret:pin}')]);
  });
});

describe('flow records', () => {
  it('runs a flow at its own viewports only', () => {
    const vps = [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'mobile', width: 375, height: 812 },
    ];
    expect(flowViewports({}, vps)).toEqual(vps);
    expect(flowViewports({ viewports: ['Mobile'] }, vps).map((v) => v.name)).toEqual(['mobile']);
    expect(flowViewports({ viewports: ['tablet'] }, vps)).toEqual([]);
  });

  it('lists every scan step of a flow that never started as not scanned', () => {
    const run = notStartedRun({ flow: flowOf(), file: 'shop.flow.json' }, 'desktop', 'missing');
    expect(FlowRunSchema.parse(run)).toEqual(run);
    expect(run.scans).toEqual([{ step: 4, state: 'shop/basket', status: 'not-scanned' }]);
    expect(formatFlowSummary([run])).toEqual([
      'Flow "shop" (desktop): 0 of 1 scan step(s) scanned; not started: missing',
    ]);
  });

  it('describes where a flow stopped with placeholders only', () => {
    const flow = flowOf();
    expect(flowStopMessage(flow, 1, 'timed out')).toBe(
      'flow "shop" stopped at step 2 (type into label "Password": ${secret:shop-password}): timed out',
    );
    expect(flowStopMessage(flow, -1, 'missing')).toBe(
      'flow "shop" stopped before its first step: missing',
    );
  });
});

describe('redaction', () => {
  const redaction = createRedactionSet([{ placeholder: '${secret:pw}', value: SECRET }]);
  const finding = createFinding({
    ruleId: 'static/label',
    wcag: ['4.1.2'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url: `https://shop.test/?q=${SECRET}`, state: 'shop/checkout', viewport: 'desktop' },
    target: { selector: '#pw', name: SECRET },
    evidence: { axTree: `textbox "${SECRET}"` },
    message: `The field shows ${SECRET}.`,
  });

  it('replaces values in findings and computes the id from the redacted fields', () => {
    const redacted = redactFinding(finding, redaction);
    expect(JSON.stringify(redacted)).not.toContain(SECRET);
    expect(redacted.id).not.toBe(finding.id);
    const again = redactFinding(
      createFinding({
        ...finding,
        page: { ...finding.page, url: `https://shop.test/?q=other-${SECRET}` },
      }),
      createRedactionSet([{ placeholder: '${secret:pw}', value: `other-${SECRET}` }]),
    );
    // The id doesn't depend on the value: a changed password gives the same id.
    expect(again.page.url).toBe(redacted.page.url);
    expect(again.id).toBe(redacted.id);
  });

  it('leaves findings without a value untouched', () => {
    const clean = createFinding({
      ...finding,
      page: { ...finding.page, url: 'https://shop.test/' },
      target: { selector: '#x' },
      evidence: {},
      message: 'Fine.',
    });
    expect(redactFinding(clean, redaction)).toBe(clean);
  });

  it('redacts the whole result: findings, errors, pages and flow records', () => {
    const result: ScanResult = {
      schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
      tool: { name: 'clear-a11y', version: '0' },
      startedAt: '',
      finishedAt: '',
      targets: [],
      pages: [
        {
          url: `https://shop.test/?q=${encodeURIComponent(SECRET)}`,
          viewport: 'desktop',
          states: [],
        },
      ],
      findings: [finding],
      errors: [{ url: 'u', state: 's', viewport: 'v', engine: 'flow', message: `saw ${SECRET}` }],
      summary: { total: 1, byTier: {}, byEngine: {}, bySc: {} },
      flows: [],
    };
    const out = redactScanResult(result, redaction);
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(out.errors[0]?.message).toBe('saw [redacted]');
  });

  it('redacts log messages and data', () => {
    const lines: string[] = [];
    const sink: Logger = {
      debug: (m, d) => lines.push(m + JSON.stringify(d ?? {})),
      info: (m, d) => lines.push(m + JSON.stringify(d ?? {})),
      warn: (m, d) => lines.push(m + JSON.stringify(d ?? {})),
      error: (m, d) => lines.push(m + JSON.stringify(d ?? {})),
    };
    const log = redactingLogger(sink, redaction);
    log.info(`typed ${SECRET}`, { value: SECRET });
    log.warn('plain');
    expect(lines.join('\n')).not.toContain(SECRET);
    expect(lines[1]).toBe('plain{}');
  });
});

describe('flow steps', () => {
  it('drops a scan step whose page moved or left the allowed origins while it was scanned', () => {
    const allowed = ['https://shop.test'];
    expect(pageChangedProblem('https://shop.test/a', 'https://shop.test/a#top', allowed)).toBe(
      undefined,
    );
    expect(pageChangedProblem('https://shop.test/a', 'https://shop.test/b', allowed)).toContain(
      'another address',
    );
    expect(pageChangedProblem('https://shop.test/a', 'https://evil.test/a', allowed)).toContain(
      'https://evil.test',
    );
  });

  it('gives a flow timeoutMs for its own steps and once more per scan step', () => {
    // Replays have their own budget per step (stepReplayBudgetMs), not counted here.
    expect(flowBudgetMs(flowOf(), 30_000)).toBe(60_000);
  });

  it('keeps engines that send page content to a model off flow steps', () => {
    expect(sendsPageContent('ai-judges')).toBe(true);
    expect(sendsPageContent('persona')).toBe(true);
    expect(sendsPageContent('persona-keyboard-only')).toBe(true);
    expect(sendsPageContent('engine-static')).toBe(false);
    expect(sendsPageContent('engine-voice')).toBe(false);
    expect(sendsPageContent('engine-pdf')).toBe(false);
  });
});

describe('replay warning before the run (ADR 0035, Amendment 2)', () => {
  it('says nothing at the default limit of 3 or lower', () => {
    expect(replayWarning(flowOf(), 3, 2)).toBeUndefined();
    expect(replayWarning(flowOf(), 0, 2)).toBeUndefined();
  });

  it('names the flow and the most replays: viewports x replayable scan steps x limit', () => {
    const warning = replayWarning(flowOf(), 20, 2);
    expect(warning).toContain('flow "shop"');
    expect(warning).toContain('up to 40 times');
    expect(warning).toContain('flows.maxReplaysPerScan is 20');
  });

  it('warns that a sign-in repeats when the flow types into a field, never quoting the value', () => {
    const warning = replayWarning(flowOf(), 10, 1) ?? '';
    expect(warning).toContain('sign-in is repeated');
    expect(warning).not.toContain('CLEAR_A11Y_FLOW_SHOP_USER');
    expect(warning).not.toContain(SECRET);
    const noTyping = flowOf(
      flowJson('browse', [
        { do: 'click', target: { role: 'link', name: 'Shop' } },
        { do: 'scan', state: 'shop' },
      ]),
    );
    expect(replayWarning(noTyping, 10, 1)).not.toContain('sign-in');
  });

  it('says nothing when no step may replay', () => {
    expect(replayWarning(flowOf({ ...flowJson(), restore: 'none' }), 20, 2)).toBeUndefined();
    expect(replayWarning(flowOf(), 20, 0)).toBeUndefined();
  });
});
