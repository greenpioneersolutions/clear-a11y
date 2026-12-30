import { parseFlow } from './flow.js';
import {
  looksSecretField,
  looksSecretValue,
  RECORDER_LIMITS,
  RecorderConversionError,
  recorderToFlow,
  recorderWords,
  type ConvertedFlowStep,
} from './flow-recorder.js';

const PASSWORD = 'Tr0ub4dor&3-horse';
const EMAIL = 'reader@example.test';
const CARD = '4111 1111 1111 1111';
const CVV = '737';
const POSTCODE = 'SW1A 1AA';

/** A Chrome DevTools Recorder export: sign in, add a book to the basket, check out and pay. */
const signInCheckout = (): { title: string; steps: Record<string, unknown>[] } => ({
  title: 'Sign in and check out',
  steps: [
    {
      type: 'setViewport',
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
      isLandscape: false,
    },
    {
      type: 'navigate',
      url: 'https://shop.example.test/',
      assertedEvents: [{ type: 'navigation', url: 'https://shop.example.test/', title: 'Shop' }],
    },
    {
      type: 'click',
      target: 'main',
      selectors: [
        ['aria/Sign in[role="link"]'],
        ['#nav > a.sign-in'],
        ['xpath///*[@id="nav"]/a[2]'],
        ['pierce/#nav > a.sign-in'],
        ['text/Sign in'],
      ],
      offsetX: 20,
      offsetY: 10,
      assertedEvents: [
        { type: 'navigation', url: 'https://shop.example.test/sign-in', title: 'Sign in' },
      ],
    },
    {
      type: 'click',
      target: 'main',
      selectors: [['aria/Email'], ['#email']],
      offsetX: 5,
      offsetY: 5,
    },
    {
      type: 'change',
      value: EMAIL,
      selectors: [['aria/Email'], ['#email'], ['xpath///*[@id="email"]'], ['pierce/#email']],
      target: 'main',
    },
    { type: 'keyDown', target: 'main', key: 'Tab' },
    { type: 'keyUp', target: 'main', key: 'Tab' },
    {
      type: 'change',
      value: PASSWORD,
      selectors: [
        ['aria/Password'],
        ['#password'],
        ['xpath///*[@id="password"]'],
        ['pierce/#password'],
      ],
      target: 'main',
    },
    { type: 'keyDown', target: 'main', key: 'Enter' },
    {
      type: 'keyUp',
      target: 'main',
      key: 'Enter',
      assertedEvents: [
        { type: 'navigation', url: 'https://shop.example.test/account', title: 'Your account' },
      ],
    },
    { type: 'waitForElement', target: 'main', selectors: [['text/Your account']] },
    {
      type: 'navigate',
      url: 'https://shop.example.test/books/1',
      assertedEvents: [{ type: 'navigation', url: 'https://shop.example.test/books/1' }],
    },
    {
      type: 'click',
      target: 'main',
      selectors: [['aria/Add to basket[role="button"]'], ['button.add']],
      offsetX: 1,
      offsetY: 1,
      assertedEvents: [{ type: 'navigation', url: 'https://shop.example.test/basket' }],
    },
    {
      type: 'click',
      target: 'main',
      selectors: [['aria/Check out[role="link"]'], ['a.checkout']],
      offsetX: 1,
      offsetY: 1,
      assertedEvents: [{ type: 'navigation', url: 'https://shop.example.test/checkout' }],
    },
    {
      type: 'change',
      value: CARD,
      selectors: [['aria/Card number'], ['#cc-number']],
      target: 'main',
    },
    {
      type: 'change',
      value: CVV,
      selectors: [['aria/Security code'], ['input[autocomplete="cc-csc"]']],
      target: 'main',
    },
    {
      type: 'change',
      value: 'standard',
      selectors: [['aria/Delivery[role="combobox"]'], ['#delivery']],
      target: 'main',
    },
    {
      type: 'change',
      value: POSTCODE,
      selectors: [['aria/Postcode'], ['#postcode']],
      target: 'main',
    },
    { type: 'scroll', target: 'main', x: 0, y: 400 },
    { type: 'hover', target: 'main', selectors: [['aria/Help[role="button"]']] },
    {
      type: 'click',
      target: 'main',
      selectors: [['aria/Place order[role="button"]'], ['#place-order']],
      offsetX: 1,
      offsetY: 1,
    },
    {
      type: 'waitForExpression',
      target: 'main',
      expression: "document.title.includes('Thanks')",
    },
  ],
});

