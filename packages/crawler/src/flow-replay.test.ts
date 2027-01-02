import {
  parseFlow,
  type Flow,
  type FlowControlSeen,
  type FlowFieldInfo,
  type FlowTarget,
} from '@clear-a11y/core';
import {
  ClickDeclinedError,
  exactTextPattern,
  flowAllowedOrigins,
  flowPageOriginProblem,
  FlowStepError,
  playwrightFlowDriver,
  runFlowSteps,
  stepFailureReason,
  stepTimeout,
  timeLeft,
  webOrigin,
  type FlowDriver,
  type FlowElement,
} from './flow-replay.js';
import {
  candidatePoints,
  insetPoints,
  leafCandidatePoints,
  MAX_LEAF_DEPTH,
  parseLeaf,
  listenerSignature,
  sigsWithin,
  MAX_SIGS,
  quadsBox,
} from './click-check.js';

const SECRET = 'correct-horse-battery';

function flowOf(steps: unknown[], extra: Record<string, unknown> = {}): Flow {
  const parsed = parseFlow({
    format: 'clear-a11y-flow',
    version: 1,
    id: 'shop',
    name: 'Shop',
    start: 'https://shop.test/sign-in',
    steps,
    ...extra,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.flow;
}

/** A fake page: `nav` maps a clicked target's description to the address it lands on. */
function fakeDriver(
  options: {
    nav?: Record<string, string>;
    fields?: Record<string, FlowFieldInfo>;
    fillError?: Error;
    missing?: string[];
    seen?: Record<string, FlowControlSeen>;
    unreadable?: string[];
  } = {},
) {
  let url = 'about:blank';
  const log: string[] = [];
  const key = (t: FlowTarget) => JSON.stringify(t);
  const element = (target: FlowTarget): FlowElement => ({
    async click() {
      log.push(`click ${key(target)}`);
      const to = options.nav?.[key(target)];
      if (to) url = to;
    },
    async fill(value) {
      if (options.fillError) throw options.fillError;
      log.push(`fill ${key(target)} ${value}`);
    },
    async selectOption(option) {
      log.push(`select ${option}`);
    },
    async setChecked(checked) {
      log.push(`check ${checked}`);
    },
    async press(k) {
      log.push(`press ${k} on ${key(target)}`);
    },
    async fieldInfo() {
      return options.fields?.[key(target)] ?? { type: 'text', autocomplete: null };
    },
    async describe() {
      if (options.unreadable?.includes(key(target))) throw new Error('detached');
      return options.seen?.[key(target)] ?? { name: 'Continue', field: false };
    },
  });
  const driver: FlowDriver = {
    url: () => url,
    async goto(to) {
      log.push(`goto ${to}`);
      url = to;
    },
    async find(target) {
      if (options.missing?.includes(key(target))) throw new FlowStepError('no visible element');
      return element(target);
    },
    waitForTarget: async () => undefined,
    waitForText: async () => undefined,
    waitForUrl: async () => undefined,
    async press(k) {
      log.push(`press ${k}`);
    },
    settle: async () => undefined,
  };
  return { driver, log, setUrl: (u: string) => (url = u) };
}

const allowed = ['https://shop.test'];

describe('origins', () => {
  it('reads web origins only', () => {
    expect(webOrigin('https://shop.test/a?b#c')).toBe('https://shop.test');
    expect(webOrigin('http://127.0.0.1:4173/x')).toBe('http://127.0.0.1:4173');
    expect(webOrigin('about:blank')).toBeUndefined();
    expect(webOrigin('javascript:alert(1)')).toBeUndefined();
    expect(webOrigin('data:text/html,hi')).toBeUndefined();
    expect(webOrigin('not a url')).toBeUndefined();
  });

  it('allows the targets’ origins and the config’s extra origins, once each', () => {
    expect(
      flowAllowedOrigins(
        ['https://shop.test/', 'https://shop.test/basket', 'file:///etc/passwd'],
        ['https://login.example.com'],
      ),
    ).toEqual(['https://shop.test', 'https://login.example.com']);
  });

  it('names the origin a page landed on when it is not allowed', () => {
    expect(flowPageOriginProblem('https://shop.test/basket', allowed)).toBeUndefined();
    expect(flowPageOriginProblem('https://evil.test/', allowed)).toContain('https://evil.test');
    expect(flowPageOriginProblem('about:blank', allowed)).toContain('non-web address');
  });
});

describe('step helpers', () => {
  it('uses the default step timeout and caps it', () => {
    expect(stepTimeout({})).toBe(10_000);
    expect(stepTimeout({ timeoutMs: 2_000 })).toBe(2_000);
    expect(stepTimeout({ timeoutMs: 120_000 })).toBe(60_000);
  });

  it('never passes on a Playwright message for a type step', () => {
    const typeStep = {
      do: 'type',
      target: { label: 'Password' },
      value: '${env:CLEAR_A11Y_FLOW_PW}',
    } as const;
    const leaky = new Error(`locator.fill("${SECRET}") failed`);
    expect(stepFailureReason(typeStep, leaky)).toBe('could not type into the field');
    expect(stepFailureReason(typeStep, leaky)).not.toContain(SECRET);
    const timeout = Object.assign(new Error('Timeout 10000ms exceeded'), { name: 'TimeoutError' });
    expect(stepFailureReason({ do: 'click', target: { text: 'Go' } }, timeout)).toBe(
      'timed out after 10000 ms',
    );
    expect(
      stepFailureReason({ do: 'click', target: { text: 'Go' } }, new FlowStepError('mine')),
    ).toBe('mine');
  });

  it('matches exact text ignoring case and surrounding spaces, with special characters escaped', () => {
    const re = exactTextPattern(' Pay (now)? ');
    expect(re.test('pay (now)?')).toBe(true);
    expect(re.test('  PAY (NOW)?  ')).toBe(true);
    expect(re.test('Pay now')).toBe(false);
    expect(re.test('Pay (now)? later')).toBe(false);
    expect(exactTextPattern('a.b').test('axb')).toBe(false);
  });

  it('matches in linear time on long adversarial text', () => {
    const re = exactTextPattern('a b');
    const long = `${' '.repeat(50_000)}a b${' '.repeat(50_000)}x`;
    expect(re.test(long)).toBe(false);
  });
});

describe('runFlowSteps', () => {
  const steps = [
    { do: 'scan', state: 'sign-in' },
    { do: 'type', target: { label: 'Email' }, value: 'reader@example.test' },
    { do: 'type', target: { label: 'Password' }, value: '${env:CLEAR_A11Y_FLOW_SHOP_PASSWORD}' },
    { do: 'click', target: { role: 'button', name: 'Sign in' } },
    { do: 'scan', state: 'basket' },
  ];
  const values = new Map([
    [1, 'reader@example.test'],
    [2, SECRET],
  ]);
  const signIn = JSON.stringify({ role: 'button', name: 'Sign in' });
  const password = JSON.stringify({ label: 'Password' });

  it('runs every step, types the resolved values and calls back at each scan step', async () => {
    const { driver, log } = fakeDriver({
      nav: { [signIn]: 'https://shop.test/basket' },
      fields: { [password]: { type: 'password', autocomplete: 'current-password' } },
    });
    const scans: string[] = [];
    const done: number[] = [];
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async (step, i) => {
        scans.push(`${i}:${step.state}:${driver.url()}`);
      },
      onStep: (_s, i) => done.push(i),
    });
    expect(result).toEqual({ ok: true });
    expect(scans).toEqual([
      '0:sign-in:https://shop.test/sign-in',
      '4:basket:https://shop.test/basket',
    ]);
    expect(done).toEqual([0, 1, 2, 3, 4]);
    expect(log).toContain(`fill ${password} ${SECRET}`);
  });

  it('stops at the first step that lands on another origin, before the next step runs', async () => {
    const { driver } = fakeDriver({ nav: { [signIn]: 'https://evil.test/phish' } });
    const scans: string[] = [];
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async (step) => {
        scans.push(step.state);
      },
    });
    expect(result).toMatchObject({ ok: false, step: 3 });
    expect(result.ok ? '' : result.reason).toContain('https://evil.test');
    expect(scans).toEqual(['sign-in']);
  });

  it('refuses a go step to another origin without loading it', async () => {
    const { driver, log } = fakeDriver();
    const result = await runFlowSteps(
      driver,
      flowOf([
        { do: 'scan', state: 'a' },
        { do: 'go', url: 'https://evil.test/' },
      ]),
      { values: new Map(), allowedOrigins: allowed, onScan: async () => undefined },
    );
    expect(result).toMatchObject({ ok: false, step: 1 });
    expect(log).not.toContain('goto https://evil.test/');
  });

  it('refuses to start when the start URL is off-origin', async () => {
    const { driver, log } = fakeDriver();
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: ['https://other.test'],
      onScan: async () => undefined,
    });
    expect(result).toMatchObject({ ok: false, step: -1 });
    expect(log).toEqual([]);
  });

  it('refuses literal text in a password field and types nothing there', async () => {
    const { driver, log } = fakeDriver({
      fields: { [password]: { type: 'password', autocomplete: null } },
    });
    const flow = flowOf([
      { do: 'scan', state: 'a' },
      { do: 'type', target: { label: 'Password' }, value: 'hunter22' },
    ]);
    const result = await runFlowSteps(driver, flow, {
      values: new Map([[1, 'hunter22']]),
      allowedOrigins: allowed,
      onScan: async () => undefined,
    });
    expect(result).toMatchObject({ ok: false, step: 1 });
    expect(result.ok ? '' : result.reason).toContain('placeholder');
    expect(log.some((l) => l.startsWith('fill'))).toBe(false);
  });

  it('never puts the typed value in the reason when typing fails', async () => {
    const { driver } = fakeDriver({ fillError: new Error(`fill "${SECRET}" failed`) });
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
    });
    expect(result).toMatchObject({ ok: false, step: 1 });
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it('stops when a target matches nothing, naming the target', async () => {
    const { driver } = fakeDriver({ missing: [signIn] });
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
    });
    expect(result).toEqual({ ok: false, step: 3, reason: 'no visible element' });
  });

  it('never calls back for a scan step on a page that went off the allowed origins', async () => {
    const { driver, setUrl } = fakeDriver();
    const scans: string[] = [];
    const flow = flowOf([
      { do: 'scan', state: 'a' },
      { do: 'waitFor', text: 'Ready' },
      { do: 'scan', state: 'b' },
    ]);
    // A late redirect lands while the wait step "runs"; the check after it and before the scan
    // step both see it.
    driver.waitForText = async () => {
      setUrl('https://evil.test/');
    };
    const result = await runFlowSteps(driver, flow, {
      values: new Map(),
      allowedOrigins: allowed,
      onScan: async (step) => {
        scans.push(step.state);
      },
    });
    expect(result).toMatchObject({ ok: false, step: 1 });
    expect(scans).toEqual(['a']);
  });

  it('stops when the flow runs out of time, and cuts step timeouts to the time left', async () => {
    const { driver } = fakeDriver();
    let clock = 0;
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => {
        clock += 5_000;
      },
      deadline: 4_000,
      now: () => clock,
    });
    expect(result).toEqual({ ok: false, step: 1, reason: 'the flow ran out of time (timeoutMs)' });
    expect(timeLeft({}, undefined, 0)).toBe(10_000);
    expect(timeLeft({}, 3_000, 1_000)).toBe(2_000);
    expect(timeLeft({ timeoutMs: 500 }, 3_000, 1_000)).toBe(500);
    expect(timeLeft({}, 3_000, 9_000)).toBe(1);
  });

  it('stops between steps when the scan is aborted', async () => {
    const { driver } = fakeDriver();
    const controller = new AbortController();
    controller.abort();
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
      signal: controller.signal,
    });
    expect(result).toMatchObject({ ok: false, step: 0, reason: 'the scan was stopped' });
  });

  it('reads what each click and targeted press acts on, before it acts', async () => {
    const order = JSON.stringify({ css: '#go' });
    const field = JSON.stringify({ label: 'Search' });
    const { driver } = fakeDriver({
      seen: {
        [order]: { name: 'Place order', field: false },
        [field]: { field: true },
      },
    });
    const seen: Array<[number, FlowControlSeen]> = [];
    const result = await runFlowSteps(
      driver,
      flowOf([
        { do: 'click', target: { css: '#go' } },
        { do: 'press', target: { label: 'Search' }, key: 'Enter' },
        { do: 'press', key: 'Enter' },
        { do: 'type', target: { label: 'Email' }, value: 'reader@example.test' },
        { do: 'scan', state: 'after' },
      ]),
      {
        values: new Map([[3, 'reader@example.test']]),
        allowedOrigins: allowed,
        onScan: async () => undefined,
        onControl: (i, c) => seen.push([i, c]),
      },
    );
    expect(result).toEqual({ ok: true });
    expect(seen).toEqual([
      [0, { name: 'Place order', field: false }],
      [1, { field: true }],
    ]);
  });

  it('reports a control it could not read as unreadable (risk unknown), and still runs the step', async () => {
    const go = JSON.stringify({ css: '#go' });
    const { driver, log } = fakeDriver({ unreadable: [go] });
    const seen: [number, FlowControlSeen][] = [];
    const result = await runFlowSteps(
      driver,
      flowOf([
        { do: 'click', target: { css: '#go' } },
        { do: 'scan', state: 'after' },
      ]),
      {
        values: new Map(),
        allowedOrigins: allowed,
        onScan: async () => undefined,
        onControl: (i, control) => seen.push([i, control]),
      },
    );
    expect(result).toEqual({ ok: true });
    // A failed read says nothing about what is inside: fail closed.
    expect(seen).toEqual([[0, { field: false, nestedUnreadable: true }]]);
    expect(log).toContain(`click ${go}`);
  });

  it('calls beforeStep right before each step acts, with the page where the last step left it', async () => {
    const { driver, log } = fakeDriver({ nav: { [signIn]: 'https://shop.test/basket' } });
    const before: string[] = [];
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
      beforeStep: async (step, i) => {
        before.push(`${i}:${step.do}:${driver.url()}:${log.length}`);
      },
    });
    expect(result).toEqual({ ok: true });
    // Step 3 (the click) is read on the sign-in page, before the click has happened.
    expect(before).toEqual([
      '0:scan:https://shop.test/sign-in:1',
      '1:type:https://shop.test/sign-in:1',
      '2:type:https://shop.test/sign-in:2',
      '3:click:https://shop.test/sign-in:3',
      '4:scan:https://shop.test/basket:4',
    ]);
  });

  it('stops like a failed step when beforeStep throws, and never runs the step', async () => {
    const { driver, log } = fakeDriver();
    const result = await runFlowSteps(driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
      beforeStep: async (_step, i) => {
        if (i === 1) throw new FlowStepError('could not read the target');
      },
    });
    expect(result).toEqual({ ok: false, step: 1, reason: 'could not read the target' });
    expect(log.some((l) => l.startsWith('fill'))).toBe(false);
  });

  it('checks the time and the stop signal again after beforeStep, so the step never starts late', async () => {
    let clock = 0;
    const late = fakeDriver();
    const timedOut = await runFlowSteps(late.driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
      deadline: 1_000,
      now: () => clock,
      beforeStep: async (_step, i) => {
        // The hook's read used the rest of the time at step 2.
        if (i === 1) clock = 1_000;
      },
    });
    expect(timedOut).toEqual({
      ok: false,
      step: 1,
      reason: 'the flow ran out of time (timeoutMs)',
    });
    expect(late.log.some((l) => l.startsWith('fill'))).toBe(false);

    const stop = new AbortController();
    const stopped = fakeDriver();
    const result = await runFlowSteps(stopped.driver, flowOf(steps), {
      values,
      allowedOrigins: allowed,
      onScan: async () => undefined,
      signal: stop.signal,
      beforeStep: async (_step, i) => {
        if (i === 1) stop.abort();
      },
    });
    expect(result).toEqual({ ok: false, step: 1, reason: 'the scan was stopped' });
    expect(stopped.log.some((l) => l.startsWith('fill'))).toBe(false);
  });
});

