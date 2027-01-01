import { isCommitLikeName, type FlowStep } from '@clear-a11y/core';
import { allRules } from './rules.js';
import {
  autocompleteField,
  commitOf,
  confirmBoxOf,
  DELETE_PHRASES,
  deletionConfirmOf,
  deletionOf,
  deletionSafeguardAfter,
  errorPreventionFinding,
  fieldAsk,
  flowFormJourneyFindings,
  flowPressesBetween,
  formJourneyCheckEnabled,
  formJourneyFindings,
  formJourneyPass,
  formLeadsTo,
  hasMoneyAmount,
  hasPhrase,
  hasPlainPhrase,
  nameAttrWords,
  pressedControl,
  repeatedDeletion,
  repeatedFields,
  reuseOptionOf,
  reversalOf,
  reviewOf,
  sameAsk,
  type FormControl,
  type FormField,
  type PageForm,
  type PageFormView,
} from './form-journey.js';

const BASE = 'http://127.0.0.1:4173/wcag/';

const field = (over: Partial<FormField> = {}): FormField => ({
  selector: '#f',
  tag: 'input',
  type: 'text',
  name: '',
  autocomplete: '',
  label: '',
  rendered: true,
  editable: true,
  filled: false,
  list: false,
  ...over,
});

const form = (over: Partial<PageForm> = {}): PageForm => ({
  selector: 'form',
  action: '',
  search: false,
  fields: [],
  controls: [],
  text: '',
  ...over,
});

const view = (path: string, over: Partial<PageFormView> = {}): PageFormView => ({
  url: `${BASE}${path}`,
  viewport: 'desktop',
  state: 'default',
  title: '',
  heading: '',
  forms: [],
  controls: [],
  ...over,
});

const submit = (name: string, selector = '#submit'): FormControl => ({
  selector,
  kind: 'submit',
  name,
});

/** The seeded 3.3.7 set: a delivery address, then a billing address asked again. */
const address = (prefix: 'ship' | 'bill', section: 'shipping' | 'billing') => [
  field({
    selector: `#${prefix}-line1`,
    name: `${prefix}-line1`,
    autocomplete: `${section} address-line1`,
    label: 'Address line 1',
  }),
  field({
    selector: `#${prefix}-city`,
    name: `${prefix}-city`,
    autocomplete: `${section} address-level2`,
    label: 'Town or city',
  }),
  field({
    selector: `#${prefix}-postcode`,
    name: `${prefix}-postcode`,
    autocomplete: `${section} postal-code`,
    label: 'Postcode',
  }),
];

const shipping = view('3-3-7-redundant-entry/shipping.html', {
  heading: 'Step 1 of 2: Delivery address',
  forms: [
    form({
      selector: '#shipping-form',
      action: `${BASE}3-3-7-redundant-entry/billing.html`,
      fields: address('ship', 'shipping'),
      controls: [submit('Continue to payment')],
    }),
  ],
});

const billing = (over: Partial<PageForm> = {}, page: Partial<PageFormView> = {}) =>
  view('3-3-7-redundant-entry/billing.html', {
    heading: 'Step 2 of 2: Billing address',
    forms: [
      form({
        selector: '#billing-form',
        fields: address('bill', 'billing'),
        controls: [submit('Pay now')],
        ...over,
      }),
    ],
    ...page,
  });

/** The seeded 3.3.4 set: one press pays, and the order can't be cancelled. */
const checkout = (over: Partial<PageForm> = {}, page: Partial<PageFormView> = {}) =>
  view('3-3-4-error-prevention/checkout.html', {
    title: 'Checkout: pay now',
    heading: 'Checkout',
    forms: [
      form({
        selector: '#checkout',
        action: `${BASE}3-3-4-error-prevention/placed.html`,
        fields: [
          field({
            selector: 'input[name="order"]',
            type: 'hidden',
            name: 'order',
            filled: true,
            rendered: false,
          }),
        ],
        controls: [submit('Pay £184.00 now', '#pay-now')],
        ...over,
      }),
    ],
    ...page,
  });

const placed = (page: Partial<PageFormView> = {}) =>
  view('3-3-4-error-prevention/placed.html', {
    title: 'Order placed',
    heading: 'Thank you, your order is placed',
    ...page,
  });

describe('rules', () => {
  it('registers both rules as needs-review runner rules under states/', () => {
    const ids = allRules().map((r) => r.id);
    expect(ids).toContain('states/redundant-entry');
    expect(ids).toContain('states/error-prevention-missing');
    for (const r of allRules().filter(
      (r) => r.id.startsWith('states/redundant') || r.id === 'states/error-prevention-missing',
    )) {
      expect(r.tier).toBe('needs-review');
      expect(r.engine).toBe('runner');
    }
  });

  it('runs when engine-states runs', () => {
    expect(formJourneyCheckEnabled([{ name: 'engine-states' }])).toBe(true);
    expect(formJourneyCheckEnabled([{ name: 'engine-at' }])).toBe(false);
  });
});

