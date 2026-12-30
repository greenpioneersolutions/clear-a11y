import { z } from 'zod';
import { FlowRunSchema, ScanResultSchema } from './report.js';
import {
  describeFlowStep,
  describeFlowTarget,
  FLOW_LIMITS,
  FlowSchema,
  flowCssProblem,
  playwrightPseudoClass,
  flowState,
  flowUrlProblem,
  formatFlowIssues,
  isFlowKey,
  isSafeToActivateOnFlow,
  parseFlow,
  resolveFlowUrl,
  type FlowIssue,
} from './flow.js';

/** The example flow from ADR 0035. */
const example = () => ({
  format: 'clear-a11y-flow',
  version: 1,
  id: 'checkout',
  name: 'Sign in, add a book to the basket and check out',
  start: 'https://shop.example.test/',
  steps: [
    { do: 'go', url: '/sign-in' },
    { do: 'scan', state: 'sign-in' },
    { do: 'type', target: { label: 'Email' }, value: '${env:CLEAR_A11Y_FLOW_SHOP_USER}' },
    { do: 'type', target: { label: 'Password' }, value: '${secret:shop-password}' },
    { do: 'click', target: { role: 'button', name: 'Sign in' } },
    { do: 'waitFor', text: 'Your account' },
    { do: 'go', url: '/books/1' },
    { do: 'click', target: { role: 'button', name: 'Add to basket' } },
    { do: 'waitFor', url: '/basket' },
    { do: 'scan', state: 'basket' },
    { do: 'click', target: { role: 'link', name: 'Check out' } },
    { do: 'select', target: { label: 'Delivery' }, option: 'Standard' },
    { do: 'check', target: { label: 'I accept the terms' } },
    { do: 'scan', state: 'review' },
  ] as Record<string, unknown>[],
});

/** A minimal valid flow with the given steps (a scan step is added at the end). */
const withSteps = (...steps: Record<string, unknown>[]) => ({
  ...example(),
  steps: [...steps, { do: 'scan', state: 'end' }],
});

const issues = (input: unknown): FlowIssue[] => {
  const r = parseFlow(input);
  return r.ok ? [] : r.issues;
};
const lines = (input: unknown) => issues(input).map((i) => `${i.path}: ${i.message}`);