describe('playwrightFlowDriver', () => {
  /** A fake page whose DevTools session can't be opened (a browser other than Chromium). */
  function fakePage() {
    const calls: string[] = [];
    const handle = {
      waitForElementState: async (state: string) => {
        calls.push(`state ${state}`);
      },
      dispose: async () => undefined,
    };
    const loc = {
      filter: () => loc,
      first: () => loc,
      waitFor: async () => undefined,
      count: async () => 1,
      scrollIntoViewIfNeeded: async () => {
        calls.push('scroll');
      },
      elementHandle: async () => handle,
      boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 40 }),
      isChecked: async () => false,
      click: async () => {
        calls.push('locator click');
      },
    };
    const page = {
      getByRole: () => loc,
      viewportSize: () => ({ width: 800, height: 600 }),
      context: () => ({
        newCDPSession: async () => {
          throw new Error('CDP session is only available in Chromium');
        },
      }),
      mouse: {
        click: async () => {
          calls.push('mouse click');
        },
        move: async () => {
          calls.push('mouse move');
        },
        down: async () => {
          calls.push('mouse down');
        },
        up: async () => {
          calls.push('mouse up');
        },
      },
    } as unknown as Parameters<typeof playwrightFlowDriver>[0];
    return { driver: playwrightFlowDriver(page), calls };
  }

  it('waits with element states, never a trial click, and fails closed without a DevTools session', async () => {
    const { driver, calls } = fakePage();
    const el = await driver.find({ role: 'button', name: 'Shipment 123' }, 5_000);
    await expect(el.click(5_000)).rejects.toThrow(/could not be checked in this browser/);
    expect(calls).toEqual(['scroll', 'state visible', 'state stable', 'state enabled']);
    const checkbox = await driver.find({ role: 'checkbox', name: 'Remember me' }, 5_000);
    await expect(checkbox.setChecked(true, 5_000)).rejects.toThrow(/could not be checked/);
    expect(calls.filter((c) => /click|mouse/.test(c))).toEqual([]);
  });
});