describe('words and phrases', () => {
  it('matches phrases as whole words in a row', () => {
    expect(hasPhrase(['same', 'as', 'delivery'], ['same as'])).toBe(true);
    expect(hasPhrase(['as', 'same'], ['same as'])).toBe(false);
    expect(hasPhrase(['payments'], ['payment'])).toBe(false);
  });

  it('splits name attributes at case changes and separators', () => {
    expect(nameAttrWords('cardNumber')).toEqual(['card', 'number']);
    expect(nameAttrWords('card_number')).toEqual(['card', 'number']);
    expect(nameAttrWords('IBAN')).toEqual(['iban']);
  });
});

describe('autocompleteField and fieldAsk', () => {
  it('drops sections and shipping/billing qualifiers', () => {
    expect(autocompleteField('shipping address-line1')).toBe('address-line1');
    expect(autocompleteField('section-a billing postal-code')).toBe('postal-code');
    expect(autocompleteField('home tel')).toBe('tel');
    expect(autocompleteField('on')).toBe('');
    expect(autocompleteField('off')).toBe('');
    expect(autocompleteField('')).toBe('');
    // A token cut by the 200-character cap never counts.
    expect(autocompleteField(`${'section-a '.repeat(19)}shipping postal-code`)).toBe('');
    expect(autocompleteField(`${'section-a '.repeat(18)}email ${'y'.repeat(50)}`)).toBe('email');
  });

  it('leaves out security fields, choices, hidden and search fields', () => {
    expect(fieldAsk(field({ type: 'password', label: 'Password' }))).toBeUndefined();
    expect(
      fieldAsk(field({ autocomplete: 'new-password', label: 'New password' })),
    ).toBeUndefined();
    expect(fieldAsk(field({ autocomplete: 'one-time-code', label: 'Code' }))).toBeUndefined();
    expect(fieldAsk(field({ autocomplete: 'cc-number', label: 'Card' }))).toBeUndefined();
    expect(fieldAsk(field({ label: 'Card number' }))).toBeUndefined();
    expect(fieldAsk(field({ label: 'Security code' }))).toBeUndefined();
    expect(fieldAsk(field({ type: 'checkbox', label: 'Gift wrap' }))).toBeUndefined();
    expect(fieldAsk(field({ type: 'hidden', name: 'order' }))).toBeUndefined();
    expect(fieldAsk(field({ type: 'search', label: 'Search' }))).toBeUndefined();
    expect(fieldAsk(field({ name: 'q', label: 'Find' }))).toBeUndefined();
    expect(fieldAsk(field({}))).toBeUndefined();
  });

  it('compares by autocomplete field when both have one, else by label', () => {
    const a = fieldAsk(field({ autocomplete: 'shipping postal-code', label: 'Postcode' }));
    const b = fieldAsk(field({ autocomplete: 'billing postal-code', label: 'ZIP' }));
    const c = fieldAsk(field({ label: 'Postcode' }));
    const d = fieldAsk(field({ autocomplete: 'email', label: 'Postcode' }));
    expect(a && b && sameAsk(a, b)).toBe(true);
    expect(a && c && sameAsk(a, c)).toBe(true);
    expect(a && d && sameAsk(a, d)).toBe(false);
    const line1 = fieldAsk(field({ label: 'Address line 1' }));
    const line2 = fieldAsk(field({ label: 'Address line 2' }));
    expect(line1 && line2 && sameAsk(line1, line2)).toBe(false);
  });
});

describe('formLeadsTo', () => {
  it('follows the action or a link inside the form, ignoring query and fragment', () => {
    const later = `${BASE}a/next.html`;
    expect(formLeadsTo(form({ action: `${later}?x=1` }), later)).toBe(true);
    expect(
      formLeadsTo(
        form({
          controls: [{ selector: 'a', kind: 'link', name: 'Continue', href: `${later}#top` }],
        }),
        later,
      ),
    ).toBe(true);
    expect(formLeadsTo(form({ action: `${BASE}a/other.html` }), later)).toBe(false);
    expect(formLeadsTo(form(), later)).toBe(false);
  });
});

