import { createFinding, summarize, type Finding, type ScanResult } from '@clear-a11y/core';

/** Hostile strings a scanned page could put into a finding. */
export const XSS = {
  script: '<script>alert(1)</script>',
  attr: '"><img src=x onerror=alert(1)>',
  style: '</style><script>alert(2)</script>',
  js: 'javascript:alert(3)',
};

export function sampleFindings(): Finding[] {
  return [
    createFinding({
      ruleId: 'keyboard/focus-order-backward',
      wcag: ['2.4.3', '1.3.2'],
      tier: 'likely',
      confidence: 0.75,
      engine: 'engine-keyboard',
      page: { url: 'http://127.0.0.1:4173/form.html' },
      target: { selector: '#last-name', role: 'textbox', name: 'Last name' },
      message: 'Tab moves from "Country" back up to "Last name".',
      evidence: {
        focusPath: [
          {
            index: 0,
            selector: '#first-name',
            name: 'First name',
            role: 'textbox',
            rect: { x: 0, y: 0, width: 300, height: 40 },
          },
          {
            index: 1,
            selector: '#country',
            name: 'Country',
            role: 'combobox',
            rect: { x: 0, y: 100, width: 620, height: 40 },
          },
          {
            index: 2,
            selector: '#last-name',
            name: 'Last name',
            role: 'textbox',
            rect: { x: 320, y: 0, width: 300, height: 40 },
            backward: true,
          },
          {
            index: 3,
            selector: '#submit',
            name: 'Continue',
            role: 'button',
            rect: { x: 0, y: 180, width: 100, height: 40 },
          },
        ],
      },
    }),
    createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-static',
      page: { url: 'http://127.0.0.1:4173/a.html' },
      target: { selector: '#hero' },
      message: 'Images must have alternative text',
      fix: 'Add an alt attribute. See https://dequeuniversity.com/rules/axe/4.10/image-alt?application=axeAPI.',
      evidence: { html: '<img id="hero" src="hero.png">', screenshot: 'artifacts/hero.png' },
      source: { file: 'src/pages/Home.tsx', line: 12, column: 5, component: 'Home' },
    }),
    createFinding({
      ruleId: 'keyboard/skip-link-missing',
      wcag: ['2.4.1'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'engine-keyboard',
      page: { url: 'http://127.0.0.1:4173/a.html', state: 'menu-open', viewport: 'mobile' },
      target: { selector: '#site-header' },
      message: 'No way to skip the navigation.',
      question: 'Can keyboard users skip this navigation some other way?',
      evidence: { axTree: 'navigation "Main"\n  link "Home"', announcement: 'navigation, Main' },
    }),
  ];
}

export function sampleResult(findings: Finding[] = sampleFindings()): ScanResult {
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:05.000Z',
    targets: ['http://127.0.0.1:4173/form.html', 'http://127.0.0.1:4173/a.html'],
    pages: [
      { url: 'http://127.0.0.1:4173/form.html', viewport: 'desktop', states: ['default'] },
      {
        url: 'http://127.0.0.1:4173/a.html',
        viewport: 'desktop',
        states: ['default', 'menu-open'],
      },
    ],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}

/** A finding whose every page-derived field carries a hostile payload. */
export function hostileFinding(): Finding {
  return createFinding({
    ruleId: 'static/label',
    wcag: ['4.1.2'],
    tier: 'needs-review',
    confidence: 0.6,
    engine: 'engine-static',
    page: { url: XSS.js, state: XSS.attr, viewport: XSS.script },
    target: { selector: `#${XSS.attr}`, name: XSS.script, role: XSS.attr },
    message: `Label missing ${XSS.script}`,
    fix: `Fix ${XSS.style}`,
    question: `Is ${XSS.attr} labelled?`,
    evidence: {
      html: `<input id='${XSS.attr}'>${XSS.script}`,
      axTree: XSS.style,
      announcement: XSS.script,
      screenshot: `data:image/png;base64,AAAA" onerror="alert(4)`,
      focusPath: [
        {
          index: 0,
          selector: XSS.attr,
          name: XSS.script,
          rect: { x: 0, y: 0, width: 10, height: 10 },
        },
        {
          index: 1,
          selector: XSS.script,
          name: XSS.attr,
          backward: true,
          rect: { x: 0, y: 100, width: 10, height: 10 },
        },
      ],
    },
  });
}

/**
 * A retest result: the sample findings are the current scan; the previous report had a fixed
 * button, a still-open focus-order finding (same id), a removed element and a hostile manual note.
 */