describe('candidatePoints', () => {
  const view = { width: 800, height: 600 };
  it('tries the centre of each of the first boxes, then the bounding box centre, as whole pixels', () => {
    // An inline target wrapped on two lines: the first line's centre comes first.
    const quads = [
      [200, 0, 300, 0, 300, 20, 200, 20],
      [0, 20, 80, 20, 80, 40, 0, 40],
    ];
    expect(candidatePoints(quads, { x: 0, y: 0, width: 300, height: 40 }, view)).toEqual([
      { x: 250, y: 10 },
      { x: 40, y: 30 },
      { x: 150, y: 20 },
    ]);
  });
  it('keeps only points inside the box and the viewport', () => {
    expect(candidatePoints([], { x: 790, y: 0, width: 40, height: 40 }, view)).toEqual([]);
    expect(
      candidatePoints([[0, 0, 1, 0, 1, 1, 0, 1]], { x: 10, y: 10, width: 20, height: 20 }, view),
    ).toEqual([{ x: 20, y: 20 }]);
    expect(candidatePoints([], null, view)).toEqual([]);
    expect(candidatePoints([], { x: Number.NaN, y: 0, width: 10, height: 10 }, view)).toEqual([]);
  });
});

describe('click leaves (ADR 0035, Amendment 6)', () => {
  it('reads back a path from the page only when every field is as written', () => {
    expect(parseLeaf({ path: [] })).toEqual({ path: [] });
    const step = { index: 2, tag: 'span', print: '0a1b2c3d' };
    expect(parseLeaf({ label: 0, path: [{ shadow: true }, step], at: { x: 0.5, y: 0 } })).toEqual({
      label: 0,
      path: [{ shadow: true }, step],
      at: { x: 0.5, y: 0 },
    });
    expect(parseLeaf(null)).toBeNull();
    expect(parseLeaf({ path: [{ ...step, index: -1 }] })).toBeNull();
    expect(parseLeaf({ path: [{ ...step, index: 1.5 }] })).toBeNull();
    expect(parseLeaf({ path: [{ ...step, tag: '' }] })).toBeNull();
    // Every step carries its fingerprint, a hash of 8 hex digits.
    expect(parseLeaf({ path: [{ index: 0, tag: 'p' }] })).toBeNull();
    expect(parseLeaf({ path: [{ ...step, print: 'Remove' }] })).toBeNull();
    expect(parseLeaf({ label: 'x', path: [] })).toBeNull();
    // From a <slot> to the element it takes.
    expect(parseLeaf({ path: [{ slotted: 0, tag: 'span', print: '0a1b2c3d' }] })).toEqual({
      path: [{ slotted: 0, tag: 'span', print: '0a1b2c3d' }],
    });
    expect(parseLeaf({ path: [{ ...step, slotted: 0 }] })).toBeNull();
    expect(parseLeaf({ path: [], at: { x: 1.5, y: 0 } })).toBeNull();
    expect(parseLeaf({ path: Array.from({ length: MAX_LEAF_DEPTH + 2 }, () => step) })).toBeNull();
    // The click-type listener signatures the live run heard on the way, and on the target, and
    // the target's own attributes (round 9).
    const sig = '0123456789abcdef';
    expect(
      parseLeaf({ path: [], heard: [{ at: 0, sigs: [sig, sig] }], own: [sig], self: '0a1b2c3d' }),
    ).toEqual({ path: [], heard: [{ at: 0, sigs: [sig, sig] }], own: [sig], self: '0a1b2c3d' });
    expect(parseLeaf({ path: [], heard: [], own: [] })).toEqual({ path: [] });
    expect(parseLeaf({ path: [], heard: [{ at: -1, sigs: [sig] }] })).toBeNull();
    expect(parseLeaf({ path: [], heard: [{ at: 0, sigs: ['click'] }] })).toBeNull();
    expect(parseLeaf({ path: [], heard: [{ at: 0, sigs: sig }] })).toBeNull();
    expect(parseLeaf({ path: [], heard: {} })).toBeNull();
    expect(
      parseLeaf({ path: [], own: Array.from({ length: MAX_SIGS + 1 }, () => sig) }),
    ).toBeNull();
    expect(parseLeaf({ path: [], self: 'x' })).toBeNull();
  });

  it('tells listeners apart by their code and place, and compares them as multisets', () => {
    const base = { type: 'click', useCapture: false, lineNumber: 3, columnNumber: 10 };
    const a = listenerSignature({ ...base, handler: { description: '() => log.push("sel")' } });
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(listenerSignature({ ...base, handler: { description: '() => log.push("sel")' } })).toBe(
      a,
    );
    expect(
      listenerSignature({ ...base, handler: { description: '() => log.push("DELETE")' } }),
    ).not.toBe(a);
    expect(
      listenerSignature({
        ...base,
        useCapture: true,
        handler: { description: '() => log.push("sel")' },
      }),
    ).not.toBe(a);
    expect(
      listenerSignature({
        ...base,
        columnNumber: 11,
        handler: { description: '() => log.push("sel")' },
      }),
    ).not.toBe(a);
    expect(sigsWithin([], [])).toBe(true);
    expect(sigsWithin(['a'], ['a', 'b'])).toBe(true);
    expect(sigsWithin(['a', 'a'], ['a', 'b'])).toBe(false);
    expect(sigsWithin(['c'], ['a', 'b'])).toBe(false);
  });

  it('tries the live click’s place in the element first, inside the target’s box only', () => {
    const view = { width: 800, height: 600 };
    const leafBox = { x: 0, y: 100, width: 300, height: 40 };
    const quads = [[0, 100, 300, 100, 300, 140, 0, 140]];
    const target = { x: 0, y: 0, width: 300, height: 130 };
    expect(leafCandidatePoints(quads, leafBox, { x: 0.1, y: 0.25 }, target, view)).toEqual([
      { x: 30, y: 110 },
      { x: 150, y: 120 },
    ]);
    // Outside the target's box (the spacing pushed it out): no point to try.
    expect(leafCandidatePoints(quads, leafBox, undefined, { ...target, height: 90 }, view)).toEqual(
      [],
    );
    // A label of the target isn't clipped to the target.
    expect(leafCandidatePoints(quads, leafBox, undefined, null, view)).toEqual([
      { x: 150, y: 120 },
    ]);
    expect(leafCandidatePoints(quads, null, undefined, target, view)).toEqual([]);
  });

  it('puts padding points at the middle of each edge, then the corners, 2 px inside', () => {
    const view = { width: 800, height: 600 };
    expect(insetPoints({ x: 10, y: 20, width: 100, height: 40 }, view)).toEqual([
      { x: 60, y: 22 },
      { x: 60, y: 57 },
      { x: 12, y: 40 },
      { x: 107, y: 40 },
      { x: 12, y: 22 },
      { x: 107, y: 22 },
      { x: 12, y: 57 },
      { x: 107, y: 57 },
    ]);
    expect(insetPoints({ x: 0, y: 0, width: 4, height: 40 }, view)).toEqual([]);
    expect(insetPoints(null, view)).toEqual([]);
  });

  it('boxes the quads of the live run’s element, or none without quads', () => {
    expect(quadsBox([[10, 20, 30, 20, 30, 40, 10, 40]])).toEqual({
      x: 10,
      y: 20,
      width: 20,
      height: 20,
    });
    expect(quadsBox([])).toBeNull();
    expect(quadsBox([[1, 2, 3]])).toBeNull();
  });
});