describe('3.3.7 redundant entry', () => {
  it('asks on the billing step that repeats the delivery address (the seeded set)', () => {
    const findings = formJourneyFindings([shipping, billing()]);
    expect(findings).toHaveLength(1);
    const f = findings[0];
    expect(f?.ruleId).toBe('states/redundant-entry');
    expect(f?.tier).toBe('needs-review');
    expect(f?.wcag).toEqual(['3.3.7']);
    expect(f?.page.url).toMatch(/billing\.html$/);
    expect(f?.target.selector).toBe('#bill-line1');
    expect(f?.question).toMatch(/\?$/);
    expect(f?.message).toContain('"Address line 1", "Town or city" and "Postcode"');
    expect((f?.evidence.data?.['fields'] as unknown[]).length).toBe(3);
  });

  it('finds nothing with a "same as" choice, hidden fields, prefill or suggestions (the -ok set)', () => {
    const same: FormControl = {
      selector: '#same-address',
      kind: 'checkbox',
      name: 'Billing address is the same as the delivery address (12 Mill Lane, Ghent, 9000)',
    };
    const hidden = address('bill', 'billing').map((f) => ({ ...f, rendered: false }));
    expect(
      formJourneyFindings([shipping, billing({ controls: [same, submit('Pay now')] })]),
    ).toEqual([]);
    expect(formJourneyFindings([shipping, billing({ fields: hidden })])).toEqual([]);
    const filled = address('bill', 'billing').map((f) => ({ ...f, filled: true }));
    expect(formJourneyFindings([shipping, billing({ fields: filled })])).toEqual([]);
    const listed = address('bill', 'billing').map((f) => ({ ...f, list: true }));
    expect(formJourneyFindings([shipping, billing({ fields: listed })])).toEqual([]);
    const saved: FormControl = {
      selector: '#saved',
      kind: 'select',
      name: 'Address',
      options: ['Choose', 'Use a saved address'],
    };
    expect(formJourneyFindings([shipping, billing({ controls: [saved] })])).toEqual([]);
    const fill: FormControl = { selector: '#fill', kind: 'button', name: 'Use delivery address' };
    expect(formJourneyFindings([shipping, billing({}, { controls: [fill] })])).toEqual([]);
  });

  it('needs a form that leads to the later page', () => {
    const unlinked = { ...shipping, forms: [{ ...(shipping.forms[0] as PageForm), action: '' }] };
    expect(formJourneyFindings([unlinked, billing()])).toEqual([]);
    // The billing form doesn't lead back to the shipping page either.
    expect(formJourneyFindings([billing(), shipping]).map((f) => f.page.url)).toEqual([
      billing().url,
    ]);
  });

  it('leaves out search forms and a form repeated on both pages', () => {
    const search = (path: string) =>
      view(path, {
        forms: [
          form({
            selector: 'form[role="search"]',
            action: `${BASE}set/index.html`,
            search: true,
            fields: [field({ selector: '#q', name: 'q', type: 'search', label: 'Search' })],
          }),
        ],
      });
    expect(formJourneyFindings([search('set/offers.html'), search('set/index.html')])).toEqual([]);
    // A newsletter form in every footer, posting to the same place with the same fields.
    const news = (path: string) =>
      view(path, {
        forms: [
          form({
            selector: 'footer form',
            action: `${BASE}set/index.html`,
            fields: [
              field({ selector: '#email', name: 'email', autocomplete: 'email', label: 'Email' }),
            ],
          }),
        ],
      });
    expect(formJourneyFindings([news('set/about.html'), news('set/index.html')])).toEqual([]);
  });

  it('never repeats passwords or card details asked again for security', () => {
    const signIn = view('a/one.html', {
      forms: [
        form({
          action: `${BASE}a/two.html`,
          fields: [field({ type: 'password', label: 'Password', name: 'pw' })],
        }),
      ],
    });
    const again = view('a/two.html', {
      forms: [form({ fields: [field({ type: 'password', label: 'Password', name: 'pw2' })] })],
    });
    expect(formJourneyFindings([signIn, again])).toEqual([]);
  });

  it('follows a flow in its own order, with no form leading between steps', () => {
    const step1 = {
      ...shipping,
      state: 'checkout/delivery',
      forms: [{ ...(shipping.forms[0] as PageForm), action: '' }],
    };
    const step2 = { ...billing(), state: 'checkout/billing' };
    const findings = flowFormJourneyFindings([step1, step2]);
    expect(findings.map((f) => f.ruleId)).toEqual(['states/redundant-entry']);
    expect(findings[0]?.page.state).toBe('checkout/billing');
    expect(findings[0]?.question).toContain('checkout/delivery');
    // The other way round, the billing step comes first: nothing was asked before it.
    expect(flowFormJourneyFindings([step2, step1]).map((f) => f.page.state)).toEqual([
      'checkout/delivery',
    ]);
  });

  it('repeatedFields reports the earlier and later selectors', () => {
    const hit = repeatedFields(shipping, billing());
    expect(hit?.form.selector).toBe('#billing-form');
    expect(hit?.fields[0]).toMatchObject({ earlier: '#ship-line1', later: '#bill-line1' });
  });

  it('reuseOptionOf ignores links', () => {
    expect(
      reuseOptionOf({
        forms: [],
        controls: [{ selector: 'a', kind: 'link', name: 'Same as last time' }],
      }),
    ).toBeUndefined();
  });
});