describe('parseFlow', () => {
  it('accepts the example flow from ADR 0035, as an object and as JSON text', () => {
    const r = parseFlow(example());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.flow.id).toBe('checkout');
    expect(r.flow.steps).toHaveLength(14);
    expect(parseFlow(JSON.stringify(example(), null, 2)).ok).toBe(true);
  });

  it('accepts the optional fields: viewports, restore, startSignedOut, timeoutMs and note', () => {
    const r = parseFlow({
      ...example(),
      viewports: ['mobile'],
      restore: 'none',
      startSignedOut: true,
      steps: [
        { do: 'press', key: 'Escape', note: 'close the cookie banner', timeoutMs: 60_000 },
        { do: 'press', key: 'a', target: { css: '#search' } },
        { do: 'check', target: { text: 'Gift wrap' }, checked: false },
        { do: 'waitFor', target: { role: 'heading', name: 'Basket' } },
        { do: 'scan', state: 'basket' },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it('refuses unknown fields at the top level, in steps and in targets, with their location', () => {
    expect(lines({ ...example(), script: 'alert(1)' })).toEqual([
      expect.stringMatching(/^: Unrecognized key.*script/),
    ]);
    expect(lines(withSteps({ do: 'click', target: { css: 'a' }, eval: '1' }))[0]).toMatch(
      /^steps\[0\]: Unrecognized key.*eval/,
    );
    expect(lines(withSteps({ do: 'click', target: { label: 'Email', xpath: '//a' } }))).not.toEqual(
      [],
    );
  });

  it('refuses unknown step kinds, naming the ones it knows', () => {
    for (const kind of ['evaluate', 'upload', 'download', 'script', undefined]) {
      const got = lines(withSteps({ do: kind, code: 'fetch("/")' }));
      expect(got[0]).toMatch(/^steps\[0\]\.do: do must be one of: go, click, type, select/);
    }
  });

  it('refuses an unknown format or a newer version, naming both', () => {
    expect(lines({ ...example(), format: 'chrome-recorder' })).toEqual([
      'format: unknown flow format ("chrome-recorder"); this reader supports "clear-a11y-flow" up to version 1',
    ]);
    expect(lines({ ...example(), version: 2 })).toEqual([
      'version: this flow is "clear-a11y-flow" version 2; this reader supports up to version 1',
    ]);
    expect(lines({ ...example(), format: undefined })[0]).toMatch(/missing/);
    expect(issues({ ...example(), version: 0 })[0]?.path).toBe('version');
    expect(issues({ ...example(), version: '1' })[0]?.path).toBe('version');
  });

  it('refuses text that is not JSON or not an object', () => {
    expect(lines('{"format": ')[0]).toMatch(/^: the flow file is not JSON/);
    expect(lines('[]')).toEqual([': a flow must be a JSON object']);
    expect(lines('null')).toEqual([': a flow must be a JSON object']);
    expect(lines(42)).toEqual([': a flow must be a JSON object']);
  });

  it('refuses files over 256 KiB, as text and as an object', () => {
    const padding = 'x'.repeat(FLOW_LIMITS.maxBytes);
    expect(lines(JSON.stringify({ ...example(), name: padding }))).toEqual([
      ': the flow file is larger than 256 KiB',
    ]);
    expect(lines({ ...example(), name: padding })).toEqual([
      ': the flow file is larger than 256 KiB',
    ]);
    // Multi-byte characters count in UTF-8 bytes, not string length.
    const wide = '€'.repeat(Math.ceil(FLOW_LIMITS.maxBytes / 3) + 10);
    expect(wide.length).toBeLessThan(FLOW_LIMITS.maxBytes);
    expect(lines(`{"x":"${wide}"}`)).toEqual([': the flow file is larger than 256 KiB']);
  });

  it('refuses deeply nested input without crashing', () => {
    const deep = '['.repeat(100_000) + ']'.repeat(100_000);
    expect(parseFlow(deep).ok).toBe(false);
    let nested: unknown = {};
    for (let i = 0; i < 100_000; i++) nested = { a: nested };
    expect(parseFlow(nested).ok).toBe(false);
  });

  it('caps steps at 200 and scan steps at 50, and needs at least one scan step', () => {
    const click = { do: 'click', target: { css: 'a' } };
    expect(lines({ ...example(), steps: Array.from({ length: 201 }, () => click) })).toContain(
      'steps: steps must list at most 200 steps',
    );
    const scans = Array.from({ length: 51 }, (_, i) => ({ do: 'scan', state: `s${i}` }));
    expect(lines({ ...example(), steps: scans })).toEqual([
      'steps: steps may include at most 50 scan steps (found 51)',
    ]);
    expect(parseFlow({ ...example(), steps: scans.slice(0, 50) }).ok).toBe(true);
    expect(lines({ ...example(), steps: [click] })).toEqual([
      'steps: steps must include at least one scan step',
    ]);
    expect(lines({ ...example(), steps: [] })).toEqual([
      'steps: steps must list at least one step',
    ]);
  });

  it('checks ids and state labels: letters, digits and dashes, up to 40, states unique', () => {
    expect(lines({ ...example(), id: 'check out' })).toEqual([
      'id: id may use only letters, digits and dashes',
    ]);
    expect(issues({ ...example(), id: 'a/b' })[0]?.path).toBe('id');
    expect(issues({ ...example(), id: 'a'.repeat(41) })[0]?.path).toBe('id');
    expect(lines(withSteps({ do: 'scan', state: 'a>b' }))).toEqual([
      'steps[0].state: state may use only letters, digits and dashes',
    ]);
    expect(lines(withSteps({ do: 'scan', state: 'x'.repeat(41) }))[0]).toMatch(/at most 40/);
    expect(lines(withSteps({ do: 'scan', state: 'END' }))).toEqual([
      'steps[1].state: state "end" is already used by step 1; each scan step needs its own label',
    ]);
  });

  it('caps names, labels and text at 200 characters and refuses empty or control characters', () => {
    expect(lines({ ...example(), name: 'n'.repeat(201) })).toEqual([
      'name: name must be at most 200 characters',
    ]);
    expect(lines({ ...example(), name: '   ' })).toEqual(['name: name must not be empty']);
    expect(lines(withSteps({ do: 'click', target: { label: 'E\nmail' } }))[0]).toMatch(
      /control characters/,
    );
    expect(
      lines(withSteps({ do: 'click', target: { role: 'button', name: 'x'.repeat(201) } })),
    ).not.toEqual([]);
    expect(lines(withSteps({ do: 'waitFor', text: 't'.repeat(201) }))[0]).toMatch(/at most 200/);
  });

  it('accepts only http and https URLs for start and go, resolving relative ones against start', () => {
    for (const url of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'java\tscript:alert(1)',
      ' javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://shop.example.test/1',
      'ftp://shop.example.test/',
      'chrome://settings',
    ]) {
      expect(issues({ ...example(), start: url })[0]?.path, url).toBe('start');
      expect(issues(withSteps({ do: 'go', url }))[0]?.path, url).toBe('steps[0].url');
    }
    expect(lines({ ...example(), start: '/relative' })).toEqual([
      'start: start must be an absolute http:// or https:// URL',
    ]);
    expect(lines({ ...example(), start: 'https://user:pass@shop.example.test/' })).toEqual([
      'start: start must not contain a user name or password',
    ]);
    expect(issues({ ...example(), start: `https://a.test/${'a'.repeat(2048)}` })[0]?.path).toBe(
      'start',
    );
    expect(parseFlow(withSteps({ do: 'go', url: 'https://other.example.test/x' })).ok).toBe(true);
    expect(parseFlow(withSteps({ do: 'go', url: '../books?id=1#top' })).ok).toBe(true);
  });

  it('checks a press key: one named key or one printable character, no combinations', () => {
    expect(parseFlow(withSteps({ do: 'press', key: 'Enter' })).ok).toBe(true);
    for (const key of ['Control+A', 'Meta+Shift+P', 'enter', '', ' ', '\n', 'ab', 'F12']) {
      expect(issues(withSteps({ do: 'press', key }))[0]?.path, key).toBe('steps[0].key');
    }
  });

  it('needs exactly one of target, text or url in waitFor', () => {
    expect(lines(withSteps({ do: 'waitFor' }))).toEqual([
      'steps[0]: waitFor needs exactly one of target, text or url',
    ]);
    expect(lines(withSteps({ do: 'waitFor', text: 'Done', url: '/done' }))).toEqual([
      'steps[0]: waitFor needs exactly one of target, text or url',
    ]);
  });

  it('caps timeoutMs at 60 seconds', () => {
    expect(lines(withSteps({ do: 'scan', state: 'a', timeoutMs: 60_001 }))).toEqual([
      'steps[0].timeoutMs: timeoutMs must be at most 60000',
    ]);
    expect(issues(withSteps({ do: 'scan', state: 'a', timeoutMs: 0 }))[0]?.path).toBe(
      'steps[0].timeoutMs',
    );
    expect(issues(withSteps({ do: 'scan', state: 'a', timeoutMs: 1.5 }))[0]?.path).toBe(
      'steps[0].timeoutMs',
    );
  });

  it('checks type values: literal text or one allowed placeholder', () => {
    const type = (value: string) => ({ do: 'type', target: { label: 'Search' }, value });
    expect(parseFlow(withSteps(type('blue books'))).ok).toBe(true);
    expect(parseFlow(withSteps(type('$${not a placeholder}'))).ok).toBe(true);
    expect(lines(withSteps(type('${env:GITHUB_TOKEN}')))[0]).toMatch(
      /^steps\[0\]\.value: value placeholder \$\{env:\.\.\.\}: the name must start with CLEAR_A11Y_FLOW_/,
    );
    expect(issues(withSteps(type('${env:AWS_SECRET_ACCESS_KEY}')))[0]?.path).toBe('steps[0].value');
    expect(issues(withSteps(type('pass${env:CLEAR_A11Y_FLOW_X}')))[0]?.path).toBe('steps[0].value');
    expect(issues(withSteps(type('v'.repeat(1001))))[0]?.path).toBe('steps[0].value');
  });

  it('reports several problems at once, each with its own location', () => {
    const got = lines({
      ...example(),
      id: 'bad id',
      steps: [
        { do: 'go', url: 'javascript:alert(1)' },
        { do: 'click', target: { css: 'a >> xpath=//b' } },
        { do: 'scan', state: 'ok' },
      ],
    });
    expect(got).toHaveLength(3);
    // Field problems come in file order; URL checks that need `start` come after them.
    expect(got.map((l) => l.split(':')[0])).toEqual(['id', 'steps[1].target.css', 'steps[0].url']);
  });

  it('handles long adversarial strings in every free-text field quickly', () => {
    // Small enough to pass the size limit, so every field's own checks run on it.
    const evil = `${'$'.repeat(10_000)}{${' '.repeat(10_000)}=`;
    const r = parseFlow({
      ...example(),
      name: evil,
      steps: [
        { do: 'type', target: { css: evil }, value: evil },
        { do: 'press', key: evil },
        { do: 'go', url: evil },
        { do: 'scan', state: evil },
      ],
    });
    expect(r.ok).toBe(false);
  });
});

describe('flowCssProblem', () => {
  it('accepts ordinary CSS selectors', () => {
    for (const css of [
      '#email',
      'form > button[type="submit"]',
      'a:hover',
      '[data-x=y]',
      'li + li',
    ])
      expect(flowCssProblem(css), css).toBeUndefined();
  });

  it('refuses Playwright selector engines and chains', () => {
    for (const css of [
      'a >> b',
      'css=a >> xpath=//b',
      'xpath=//a',
      'text=Sign in',
      'data-testid=submit',
      'internal:role=button',
      'INTERNAL:attr=[x]',
      '//button',
      '..',
      '"Sign in"',
      "'Sign in'",
      '   ',
      'a\nb',
    ]) {
      expect(flowCssProblem(css), css).toBeDefined();
    }
    expect(flowCssProblem('a'.repeat(501))).toMatch(/at most 500/);
  });

  it('refuses Playwright-only pseudo-classes, so a flow cannot match text or run a regex', () => {
    for (const css of [
      'button:has-text("Pay")',
      'p:text-matches("a+b")',
      'span:TEXT("x")',
      'li:text-is("One")',
      'button:visible',
      ':nth-match(li, 2)',
      'div:light(span)',
      'input:right-of(#name)',
      'a:t\\65xt("x")',
    ]) {
      expect(flowCssProblem(css), css).toMatch(/Playwright pseudo-class|escaped/);
    }
    for (const css of [
      'a:hover',
      'li:nth-child(2)',
      'input:not(:disabled)',
      'p::before',
      'a:has(img)',
    ]) {
      expect(flowCssProblem(css), css).toBeUndefined();
    }
    expect(playwrightPseudoClass(`${':a'.repeat(200)}:visible`)).toBe(':visible');
  });

  it('refuses CSS comments, which could hide a pseudo-class from the check', () => {
    expect(flowCssProblem(':/**/text-matches("a")')).toMatch(/comments/);
    expect(flowCssProblem('button:/* x */has-text("Pay")')).toMatch(/comments/);
    expect(flowCssProblem('a /* note */')).toMatch(/comments/);
  });

  it('runs in linear time on a long adversarial selector', () => {
    expect(flowCssProblem(`${'a'.repeat(400)}${' '.repeat(90)}=`)).toMatch(/not a Playwright/);
    expect(flowCssProblem(`${'a'.repeat(400)}${' '.repeat(90)}>`)).toBeUndefined();
    expect(flowCssProblem(`a${'-'.repeat(1_000_000)}`)).toMatch(/at most 500/);
  });
});

describe('flowUrlProblem and resolveFlowUrl', () => {
  it('resolves relative URLs against start', () => {
    expect(resolveFlowUrl('/basket', 'https://shop.example.test/books/1')).toBe(
      'https://shop.example.test/basket',
    );
    expect(() => resolveFlowUrl('data:,x', 'https://shop.example.test/')).toThrow(/data:/);
  });

  it('refuses unparseable URLs', () => {
    expect(flowUrlProblem('http://')).toBeDefined();
    expect(flowUrlProblem('https://[::1')).toBeDefined();
  });
});

describe('isFlowKey', () => {
  it('accepts named keys and single characters, including non-Latin ones', () => {
    for (const key of ['Tab', 'ArrowDown', 'Space', 'a', 'Z', '7', '+', 'é', '😀']) {
      expect(isFlowKey(key), key).toBe(true);
    }
    expect(isFlowKey('\u0085')).toBe(false);
  });
});

describe('helpers', () => {
  it('builds the page state from the flow id and the state label', () => {
    expect(flowState({ id: 'checkout' }, { state: 'basket' })).toBe('checkout/basket');
  });

  it('formats issues one per line', () => {
    expect(
      formatFlowIssues([
        { path: '', message: 'a flow must be a JSON object' },
        { path: 'steps[2].target', message: 'Invalid input' },
      ]),
    ).toBe('a flow must be a JSON object\nsteps[2].target: Invalid input');
  });

  it('turns into a JSON Schema for editors', () => {
    const schema = z.toJSONSchema(FlowSchema, { io: 'input', unrepresentable: 'any' }) as {
      required?: string[];
      additionalProperties?: boolean;
    };
    expect(schema.required).toEqual(
      expect.arrayContaining(['format', 'version', 'id', 'name', 'start', 'steps']),
    );
    expect(schema.additionalProperties).toBe(false);
  });
});

describe('isSafeToActivateOnFlow', () => {
  it('refuses commit-like names and names that cannot be read', () => {
    expect(isSafeToActivateOnFlow('Show details')).toBe(true);
    expect(isSafeToActivateOnFlow('Place order')).toBe(false);
    expect(isSafeToActivateOnFlow('Submit')).toBe(false);
    for (const unreadable of ['', '   ', '\u200b', '→', null, undefined])
      expect(isSafeToActivateOnFlow(unreadable)).toBe(false);
  });
});

describe('describeFlowStep', () => {
  it('describes every step kind with placeholders as written, never resolved', () => {
    expect(describeFlowTarget({ role: 'button', name: 'Sign in' })).toBe('button "Sign in"');
    expect(describeFlowTarget({ css: '#email' })).toBe('css "#email"');
    expect(
      describeFlowStep({
        do: 'type',
        target: { label: 'Password' },
        value: '${secret:shop-password}',
      }),
    ).toBe('type into label "Password": ${secret:shop-password}');
    expect(describeFlowStep({ do: 'go', url: '/basket' })).toBe('go to /basket');
    expect(describeFlowStep({ do: 'click', target: { text: 'Your account' } })).toBe(
      'click text "Your account"',
    );
    expect(
      describeFlowStep({ do: 'select', target: { label: 'Delivery' }, option: 'Standard' }),
    ).toBe('select "Standard" in label "Delivery"');
    expect(describeFlowStep({ do: 'check', target: { label: 'Terms' }, checked: false })).toBe(
      'uncheck label "Terms"',
    );
    expect(describeFlowStep({ do: 'press', key: 'Enter' })).toBe('press Enter');
    expect(describeFlowStep({ do: 'waitFor', url: '/basket' })).toBe(
      'wait for the address to contain "/basket"',
    );
    expect(describeFlowStep({ do: 'scan', state: 'basket' })).toBe('scan "basket"');
  });
});

describe('flow records in the scan result', () => {
  it('accepts a flow run and keeps it in a parsed result', () => {
    const run = {
      id: 'shop',
      name: 'Shop',
      file: 'flows/shop.flow.json',
      viewport: 'desktop',
      status: 'stopped',
      steps: [{ step: 1, description: 'scan "basket"' }],
      stopped: { step: 2, reason: 'timed out after 10000 ms' },
      scans: [
        {
          step: 1,
          state: 'shop/basket',
          status: 'scanned',
          url: 'https://shop.test/basket',
          enginesNotRun: ['engine-keyboard'],
          skippedControls: [{ selector: '#order', name: 'Place order' }],
        },
        { step: 3, state: 'shop/review', status: 'not-scanned' },
      ],
    };
    expect(FlowRunSchema.parse(run)).toEqual(run);
    const result = ScanResultSchema.parse({
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0' },
      startedAt: '',
      finishedAt: '',
      targets: [],
      pages: [],
      findings: [],
      errors: [],
      summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
      flows: [run],
    });
    expect(result.flows).toEqual([run]);
  });
});