describe('runFlowSteps with click leaves', () => {
  it('passes each click step the live run’s element, and reports a declined click', async () => {
    const asked: unknown[] = [];
    const recorded: [number, unknown][] = [];
    const element = {
      click: async (_t: number, leaf?: { expect?: unknown; onLeaf?: (l: unknown) => void }) => {
        asked.push(leaf?.expect);
        leaf?.onLeaf?.({ path: [] });
        if (leaf?.expect === null) throw new ClickDeclinedError('leaf');
      },
      describe: async () => ({ field: false }),
    };
    const driver = {
      url: () => 'https://app.test/',
      goto: async () => undefined,
      find: async () => element,
      settle: async () => undefined,
    } as unknown as FlowDriver;
    const flow = parseFlow({
      format: 'clear-a11y-flow',
      version: 1,
      id: 'leaves',
      name: 'Leaves',
      start: 'https://app.test/',
      steps: [
        { do: 'click', target: { css: '.a' } },
        { do: 'click', target: { css: '.b' } },
        { do: 'scan', state: 'after' },
      ],
    });
    if (!flow.ok) throw new Error(JSON.stringify(flow.issues));
    const live = await runFlowSteps(driver, flow.flow, {
      values: new Map(),
      allowedOrigins: ['https://app.test'],
      onScan: async () => undefined,
      onClickLeaf: (i, leaf) => recorded.push([i, leaf]),
    });
    expect(live).toEqual({ ok: true });
    expect(recorded).toEqual([
      [0, { path: [] }],
      [1, { path: [] }],
    ]);
    asked.length = 0;
    const spaced = await runFlowSteps(driver, flow.flow, {
      values: new Map(),
      allowedOrigins: ['https://app.test'],
      onScan: async () => undefined,
      clickLeaves: new Map([[0, { path: [] }]]),
    });
    // Step 2 has no element recorded: it asks for one it can't have, and the click declines.
    expect(asked).toEqual([{ path: [] }, null]);
    expect(spaced).toMatchObject({ ok: false, step: 1, declined: 'leaf' });
  });
});