const stepsOf = (steps: ConvertedFlowStep[], kind: string) => steps.filter((s) => s.do === kind);
const everything = (r: unknown) => JSON.stringify(r);

describe('recorderToFlow: a sign-in and checkout recording', () => {
  it('converts every step to a flow that parseFlow accepts', () => {
    const r = recorderToFlow(signInCheckout());
    expect(r.todos).toBe(0);
    expect(r.issues).toEqual([]);
    expect(r.valid).toBe(true);
    expect(parseFlow(r.flow).ok).toBe(true);
    expect(r.flow).toMatchObject({
      format: 'clear-a11y-flow',
      version: 1,
      id: 'sign-in-and-check-out',
      name: 'Sign in and check out',
      start: 'https://shop.example.test/',
    });
    expect(r.flow.steps).toEqual([
      { do: 'scan', state: 'home' },
      { do: 'click', target: { role: 'link', name: 'Sign in' } },
      { do: 'waitFor', url: '/sign-in' },
      { do: 'scan', state: 'sign-in' },
      { do: 'click', target: { text: 'Email' } },
      { do: 'type', target: { label: 'Email' }, value: '${secret:email}' },
      { do: 'press', key: 'Tab' },
      { do: 'type', target: { label: 'Password' }, value: '${secret:password}' },
      { do: 'press', key: 'Enter' },
      { do: 'waitFor', url: '/account' },
      { do: 'scan', state: 'account' },
      { do: 'waitFor', target: { text: 'Your account' } },
      { do: 'go', url: '/books/1' },
      { do: 'scan', state: '1' },
      { do: 'click', target: { role: 'button', name: 'Add to basket' } },
      { do: 'waitFor', url: '/basket' },
      { do: 'scan', state: 'basket' },
      { do: 'click', target: { role: 'link', name: 'Check out' } },
      { do: 'waitFor', url: '/checkout' },
      { do: 'scan', state: 'checkout' },
      { do: 'type', target: { label: 'Card number' }, value: '${secret:card-number}' },
      { do: 'type', target: { label: 'Security code' }, value: '${secret:security-code}' },
      {
        do: 'type',
        target: { role: 'combobox', name: 'Delivery' },
        value: '${secret:delivery}',
      },
      { do: 'type', target: { label: 'Postcode' }, value: '${secret:postcode}' },
      { do: 'click', target: { role: 'button', name: 'Place order' } },
      { do: 'scan', state: 'end' },
    ]);
  });

  it('never copies typed text anywhere in the result', () => {
    const text = everything(recorderToFlow(signInCheckout()));
    for (const secret of [PASSWORD, EMAIL, CARD, '4111', CVV, POSTCODE, 'standard'])
      expect(text).not.toContain(secret);
  });

  it('keeps no JavaScript from waitForExpression', () => {
    const r = recorderToFlow(signInCheckout());
    expect(everything(r)).not.toContain('document.title');
    expect(r.warnings.some((w) => w.message.includes('waitForExpression'))).toBe(true);
  });

  it('lists the placeholders and the fields that look secret in the warnings', () => {
    const r = recorderToFlow(signInCheckout());
    expect(r.placeholders).toEqual([
      '${secret:email}',
      '${secret:password}',
      '${secret:card-number}',
      '${secret:security-code}',
      '${secret:delivery}',
      '${secret:postcode}',
    ]);
    const secretLine = r.warnings.find((w) => w.message.startsWith('Fields that look secret'));
    expect(secretLine?.message).toContain('${secret:password}');
    expect(secretLine?.message).toContain('${secret:card-number}');
    expect(secretLine?.message).toContain('${secret:security-code}');
    expect(secretLine?.message).not.toContain('${secret:postcode}');
    expect(r.warnings.some((w) => w.message.includes('startSignedOut'))).toBe(true);
  });

  it('warns about what it dropped and the scan steps it added', () => {
    const r = recorderToFlow(signInCheckout());
    const messages = r.warnings.map((w) => w.message).join('\n');
    expect(messages).toContain('setViewport was dropped');
    expect(messages).toContain('1 scroll step was dropped');
    expect(messages).toContain('hover on button "Help" was dropped');
    expect(messages).toContain('Added 7 scan steps');
    expect(messages).toContain('may be a drop-down list');
  });

  it('reuses a field placeholder and keeps a cleared field empty', () => {
    const rec = signInCheckout();
    rec.steps.push(
      { type: 'change', value: 'other@example.test', selectors: [['aria/Email']], target: 'main' },
      { type: 'change', value: '', selectors: [['aria/Postcode']], target: 'main' },
    );
    const r = recorderToFlow(rec);
    expect(r.valid).toBe(true);
    expect(r.placeholders).toHaveLength(6);
    const types = stepsOf(r.flow.steps, 'type') as { value: string }[];
    expect(types.slice(-2).map((t) => t.value)).toEqual(['${secret:email}', '']);
    expect(everything(r)).not.toContain('other@example.test');
  });

  it('searches for secret text down to 3 characters and other text down to 4', () => {
    const rec = signInCheckout();
    rec.steps.push(
      { type: 'change', value: 'abc', selectors: [['aria/Search']], target: 'main' },
      {
        type: 'click',
        target: 'main',
        selectors: [[`aria/Order ${CVV}[role="button"]`], ['#order']],
        offsetX: 1,
        offsetY: 1,
      },
      {
        type: 'click',
        target: 'main',
        selectors: [['aria/abc[role="link"]'], ['#abc']],
        offsetX: 1,
        offsetY: 1,
      },
    );
    const r = recorderToFlow(rec);
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { css: '#order' } });
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { role: 'link', name: 'abc' } });
    expect(everything(r)).not.toContain(CVV);
  });

  it('withholds text that looks like a card number or a token in any field', () => {
    const rec = signInCheckout();
    rec.steps.push(
      { type: 'change', value: '4000 0566 5566 5556', selectors: [['aria/Notes']], target: 'main' },
      {
        type: 'change',
        value: 'ghp_a1b2c3d4e5f6g7h8i9j0',
        selectors: [['aria/Comment']],
        target: 'main',
      },
    );
    const text = everything(recorderToFlow(rec));
    expect(text).not.toContain('4000 0566');
    expect(text).not.toContain('ghp_a1b2');
  });

  it('takes the flow id from the options', () => {
    expect(recorderToFlow(signInCheckout(), { id: 'shop-checkout' }).flow.id).toBe('shop-checkout');
    expect(() => recorderToFlow(signInCheckout(), { id: 'not ok!' })).toThrow(
      RecorderConversionError,
    );
  });
});