describe('3.3.4 error prevention', () => {
  it('reads amounts by hand', () => {
    expect(hasMoneyAmount('Pay £184.00 now')).toBe(true);
    expect(hasMoneyAmount('Pay 20 €')).toBe(true);
    expect(hasMoneyAmount('Pay $ 5')).toBe(true);
    expect(hasMoneyAmount('Pay 184.00 EUR')).toBe(true);
    expect(hasMoneyAmount('USD 20 due')).toBe(true);
    expect(hasMoneyAmount('Pay now')).toBe(false);
    expect(hasMoneyAmount('£ sign')).toBe(false);
    expect(hasMoneyAmount('Euros are accepted')).toBe(false);
  });

  it('stays linear on long adversarial text', () => {
    const long = `${'£ '.repeat(50_000)}${'eur '.repeat(50_000)}`;
    expect(hasMoneyAmount(long)).toBe(false);
    expect(nameAttrWords('aB'.repeat(50_000)).length).toBeGreaterThan(0);
    expect(autocompleteField(`${'section- '.repeat(50_000)}email`)).toBe('');
    expect(hasPhrase(new Array(10_000).fill('same'), ['same as'])).toBe(false);
  });

  it('finds the commit-like submit with a financial or legal signal', () => {
    expect(commitOf(checkout().forms[0] as PageForm)?.submit.selector).toBe('#pay-now');
    // "Pay now" alone, with no amount, payment field or agreement: not judged.
    expect(commitOf(form({ controls: [submit('Pay now')] }))).toBeUndefined();
    expect(
      commitOf(form({ controls: [submit('Pay now')], text: 'Total £20.00 Pay now' }))?.signal,
    ).toContain('amount in the form');
    expect(
      commitOf(
        form({
          fields: [field({ name: 'cardNumber', label: 'Card number' })],
          controls: [submit('Submit')],
        }),
      )?.signal,
    ).toContain('payment field');
    expect(
      commitOf(
        form({
          controls: [
            { selector: '#terms', kind: 'checkbox', name: 'I agree to the terms and conditions' },
            submit('Submit'),
          ],
        }),
      )?.signal,
    ).toContain('agreement field');
    // Not commit-like, a search, or loose fields.
    expect(commitOf(form({ controls: [submit('Continue to payment £4')] }))).toBeUndefined();
    expect(commitOf(form({ search: true, controls: [submit('Pay £4')] }))).toBeUndefined();
    expect(commitOf(form({ selector: 'body', controls: [submit('Pay £4')] }))).toBeUndefined();
  });

  it('asks about one press that pays with no review and no undo (the seeded set)', () => {
    const findings = formJourneyFindings([checkout(), placed()]);
    expect(findings).toHaveLength(1);
    const f = findings[0];
    expect(f?.ruleId).toBe('states/error-prevention-missing');
    expect(f?.tier).toBe('needs-review');
    expect(f?.wcag).toEqual(['3.3.4']);
    expect(f?.target.selector).toBe('#pay-now');
    expect(f?.page.url).toMatch(/checkout\.html$/);
    expect(f?.question).toMatch(/\?$/);
    expect(f?.evidence.data?.['nextPage']).toMatch(/placed\.html$/);
  });

  it('finds nothing with a review step, a confirmation checkbox or a cancel control (the -ok set)', () => {
    const review = view('3-3-4-error-prevention-ok/review.html', {
      title: 'Review your order',
      heading: 'Review your order',
      controls: [
        {
          selector: 'a',
          kind: 'link',
          name: 'Change delivery or payment details',
          href: `${BASE}x`,
        },
      ],
      forms: [
        form({
          selector: '#confirm',
          action: `${BASE}3-3-4-error-prevention-ok/placed.html`,
          controls: [submit('Place order and pay £184.00')],
        }),
      ],
    });
    const okPlaced = view('3-3-4-error-prevention-ok/placed.html', {
      heading: 'Thank you, your order is placed',
      controls: [{ selector: 'a[href="#cancel"]', kind: 'link', name: 'Cancel this order' }],
    });
    expect(formJourneyFindings([review, okPlaced])).toEqual([]);
    // A cancel control on the result page is enough on its own.
    expect(formJourneyFindings([checkout(), placed({ controls: okPlaced.controls })])).toEqual([]);
    // A confirmation checkbox beside the submit control (G155).
    const box: FormControl = {
      selector: '#ok',
      kind: 'checkbox',
      name: 'I have checked these details',
    };
    expect(confirmBoxOf(form({ controls: [box] }))).toBe(box);
    expect(
      formJourneyFindings([
        checkout({ controls: [box, submit('Pay £184.00 now', '#pay-now')] }),
        placed(),
      ]),
    ).toEqual([]);
    // The next page is the review step.
    expect(formJourneyFindings([checkout(), placed({ heading: 'Confirm your order' })])).toEqual(
      [],
    );
  });

  it('needs the next page in the scan', () => {
    expect(formJourneyFindings([checkout()])).toEqual([]);
    expect(formJourneyFindings([checkout({ action: '' }), placed()])).toEqual([]);
  });

  it('reviewOf and reversalOf read headings, titles and control names', () => {
    expect(
      reviewOf({ title: 'Check your answers', heading: '', controls: [], forms: [] }),
    ).toContain('title');
    expect(
      reviewOf({
        title: '',
        heading: 'Pay',
        controls: [{ selector: 'a', kind: 'link', name: 'Edit address' }],
        forms: [],
      }),
    ).toContain('Edit address');
    expect(
      reviewOf({ title: 'Checkout', heading: 'Checkout', controls: [], forms: [] }),
    ).toBeUndefined();
    expect(
      reversalOf({ controls: [{ selector: 'b', kind: 'button', name: 'Undo' }], forms: [] })?.name,
    ).toBe('Undo');
    expect(
      reversalOf({
        controls: [{ selector: 'b', kind: 'button', name: 'Continue shopping' }],
        forms: [],
      }),
    ).toBeUndefined();
  });

  it('takes the next flow step as the page after the commitment', () => {
    const pay = { ...checkout({ action: '' }), state: 'shop/pay' };
    const done = { ...placed(), state: 'shop/done' };
    expect(flowFormJourneyFindings([pay, done]).map((f) => f.ruleId)).toEqual([
      'states/error-prevention-missing',
    ]);
    expect(flowFormJourneyFindings([pay])).toEqual([]);
    expect(errorPreventionFinding(pay, done)?.evidence.data?.['nextState']).toBe('shop/done');
  });
});