export function sampleRetestResult(): ScanResult {
  const current = sampleFindings();
  const [still, ...rest] = current;
  const fixed = createFinding({
    ruleId: 'keyboard/click-not-focusable',
    wcag: ['2.1.1'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-keyboard',
    page: { url: 'http://127.0.0.1:4173/form.html' },
    target: { selector: '#save', name: 'Save' },
    message: '"Save" responds to mouse clicks but cannot be reached with Tab.',
  });
  const removed = createFinding({ ...fixed, id: undefined, target: { selector: '#promo' } });
  const manual = createFinding({
    ruleId: 'manual/note',
    wcag: ['3.3.2'],
    tier: 'likely',
    confidence: 1,
    engine: 'human',
    page: { url: 'http://127.0.0.1:4173/form.html' },
    target: { selector: XSS.attr },
    message: XSS.script,
  });
  return {
    ...sampleResult(current),
    retest: {
      previous: {
        file: 'report.json',
        startedAt: '2026-11-01T10:00:00.000Z',
        tool: { name: 'clear-a11y', version: '0.1.0' },
        findings: 3,
        review: 'review-session.json',
        manualFindings: 1,
      },
      counts: {
        resolved: 1,
        'resolved-differently': 0,
        'still-open': 1,
        changed: 0,
        'element-removed': 1,
        'not-verifiable': 1,
      },
      items: [
        {
          previous: fixed,
          status: 'resolved',
          locatedBy: 'selector',
          currentSelector: '#save',
          currentFindingIds: [],
          checks: [
            { id: 'focusable', label: 'Reachable with the Tab key', passed: true },
            { id: 'enter', label: 'Enter activates it', passed: true },
          ],
          note: 'keyboard/click-not-focusable no longer fires and every fix check passed.',
        },
        {
          previous: still as Finding,
          status: 'still-open',
          locatedBy: 'selector',
          currentFindingIds: [(still as Finding).id],
          checks: [],
          note: 'keyboard/focus-order-backward still fires on this element.',
        },
        {
          previous: removed,
          status: 'element-removed',
          locatedBy: 'none',
          currentFindingIds: [],
          checks: [],
          note: 'The element could not be found.',
          question: 'The element is gone. Was it removed (or replaced) on purpose?',
        },
        {
          previous: manual,
          status: 'not-verifiable',
          locatedBy: 'none',
          currentFindingIds: [],
          checks: [],
          note: 'A tester logged this by hand and no automated check covers it.',
          question: `Is this fixed: "${XSS.script}"?`,
          manual: true,
        },
      ],
      newFindingIds: rest.map((f) => f.id),
    },
  };
}

/**
 * A result with recorded flows (ADR 0035): a checkout flow that stopped after one partly checked
 * scan step (engines not run, replays skipped, a skipped control, a time budget gap and an
 * error), and a sign-in flow that finished with every engine. The typed value shows only as its
 * placeholder, as the runner's redaction leaves it.
 */
export function sampleFlowsResult(): ScanResult {
  const cart = createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1:4173/cart.html', state: 'checkout/cart', viewport: 'desktop' },
    target: { selector: '#cart-thumb' },
    message: 'Images must have alternative text',
  });
  const account = createFinding({
    ruleId: 'keyboard/skip-link-missing',
    wcag: ['2.4.1'],
    tier: 'needs-review',
    confidence: 0.5,
    engine: 'engine-keyboard',
    page: {
      url: 'http://127.0.0.1:4173/account.html',
      state: 'sign-in/account',
      viewport: 'desktop',
    },
    target: { selector: '#site-header' },
    message: 'No way to skip the navigation.',
    question: 'Can keyboard users skip this navigation some other way?',
  });
  // Same state, other viewport: not a finding of the desktop run.
  const mobile = createFinding({
    ...cart,
    id: undefined,
    page: { ...cart.page, viewport: 'mobile' },
  });
  const findings = [cart, account, mobile];
  return {
    ...sampleResult(findings),
    errors: [
      {
        url: 'http://127.0.0.1:4173/cart.html',
        state: 'checkout/cart',
        viewport: 'desktop',
        engine: 'engine-visual',
        message:
          'findings dropped: while it worked on a replay of the step, the page left the allowed sites',
      },
    ],
    incompletePages: [
      {
        url: 'http://127.0.0.1:4173/cart.html',
        state: 'checkout/cart',
        viewport: 'desktop',
        engine: 'engine-at',
        reason: 'time-budget',
      },
      {
        url: 'http://127.0.0.1:4173/cart.html',
        state: 'checkout/cart',
        viewport: 'desktop',
        engine: 'engine-keyboard',
        reason: 'incomplete',
      },
    ],
    flows: [
      {
        id: 'checkout',
        name: 'Checkout <as a guest>',
        file: 'flows/checkout.json',
        viewport: 'desktop',
        status: 'stopped',
        steps: [
          { step: 1, description: 'go to http://127.0.0.1:4173/cart.html' },
          { step: 2, description: 'type into label "Password": ${secret:pw}' },
          { step: 3, description: 'scan "cart"' },
        ],
        stopped: { step: 4, reason: 'click button "Continue" failed: no element matched' },
        scans: [
          {
            step: 3,
            state: 'checkout/cart',
            status: 'scanned',
            url: 'http://127.0.0.1:4173/cart.html',
            enginesNotRun: ['engine-keyboard', 'engine-states', 'ai-alt-text'],
            replaysSkipped:
              'step 2 (click button "Place order") presses a control whose name looks like it commits something',
            replays: { limit: 0, used: 0, failed: 0 },
            skippedControls: [{ selector: '#pay', name: 'Pay now' }],
          },
          { step: 6, state: 'checkout/paid', status: 'not-scanned' },
        ],
      },
      {
        id: 'sign-in',
        name: 'Sign in',
        viewport: 'desktop',
        status: 'completed',
        steps: [
          { step: 1, description: 'go to http://127.0.0.1:4173/account.html' },
          { step: 2, description: 'scan "account"' },
        ],
        scans: [
          {
            step: 2,
            state: 'sign-in/account',
            status: 'scanned',
            url: 'http://127.0.0.1:4173/account.html',
            replays: { limit: 3, used: 3, failed: 1 },
          },
        ],
      },
      {
        id: 'admin',
        name: 'Admin',
        viewport: 'desktop',
        status: 'not-started',
        steps: [],
        stopped: { step: 0, reason: 'the environment variable ADMIN_PASSWORD is not set' },
        scans: [{ step: 3, state: 'admin/home', status: 'not-scanned' }],
      },
    ],
  };
}