describe('recorderToFlow: typed text never leaks through other fields', () => {
  it('drops a selector that holds typed text and uses the next one', () => {
    const rec = signInCheckout();
    rec.steps.push({
      type: 'click',
      target: 'main',
      selectors: [[`aria/Signed in as ${EMAIL}[role="button"]`], ['#account-menu']],
      offsetX: 1,
      offsetY: 1,
    });
    const r = recorderToFlow(rec);
    expect(everything(r)).not.toContain(EMAIL);
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { css: '#account-menu' } });
    expect(r.warnings.some((w) => w.message.includes('selector holding typed text'))).toBe(true);
  });

  it('refuses a navigate address that holds typed text', () => {
    const rec = signInCheckout();
    rec.steps.push({
      type: 'navigate',
      url: `https://shop.example.test/search?q=${encodeURIComponent(POSTCODE)}`,
    });
    const r = recorderToFlow(rec);
    expect(everything(r)).not.toContain('SW1A');
    expect(r.todos).toBe(1);
    expect(r.valid).toBe(false);
  });

  it('does not use a title that holds the password', () => {
    const rec = { ...signInCheckout(), title: `Login ${PASSWORD}` };
    const r = recorderToFlow(rec);
    expect(everything(r)).not.toContain(PASSWORD);
    expect(r.flow.name).toBe('Recorded flow (from Chrome DevTools Recorder)');
    expect(r.flow.id).toBe('recorded-flow');
  });

  it('collapses character keys pressed one by one into a TODO without the characters', () => {
    const rec = signInCheckout();
    const keys = ['h', 'u', 'n', 't', 'e', 'r', '2'];
    for (const key of keys) {
      rec.steps.push({ type: 'keyDown', target: 'main', key });
      rec.steps.push({ type: 'keyUp', target: 'main', key });
    }
    const r = recorderToFlow(rec);
    expect(r.todos).toBe(1);
    expect(stepsOf(r.flow.steps, 'press').map((s) => (s as { key: string }).key)).toEqual([
      'Tab',
      'Enter',
    ]);
    expect(everything(r)).not.toContain('hunter2');
  });

  it('refuses a key combination', () => {
    const rec = signInCheckout();
    rec.steps.push(
      { type: 'keyDown', target: 'main', key: 'Control' },
      { type: 'keyDown', target: 'main', key: 'v' },
      { type: 'keyUp', target: 'main', key: 'v' },
      { type: 'keyUp', target: 'main', key: 'Control' },
    );
    const r = recorderToFlow(rec);
    expect(r.todos).toBe(1);
    expect(r.flow.steps).toContainEqual(expect.objectContaining({ do: 'TODO', recordedStep: 24 }));
  });
});