/** The seeded 3.3.4 data set: one press deletes the account, and the next page can't undo it. */
const account = (over: Partial<PageForm> = {}, page: Partial<PageFormView> = {}) =>
  view('3-3-4-data-deletion/account.html', {
    title: 'Account settings',
    heading: 'Account settings',
    forms: [
      form({
        selector: '#delete-account',
        action: `${BASE}3-3-4-data-deletion/deleted.html`,
        controls: [submit('Delete my account', '#delete-now')],
        text: 'Deleting your account removes your profile, your messages and your saved addresses. Delete my account',
        ...over,
      }),
    ],
    ...page,
  });

const deleted = (page: Partial<PageFormView> = {}) =>
  view('3-3-4-data-deletion/deleted.html', {
    title: 'Account deleted',
    heading: 'Your account has been deleted',
    text: "Your account has been deleted Your profile, messages and saved addresses are gone. This can't be undone.",
    ...page,
  });

describe('3.3.4 error prevention: deleting data', () => {
  it('reads deleting names that target stored data, as whole words', () => {
    for (const name of [
      'Delete my account',
      'Delete all messages',
      'Remove saved card',
      'Erase my data',
      'Wipe all my data',
      'Clear history',
      'Close my account',
      'Close account',
      'Deactivate account',
      'Cancel subscription',
      'DELETE PROFILE',
    ]) {
      expect(deletionOf(form({ controls: [submit(name)] }))?.submit.name, name).toBe(name);
    }
    // A bare verb counts when the form says what it deletes.
    expect(
      deletionOf(form({ controls: [submit('Delete')], text: 'Delete your account and all data' }))
        ?.signal,
    ).toContain('account');
  });

  it('leaves out basket lines, filters, searches, bare "clear" and script buttons', () => {
    for (const name of [
      'Remove item',
      'Remove from basket',
      'Remove tent from cart',
      'Clear all filters',
      'Clear all',
      'Clear',
      'Clear search',
      'Removed',
      'Deleted messages',
      'Cancel',
      'Cancel order',
      'Close',
      'Save address',
    ]) {
      expect(deletionOf(form({ controls: [submit(name)] })), name).toBeUndefined();
    }
    // "Remove" beside one basket line: low stakes, easily added again.
    expect(
      deletionOf(
        form({ controls: [submit('Remove')], text: 'Tent £180 Quantity 1 Remove saved address' }),
      ),
    ).toBeUndefined();
    // "Clear" needs the data in its own name, not just in the form.
    expect(
      deletionOf(form({ controls: [submit('Clear all')], text: 'Your browsing history' })),
    ).toBeUndefined();
    expect(
      deletionOf(form({ search: true, controls: [submit('Delete account')] })),
    ).toBeUndefined();
    expect(
      deletionOf(form({ selector: 'body', controls: [submit('Delete account')] })),
    ).toBeUndefined();
    // A script button (type="button") doesn't submit the form to a next page.
    expect(
      deletionOf(
        form({ controls: [{ selector: '#d', kind: 'button', name: 'Delete my account' }] }),
      ),
    ).toBeUndefined();
  });

  it('never presses a deleting control on a flow page: every phrase is commit-like', () => {
    for (const phrase of DELETE_PHRASES) expect(isCommitLikeName(phrase), phrase).toBe(true);
    expect(isCommitLikeName('Clear history')).toBe(true);
  });

  it('asks about one press that deletes the account with no confirmation or undo (the seeded set)', () => {
    const findings = formJourneyFindings([account(), deleted()]);
    expect(findings).toHaveLength(1);
    const f = findings[0];
    expect(f?.ruleId).toBe('states/error-prevention-missing');
    expect(f?.tier).toBe('needs-review');
    expect(f?.wcag).toEqual(['3.3.4']);
    expect(f?.engine).toBe('runner');
    expect(f?.target.selector).toBe('#delete-now');
    expect(f?.page.url).toMatch(/data-deletion\/account\.html$/);
    expect(f?.question).toMatch(/\?$/);
    expect(f?.question).toContain('"Delete my account"');
    expect(f?.evidence.data?.['kind']).toBe('deletion');
    expect(f?.evidence.data?.['submit']).toBe('Delete my account');
    expect(f?.evidence.data?.['nextPage']).toMatch(/data-deletion\/deleted\.html$/);
    // The page text is only compared: it is never put in the finding.
    expect(JSON.stringify(f)).not.toContain('gone');
  });

  it('finds nothing when the next page is a confirmation step (the -ok set)', () => {
    const confirm = view('3-3-4-data-deletion-ok/confirm.html', {
      title: 'Are you sure you want to delete your account?',
      heading: 'Are you sure you want to delete your account?',
      forms: [
        form({
          selector: '#confirm-delete',
          action: `${BASE}3-3-4-data-deletion-ok/deleted.html`,
          fields: [field({ selector: '#confirm-word', label: 'Type DELETE to confirm' })],
          controls: [submit('Yes, delete my account')],
        }),
      ],
      controls: [{ selector: 'a', kind: 'link', name: 'No, keep my account', href: `${BASE}x` }],
    });
    const okAccount = account({ action: `${BASE}3-3-4-data-deletion-ok/confirm.html` });
    const okDeleted = view('3-3-4-data-deletion-ok/deleted.html', {
      heading: 'Your account has been deleted',
      text: 'Your profile, messages and saved addresses are gone.',
    });
    // Renamed so the -ok pages have their own addresses.
    const accountOk = { ...okAccount, url: `${BASE}3-3-4-data-deletion-ok/account.html` };
    expect(formJourneyFindings([accountOk, confirm, okDeleted])).toEqual([]);
    // "Are you sure" in the text of the next page, with no heading.
    expect(
      formJourneyFindings([account(), deleted({ heading: '', title: '', text: 'Are you sure?' })]),
    ).toEqual([]);
  });

  it('finds nothing with an undo, restore or cancel control, or a grace period in the text', () => {
    expect(
      formJourneyFindings([
        account(),
        deleted({ controls: [{ selector: '#u', kind: 'submit', name: 'Undo' }] }),
      ]),
    ).toEqual([]);
    expect(
      formJourneyFindings([
        account(),
        deleted({ controls: [{ selector: 'a', kind: 'link', name: 'Restore my account' }] }),
      ]),
    ).toEqual([]);
    for (const text of [
      'You can restore your account within 30 days.',
      'Changed your mind? Sign back in within 14 days to keep your account.',
      'Your messages were moved to the trash.',
    ]) {
      expect(formJourneyFindings([account(), deleted({ text })]), text).toEqual([]);
    }
  });

  it('still asks when the text says the data cannot be restored', () => {
    for (const text of [
      "You can't restore your account.",
      'There is no way to recover your data.',
      'Deleted accounts cannot be restored or reactivated.',
      'This cannot undo itself.',
    ]) {
      expect(formJourneyFindings([account(), deleted({ text })]), text).toHaveLength(1);
    }
  });

  it('finds nothing when the page itself asks to confirm', () => {
    const box: FormControl = {
      selector: '#understand',
      kind: 'checkbox',
      name: 'I understand this deletes everything',
    };
    const typed = field({ selector: '#word', label: 'Type DELETE to confirm' });
    const password = field({ selector: '#pw', type: 'password', label: 'Your password' });
    for (const over of [
      { controls: [box, submit('Delete my account', '#delete-now')] },
      { fields: [typed] },
      { fields: [password] },
      { confirms: true },
      {
        controls: [{ ...submit('Delete my account', '#delete-now'), confirms: true }],
      },
    ] satisfies Partial<PageForm>[]) {
      expect(formJourneyFindings([account(over), deleted()]), JSON.stringify(over)).toEqual([]);
    }
    expect(
      formJourneyFindings([account({}, { heading: 'Confirm account deletion' }), deleted()]),
    ).toEqual([]);
    // A hidden password field or an "Edit profile" link elsewhere on the page doesn't confirm.
    const hiddenPw = field({ type: 'password', rendered: false });
    expect(
      deletionConfirmOf(account(), form({ fields: [hiddenPw] }), submit('Delete')),
    ).toBeUndefined();
    expect(
      formJourneyFindings([
        account({}, { controls: [{ selector: 'a', kind: 'link', name: 'Edit profile' }] }),
        deleted(),
      ]),
    ).toHaveLength(1);
  });

  it('is no confirmation step when the next page only lists more delete buttons', () => {
    const list = view('3-3-4-data-deletion/cards.html', {
      heading: 'Saved cards',
      forms: [form({ selector: '#c2', controls: [submit('Remove saved card')] })],
    });
    expect(deletionSafeguardAfter(list)).toBeUndefined();
  });

  it('needs the next page in the scan', () => {
    expect(formJourneyFindings([account()])).toEqual([]);
    expect(formJourneyFindings([account({ action: '' }), deleted()])).toEqual([]);
  });

  it('keeps the payment case as it was, with its kind in the evidence', () => {
    const f = formJourneyFindings([checkout(), placed()])[0];
    expect(f?.evidence.data?.['kind']).toBe('commitment');
    // An "Edit" control on the page still settles a payment.
    expect(
      formJourneyFindings([
        checkout({}, { controls: [{ selector: 'a', kind: 'link', name: 'Edit address' }] }),
        placed(),
      ]),
    ).toEqual([]);
  });

  it('reads negations and long text linearly', () => {
    expect(hasPlainPhrase(['you', 'can', 'restore', 'it'], ['restore'])).toBe(true);
    expect(hasPlainPhrase(['you', 'can', 't', 'restore', 'it'], ['restore'])).toBe(false);
    expect(hasPlainPhrase(['no', 'a', 'b', 'c', 'restore'], ['restore'])).toBe(true);
    expect(hasPlainPhrase(new Array(10_000).fill('not'), ['restore'])).toBe(false);
    expect(
      deletionSafeguardAfter({
        title: '',
        heading: '',
        controls: [],
        forms: [],
        text: `${'not '.repeat(50_000)}restore`,
      }),
    ).toBeUndefined();
    expect(
      deletionOf(
        form({ controls: [submit(`Delete${' x'.repeat(50_000)}`)], text: 'z '.repeat(50_000) }),
      ),
    ).toBeUndefined();
  });
});