describe('recorderToFlow: selectors a flow cannot use', () => {
  const recording = () => ({
    title: 'Shadow DOM widget',
    steps: [
      { type: 'navigate', url: 'https://app.example.test/settings' },
      {
        type: 'click',
        target: 'main',
        selectors: [['pierce/#save'], ['xpath///html/body/div[2]/button']],
        offsetX: 1,
        offsetY: 1,
      },
      {
        type: 'click',
        target: 'main',
        selectors: [['my-app', '#inner-button']],
        offsetX: 1,
        offsetY: 1,
      },
      {
        type: 'click',
        target: 'main',
        selectors: [['xpath///*[@id="go"]'], ['pierce/#go']],
        offsetX: 1,
        offsetY: 1,
      },
      {
        type: 'click',
        target: 'main',
        selectors: [['div >> text=Go'], ['button:has-text("Go")'], ['text/Go on']],
        offsetX: 1,
        offsetY: 1,
      },
      {
        type: 'change',
        value: PASSWORD,
        selectors: [['pierce/input[type="password"]']],
        target: 'main',
      },
    ],
  });

  it('writes a TODO step for each step with no usable selector, so parseFlow refuses the flow', () => {
    const r = recorderToFlow(recording());
    expect(r.todos).toBe(3);
    expect(r.valid).toBe(false);
    const parsed = parseFlow(r.flow);
    expect(parsed.ok).toBe(false);
    const todos = stepsOf(r.flow.steps, 'TODO');
    expect(todos.map((t) => (t as { recordedStep: number }).recordedStep)).toEqual([2, 3, 6]);
    expect(todos[0]).toMatchObject({
      recordedType: 'click',
      recordedSelectors: ['pierce/#save', 'xpath///html/body/div[2]/button'],
    });
    expect((todos[1] as { note: string }).note).toContain('shadow root');
  });

  it('maps an XPath id to CSS and refuses Playwright selector syntax', () => {
    const r = recorderToFlow(recording());
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { css: '#go' } });
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { text: 'Go on' } });
    expect(everything(r.flow)).not.toContain('>>');
    expect(everything(r.flow)).not.toContain(':has-text');
  });

  it('keeps the password out of a TODO step', () => {
    const r = recorderToFlow(recording());
    expect(everything(r)).not.toContain(PASSWORD);
    expect(stepsOf(r.flow.steps, 'TODO')[2]).toMatchObject({
      recordedType: 'change',
      recordedSelectors: ['pierce/input[type="password"]'],
    });
  });
});

describe('recorderToFlow: text typed across steps, encoded text and secrets in addresses', () => {
  const base = (steps: Record<string, unknown>[]) => ({
    title: 'Shop',
    steps: [{ type: 'navigate', url: 'https://shop.example.test/sign-in' }, ...steps],
  });
  const click = (selectors: string[][]) => ({
    type: 'click',
    target: 'main',
    selectors,
    offsetX: 1,
    offsetY: 1,
  });

  it('withholds a password typed one key at a time when it shows up in a later address', () => {
    const steps: Record<string, unknown>[] = [click([['aria/Password'], ['#password']])];
    for (const key of 'hunter22') {
      steps.push({ type: 'keyDown', target: 'main', key });
      steps.push({ type: 'keyUp', target: 'main', key });
    }
    steps.push(
      { type: 'keyDown', target: 'main', key: 'Enter' },
      { type: 'navigate', url: 'https://shop.example.test/welcome?u=hunter22' },
      click([['text/Hi hunter22'], ['#hi']]),
    );
    const r = recorderToFlow(base(steps));
    expect(JSON.stringify(r)).not.toContain('hunter22');
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { css: '#hi' } });
  });

  it('withholds a one-time code split over six boxes when its joined value shows up later', () => {
    const steps: Record<string, unknown>[] = [];
    '481592'.split('').forEach((digit, i) => {
      steps.push({
        type: 'change',
        target: 'main',
        value: digit,
        selectors: [[`aria/Digit ${i + 1}`], [`#d${i + 1}`]],
      });
    });
    steps.push(
      { type: 'navigate', url: 'https://shop.example.test/verified?c=481592' },
      click([['text/Code 481592 accepted'], ['#ok']]),
    );
    const r = recorderToFlow(base(steps));
    expect(JSON.stringify(r)).not.toContain('481592');
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { css: '#ok' } });
    expect(r.todos).toBe(1);
  });

  it('finds a typed value in its encoded forms in a later address', () => {
    const r = recorderToFlow(
      base([
        { type: 'change', target: 'main', value: 'Hunter2!', selectors: [['aria/Password']] },
        { type: 'navigate', url: 'https://shop.example.test/next?r=hunter2%21' },
        { type: 'navigate', url: "https://shop.example.test/next?r=Hunter2!'" },
      ]),
    );
    expect(r.todos).toBe(2);
    expect(JSON.stringify(r).toLowerCase()).not.toContain('hunter2');
  });

  it('drops fragments, and refuses addresses with a parameter that looks like a credential', () => {
    const r = recorderToFlow(
      base([
        { type: 'navigate', url: 'https://shop.example.test/search?lang=en#section-2' },
        {
          type: 'navigate',
          url: 'https://shop.example.test/login?lang=en&magic_token=abc123secret#x',
        },
        { type: 'navigate', url: 'https://shop.example.test/cb?sessionId=s3ss10n' },
        { type: 'navigate', url: 'https://shop.example.test/done#access_token=xyz789tok' },
      ]),
    );
    expect(r.flow.steps).toContainEqual({ do: 'go', url: '/search?lang=en' });
    expect(r.flow.steps).toContainEqual({ do: 'go', url: '/done' });
    expect(r.todos).toBe(2);
    const text = JSON.stringify(r);
    for (const secret of ['abc123secret', 's3ss10n', 'xyz789tok', 'section-2'])
      expect(text).not.toContain(secret);
    expect(r.warnings.some((w) => w.message.includes('"magic_token"'))).toBe(true);
    expect(r.warnings.some((w) => w.message.includes('"sessionId"'))).toBe(true);
  });

  it('explains why the first address cannot be the start, without the value', () => {
    let message = '';
    try {
      recorderToFlow({
        steps: [
          { type: 'navigate', url: 'https://shop.example.test/reset?code=Zq81pX' },
          { type: 'click', selectors: [['aria/Reset[role="button"]']] },
        ],
      });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('first page load');
    expect(message).toContain('"code"');
    expect(message).not.toContain('Zq81pX');

    message = '';
    try {
      recorderToFlow({
        steps: [
          { type: 'navigate', url: 'https://admin.example.test/' },
          { type: 'change', value: 'admin', selectors: [['aria/User name']] },
        ],
      });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('first page load');
    expect(message).toContain('typed in the recording');
    expect(message).not.toContain('admin');
  });

  it('does not refuse typed words that also appear in its own wording or keys', () => {
    const r = recorderToFlow({
      title: 'Notes',
      steps: [
        { type: 'navigate', url: 'https://notes.example.test/' },
        { type: 'change', value: 'flow', selectors: [['aria/Topic']] },
        { type: 'change', value: 'name', selectors: [['aria/Title']] },
        { type: 'change', value: 'text', selectors: [['aria/Body']] },
        { type: 'change', value: 'clear', selectors: [['aria/Mode']] },
        { type: 'change', value: '123', selectors: [['aria/CVV']] },
        click([['aria/Save[role="button"]']]),
      ],
    });
    expect(r.valid).toBe(true);
    expect(r.placeholders).toEqual([
      '${secret:topic}',
      '${secret:title}',
      '${secret:body}',
      '${secret:mode}',
      '${secret:cvv}',
    ]);
  });

  it('checks values with quotes and backslashes as raw text', () => {
    const value = 'pa"ss\\wo\'rd';
    const r = recorderToFlow(
      base([
        { type: 'change', target: 'main', value, selectors: [['aria/Password']] },
        click([[`aria/Hello ${value}[role="button"]`], ['#hello']]),
      ]),
    );
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { css: '#hello' } });
    expect(JSON.stringify(r)).not.toContain(JSON.stringify(value).slice(1, -1));
  });
});