describe('3.3.4 deleting data in recorded flows and list rows', () => {
  const step = { ...account({ action: '' }), state: 'settings/delete' };
  const done = { ...deleted(), state: 'settings/deleted' };
  const flowSteps: FlowStep[] = [
    { do: 'scan', state: 'delete' },
    { do: 'click', target: { role: 'button', name: 'Delete my account' } },
    { do: 'waitFor', url: 'deleted' },
    { do: 'scan', state: 'deleted' },
  ];

  it('never counts a control nested in a pressed card as pressed itself (nestedNames stay apart)', () => {
    const card: FlowStep[] = [
      { do: 'scan', state: 'delete' },
      { do: 'click', target: { css: '.card' } },
      { do: 'scan', state: 'deleted' },
    ];
    const pressed = flowPressesBetween(
      card,
      0,
      2,
      new Map([[1, { name: 'Shipment 123', field: false, nestedNames: ['Delete my account'] }]]),
    );
    expect(pressed).toEqual([{ names: ['Shipment 123'], selector: '.card' }]);
    expect(
      flowFormJourneyFindings([step, done], [pressed]).filter((f) => f.wcag.includes('3.3.4')),
    ).toHaveLength(0);
  });

  it('asks when the recording pressed "Delete my account" and the result page has no undo', () => {
    const pressed = [flowPressesBetween(flowSteps, 0, 3)];
    expect(pressed[0]).toEqual([{ names: ['Delete my account'] }]);
    const findings = flowFormJourneyFindings([step, done], pressed);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.target.selector).toBe('#delete-now');
    expect(findings[0]?.evidence.data?.['nextState']).toBe('settings/deleted');
    expect(findings[0]?.question).toMatch(/\?$/);
    // The name the live run read, or the CSS selector, count too.
    expect(
      flowFormJourneyFindings(
        [step, done],
        [
          flowPressesBetween(
            [
              { do: 'scan', state: 'delete' },
              { do: 'click', target: { css: '#delete-now' } },
              { do: 'scan', state: 'deleted' },
            ],
            0,
            2,
          ),
        ],
      ),
    ).toHaveLength(1);
    expect(
      flowFormJourneyFindings(
        [step, done],
        [
          flowPressesBetween(
            [
              { do: 'scan', state: 'delete' },
              { do: 'press', key: 'Enter', target: { css: '.danger' } },
              { do: 'scan', state: 'deleted' },
            ],
            0,
            2,
            new Map([[1, { name: 'Delete my account', field: false }]]),
          ),
        ],
      ),
    ).toHaveLength(1);
  });

  it('asks nothing when the next action pressed something else', () => {
    const elsewhere: FlowStep[] = [
      { do: 'scan', state: 'delete' },
      { do: 'click', target: { role: 'link', name: 'Notifications' } },
      { do: 'scan', state: 'notifications' },
    ];
    expect(flowFormJourneyFindings([step, done], [flowPressesBetween(elsewhere, 0, 2)])).toEqual(
      [],
    );
    // No recorded presses at all, or none given.
    expect(flowFormJourneyFindings([step, done])).toEqual([]);
    expect(errorPreventionFinding(step, done)).toBeUndefined();
    // A key that activates nothing.
    expect(
      flowPressesBetween(
        [
          { do: 'scan', state: 'a' },
          { do: 'press', key: 'Tab', target: { role: 'button', name: 'Delete my account' } },
          { do: 'scan', state: 'b' },
        ],
        0,
        2,
      ),
    ).toEqual([]);
  });

  const row = (n: number): PageForm =>
    form({
      selector: `#row-${n}`,
      action: `${BASE}messages/${n}/delete`,
      controls: [submit('Delete message', `#delete-${n}`)],
      text: `Message from sender ${n} Delete message`,
    });
  const inbox = view('messages/inbox.html', {
    title: 'Inbox',
    heading: 'Inbox',
    forms: [row(1), row(2), row(3)],
  });
  const settings = view('settings.html', { heading: 'Settings' });

  it('asks nothing about an inbox with a delete form on each row', () => {
    expect(repeatedDeletion(inbox, row(1))).toBe(true);
    expect(repeatedDeletion(account(), account().forms[0] as PageForm)).toBe(false);
    // In a flow whose next step is unrelated.
    const steps = [
      { ...inbox, state: 'mail/inbox' },
      { ...settings, state: 'mail/settings' },
    ];
    expect(flowFormJourneyFindings(steps, [[{ names: ['Settings'] }]])).toEqual([]);
    // In a scan, even when a row's form leads to a scanned page.
    const gone = view('messages/1/delete', { heading: 'Message deleted' });
    expect(formJourneyFindings([inbox, gone])).toEqual([]);
    // Rows told apart only by their address (the names differ).
    const named = (n: number, who: string): PageForm =>
      form({
        selector: `#r${n}`,
        action: `${BASE}messages/${n}/delete`,
        controls: [submit(`Delete message from ${who}`)],
      });
    expect(repeatedDeletion({ forms: [named(1, 'Ana'), named(2, 'Ben')] }, named(1, 'Ana'))).toBe(
      true,
    );
  });

  it('asks about a list row when the recording pressed it', () => {
    const steps = [
      { ...inbox, state: 'mail/inbox' },
      { ...view('messages/deleted.html', { heading: 'Message deleted' }), state: 'mail/deleted' },
    ];
    const findings = flowFormJourneyFindings(steps, [[{ names: ['Delete message'] }]]);
    expect(findings.map((f) => f.target.selector)).toEqual(['#delete-1']);
    // With an undo on the result page, nothing.
    expect(
      flowFormJourneyFindings(
        [steps[0] as PageFormView, { ...(steps[1] as PageFormView), text: 'Moved to the trash.' }],
        [[{ names: ['Delete message'] }]],
      ),
    ).toEqual([]);
  });

  it('matches a pressed control by selector, equal words or a shorter name', () => {
    const del = submit('Delete my account', '#delete-now');
    expect(pressedControl([{ names: [], selector: '#delete-now' }], del)).toBe(true);
    expect(pressedControl([{ names: ['DELETE MY ACCOUNT'] }], del)).toBe(true);
    expect(pressedControl([{ names: ['Delete'] }], del)).toBe(true);
    expect(pressedControl([{ names: ['Yes, delete my account now'] }], del)).toBe(true);
    expect(pressedControl([{ names: ['Delete photos'] }], del)).toBe(false);
    expect(pressedControl([{ names: ['   '] }], del)).toBe(false);
    expect(pressedControl([], del)).toBe(false);
  });
});

describe('formJourneyPass', () => {
  it('keeps the findings it is given and adds the journey findings', () => {
    const out = formJourneyPass([], [shipping, billing(), checkout(), placed()]);
    expect(out.map((f) => f.ruleId).sort()).toEqual([
      'states/error-prevention-missing',
      'states/redundant-entry',
    ]);
  });

  it('adds nothing for a single page or unrelated pages', () => {
    expect(formJourneyPass([], [billing()])).toEqual([]);
    expect(formJourneyPass([], [view('a.html'), view('b.html')])).toEqual([]);
  });
});