describe('recorderToFlow: customStep and steps in other tabs or frames', () => {
  it('refuses a customStep without copying it', () => {
    const r = recorderToFlow({
      title: 'Custom',
      steps: [
        { type: 'navigate', url: 'https://shop.example.test/' },
        { type: 'customStep', name: 'evil', parameters: { script: 'alert(document.cookie)' } },
      ],
    });
    expect(r.todos).toBe(1);
    expect(r.valid).toBe(false);
    expect(everything(r)).not.toContain('alert(');
    expect(everything(r)).not.toContain('evil');
    expect(r.warnings.some((w) => w.step === 2 && w.message.includes('customStep'))).toBe(true);
  });

  it('refuses steps in another tab and in a frame, and keeps their typed text out', () => {
    const r = recorderToFlow({
      title: 'Pay in a popup',
      steps: [
        { type: 'navigate', url: 'https://shop.example.test/checkout' },
        {
          type: 'click',
          target: 'main',
          selectors: [['aria/Pay with Wallet[role="button"]']],
          offsetX: 1,
          offsetY: 1,
        },
        {
          type: 'change',
          target: 'https://wallet.example.test/popup',
          value: PASSWORD,
          selectors: [['aria/Wallet password']],
        },
        {
          type: 'change',
          target: 'main',
          frame: [0],
          value: CARD,
          selectors: [['aria/Card number'], ['#cardnumber']],
        },
        { type: 'close', target: 'https://wallet.example.test/popup' },
      ],
    });
    expect(r.todos).toBe(3);
    expect(r.valid).toBe(false);
    const text = everything(r);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain('4111');
    expect(r.warnings.filter((w) => w.message.includes('another tab'))).toHaveLength(2);
    expect(r.warnings.some((w) => w.message.includes('inside a frame'))).toBe(true);
  });

  it('turns an unknown step type into a TODO', () => {
    const r = recorderToFlow({
      steps: [{ type: 'navigate', url: 'https://shop.example.test/' }, { type: 'teleport' }],
    });
    expect(r.todos).toBe(1);
    expect(r.flow.id).toBe('recorded-flow');
  });
});

describe('recorderToFlow: limits and malformed input', () => {
  it('refuses text that is not JSON or not a Recorder export', () => {
    expect(() => recorderToFlow('{ nope')).toThrow(RecorderConversionError);
    expect(() => recorderToFlow('[]')).toThrow(/steps/);
    expect(() => recorderToFlow({ title: 'x' })).toThrow(/steps/);
  });

  it('refuses a recording over the size limit', () => {
    const big = JSON.stringify({
      steps: [{ type: 'navigate', url: 'https://a.example/' }],
      title: 'x'.repeat(RECORDER_LIMITS.maxBytes),
    });
    expect(() => recorderToFlow(big)).toThrow(/larger than/);
  });

  it('refuses a recording with too many steps', () => {
    const steps = Array.from({ length: RECORDER_LIMITS.maxSteps + 1 }, () => ({ type: 'scroll' }));
    expect(() => recorderToFlow({ steps })).toThrow(/more than/);
  });

  it('refuses a recording with no page load to start from', () => {
    expect(() => recorderToFlow({ steps: [{ type: 'scroll' }] })).toThrow(/nowhere to start/);
    expect(() =>
      recorderToFlow({ steps: [{ type: 'navigate', url: 'javascript:alert(1)' }] }),
    ).toThrow(/first page load .*http:\/\/ or https:\/\//);
    expect(() =>
      recorderToFlow({ steps: [{ type: 'navigate', url: 'file:///etc/passwd' }] }),
    ).toThrow(/first page load/);
  });

  it('refuses a recording whose flow would have more than 200 steps', () => {
    const steps: unknown[] = [{ type: 'navigate', url: 'https://a.example/' }];
    for (let i = 0; i < 250; i++)
      steps.push({
        type: 'click',
        selectors: [[`aria/Item ${i}[role="button"]`]],
        offsetX: 1,
        offsetY: 1,
      });
    expect(() => recorderToFlow({ steps })).toThrow(/at most 200/);
  });

  it('stops adding scan steps at 50 and says so', () => {
    const steps: unknown[] = [];
    for (let i = 0; i < 60; i++) steps.push({ type: 'navigate', url: `https://a.example/p${i}` });
    const r = recorderToFlow({ steps });
    expect(stepsOf(r.flow.steps, 'scan')).toHaveLength(50);
    expect(r.valid).toBe(true);
    expect(r.warnings.some((w) => w.message.includes('at most 50 scan steps'))).toBe(true);
  });

  it('handles long adversarial strings in selectors, keys, URLs and the title', () => {
    const long = 'a'.repeat(100_000);
    const roles = '[role="'.repeat(20_000);
    const r = recorderToFlow({
      title: `${'-'.repeat(50_000)}x`,
      steps: [
        { type: 'navigate', url: `https://a.example/${'b'.repeat(5000)}` },
        { type: 'navigate', url: 'https://a.example/' },
        {
          type: 'click',
          selectors: [
            [`aria/${long}`],
            [`aria/x${roles}"]`],
            [`xpath///*[@id="${'i'.repeat(5000)}"]`],
            [`${'a:'.repeat(400)}b`],
            [`text/${' '.repeat(500)}`],
            ['aria/Fine[role="button"]'],
          ],
        },
        { type: 'keyDown', key: long },
        { type: 'change', value: long, selectors: [[`aria/${'Pass'.repeat(240)}`]] },
        { type: 'waitForElement', selectors: Array.from({ length: 1000 }, () => ['pierce/#x']) },
      ],
    });
    expect(r.flow.steps).toContainEqual({ do: 'click', target: { role: 'button', name: 'Fine' } });
    expect(everything(r)).not.toContain(long.slice(0, 1000));
  });

  it('accepts JSON text as well as a parsed value', () => {
    const r = recorderToFlow(JSON.stringify(signInCheckout()));
    expect(r.valid).toBe(true);
    expect(everything(r)).not.toContain(PASSWORD);
  });
});

describe('looksSecretField', () => {
  it.each([
    [['aria/Password']],
    [['#user_pwd']],
    [['input[type="password"]']],
    [['input[autocomplete="current-password"]']],
    [['input[autocomplete="new-password"]']],
    [['input[autocomplete="one-time-code"]']],
    [['input[autocomplete="cc-number"]']],
    [['aria/Card number']],
    [['#cardNumber']],
    [['aria/CVV']],
    [['aria/PIN']],
    [['aria/Enter your OTP']],
    [['aria/IBAN']],
    [['aria/SSN']],
    [['aria/API token']],
    [['aria/Client secret']],
    [['aria/Passcode']],
  ])('treats %j as secret', (selectors) => {
    expect(looksSecretField(selectors)).toBe(true);
  });

  it.each([
    [['aria/Email']],
    [['aria/Shipping address']],
    [['aria/Search']],
    [['#postcode']],
    [['aria/Spinner speed']],
    [['aria/Footprint']],
  ])('does not treat %j as secret', (selectors) => {
    expect(looksSecretField(selectors)).toBe(false);
  });
});

describe('looksSecretValue', () => {
  it('spots card numbers and tokens', () => {
    expect(looksSecretValue('4111 1111 1111 1111')).toBe(true);
    expect(looksSecretValue('GB33BUKB20201555555555'.replace(/[A-Z]/g, ''))).toBe(true);
    expect(looksSecretValue('sk_live_51Habc123def456ghi')).toBe(true);
    expect(looksSecretValue('reader@example.test')).toBe(false);
    expect(looksSecretValue('12 Baker Street')).toBe(false);
  });
});

describe('recorderWords', () => {
  it('splits on punctuation and camelCase', () => {
    expect(recorderWords('cardNumber cc-csc user_PIN')).toEqual([
      'card',
      'number',
      'cc',
      'csc',
      'user',
      'pin',
    ]);
  });
});
