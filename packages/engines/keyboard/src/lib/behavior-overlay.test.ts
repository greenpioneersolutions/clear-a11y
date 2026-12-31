import { NEVER_PRESS_PHRASES } from '@clear-a11y/core';
import {
  MIN_ABSOLUTE_COVERAGE,
  MIN_FIXED_COVERAGE,
  isBehaviorOverlay,
  isProbeTrigger,
  orderTriggers,
  unsafeToPress,
  viewportCoverage,
  type RevealedFacts,
  type TriggerFacts,
} from './behavior-overlay.js';

const viewport = { width: 1280, height: 800 };

/** A small centred lightbox: 426 x 112 px, 4.7% of a 1280 x 800 viewport. */
const lightbox: RevealedFacts = {
  position: 'fixed',
  rect: { x: 427, y: 160, width: 426, height: 112 },
  viewport,
  onTop: true,
  hasContent: true,
  declared: false,
  liveRegion: false,
  containsTrigger: false,
};

describe('viewportCoverage', () => {
  it('is the share of the viewport the box covers', () => {
    expect(viewportCoverage({ x: 0, y: 0, width: 640, height: 400 }, viewport)).toBeCloseTo(0.25);
    expect(viewportCoverage(lightbox.rect, viewport)).toBeCloseTo(0.0466, 3);
  });

  it('counts only the part on screen', () => {
    expect(viewportCoverage({ x: -640, y: 0, width: 1280, height: 800 }, viewport)).toBeCloseTo(
      0.5,
    );
    expect(viewportCoverage({ x: 0, y: 900, width: 500, height: 500 }, viewport)).toBe(0);
  });

  it('is 0 for an empty viewport', () => {
    expect(viewportCoverage(lightbox.rect, { width: 0, height: 0 })).toBe(0);
  });
});

describe('isBehaviorOverlay', () => {
  it('recognizes a small fixed lightbox with no backdrop', () => {
    expect(isBehaviorOverlay(lightbox)).toBe(true);
  });

  it('needs a fixed element to cover at least MIN_FIXED_COVERAGE of the viewport', () => {
    // A snackbar: 344 x 48 px is 1.6%.
    const snackbar = { ...lightbox, rect: { x: 900, y: 730, width: 344, height: 48 } };
    expect(isBehaviorOverlay(snackbar)).toBe(false);
    const side = Math.ceil(Math.sqrt(MIN_FIXED_COVERAGE * 1280 * 800));
    expect(
      isBehaviorOverlay({ ...lightbox, rect: { x: 0, y: 0, width: side, height: side } }),
    ).toBe(true);
  });

  it('needs an absolute element to cover most of the viewport (dropdowns are absolute too)', () => {
    const dropdown = {
      ...lightbox,
      position: 'absolute',
      rect: { x: 10, y: 40, width: 240, height: 300 },
    };
    expect(isBehaviorOverlay(dropdown)).toBe(false);
    const layer = {
      ...lightbox,
      position: 'absolute',
      rect: { x: 0, y: 0, width: 1280, height: Math.ceil(800 * MIN_ABSOLUTE_COVERAGE) },
    };
    expect(isBehaviorOverlay(layer)).toBe(true);
  });

  it('ignores elements in the flow of the page', () => {
    for (const position of ['static', 'relative', 'sticky']) {
      expect(
        isBehaviorOverlay({
          ...lightbox,
          position,
          rect: { x: 0, y: 0, width: 1280, height: 800 },
        }),
      ).toBe(false);
    }
  });

  it('leaves declared dialogs, menus and popovers to the state explorer', () => {
    expect(isBehaviorOverlay({ ...lightbox, declared: true })).toBe(false);
  });

  it('ignores live regions, empty boxes, content painted behind the page and panels around the trigger', () => {
    expect(isBehaviorOverlay({ ...lightbox, liveRegion: true })).toBe(false);
    expect(isBehaviorOverlay({ ...lightbox, hasContent: false })).toBe(false);
    expect(isBehaviorOverlay({ ...lightbox, onTop: false })).toBe(false);
    expect(isBehaviorOverlay({ ...lightbox, containsTrigger: true })).toBe(false);
  });
});

const link: TriggerFacts = {
  tag: 'a',
  role: '',
  type: '',
  href: '#',
  inForm: false,
  disabled: false,
  expanded: false,
  pressed: false,
  checked: false,
  popovertarget: false,
  haspopup: '',
  name: 'Open lightbox',
  targetsCandidate: false,
};

describe('isProbeTrigger', () => {
  it('accepts links that go nowhere: script-driven controls', () => {
    expect(isProbeTrigger(link)).toBe(true);
    expect(isProbeTrigger({ ...link, href: '' })).toBe(true);
    expect(isProbeTrigger({ ...link, href: 'javascript:void(0)' })).toBe(true);
    expect(isProbeTrigger({ ...link, href: '#!' })).toBe(true);
  });

  it('accepts a link to the hidden overlay itself, and no other in-page or outside link', () => {
    expect(isProbeTrigger({ ...link, href: '#gallery', targetsCandidate: true })).toBe(true);
    expect(isProbeTrigger({ ...link, href: '#main' })).toBe(false);
    expect(isProbeTrigger({ ...link, href: '/contact' })).toBe(false);
    expect(isProbeTrigger({ ...link, href: 'https://example.com/' })).toBe(false);
    expect(isProbeTrigger({ ...link, href: null })).toBe(false);
  });

  it('accepts buttons that cannot submit a form', () => {
    const button = { ...link, tag: 'button', href: null, type: 'button', name: 'View photo' };
    expect(isProbeTrigger(button)).toBe(true);
    expect(isProbeTrigger({ ...button, type: 'submit', inForm: false })).toBe(true);
    expect(isProbeTrigger({ ...button, type: 'submit', inForm: true })).toBe(false);
    expect(isProbeTrigger({ ...button, type: 'reset' })).toBe(false);
    expect(isProbeTrigger({ ...button, tag: 'input', type: 'button' })).toBe(true);
    expect(isProbeTrigger({ ...button, tag: 'input', type: 'submit' })).toBe(false);
    expect(isProbeTrigger({ ...button, tag: 'div', type: '', role: 'button' })).toBe(true);
    expect(isProbeTrigger({ ...button, tag: 'div', type: '', role: '' })).toBe(false);
  });

  it('skips disclosure, toggle and popover controls: focus correctly stays on them', () => {
    expect(isProbeTrigger({ ...link, expanded: true })).toBe(false);
    expect(isProbeTrigger({ ...link, pressed: true })).toBe(false);
    expect(isProbeTrigger({ ...link, checked: true })).toBe(false);
    expect(isProbeTrigger({ ...link, popovertarget: true })).toBe(false);
    expect(isProbeTrigger({ ...link, haspopup: 'menu' })).toBe(false);
    expect(isProbeTrigger({ ...link, haspopup: 'true' })).toBe(false);
    expect(isProbeTrigger({ ...link, haspopup: 'dialog' })).toBe(true);
    for (const role of ['switch', 'checkbox', 'tab', 'menuitem', 'option']) {
      expect(isProbeTrigger({ ...link, role })).toBe(false);
    }
  });

  it('skips disabled controls and destructive names', () => {
    expect(isProbeTrigger({ ...link, disabled: true })).toBe(false);
    for (const name of ['Delete account', 'Sign out', 'Pay now', 'Unsubscribe', 'Remove item']) {
      expect(isProbeTrigger({ ...link, name })).toBe(false);
    }
  });

  it('skips controls that record a setting the site keeps', () => {
    for (const name of [
      'Accept all cookies',
      'Reject',
      'I agree',
      'Dismiss',
      'Dark mode',
      'Change language',
      'Currency: EUR',
    ]) {
      expect(isProbeTrigger({ ...link, name })).toBe(false);
    }
  });
});

describe('orderTriggers', () => {
  it('puts links to a hidden overlay first and keeps Tab order otherwise', () => {
    const list = [
      { id: 'a', targetsCandidate: false },
      { id: 'b', targetsCandidate: true },
      { id: 'c', targetsCandidate: false },
    ];
    expect(orderTriggers(list).map((t) => t.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('unsafeToPress', () => {
  it('flags names that change data or a kept setting', () => {
    expect(unsafeToPress('Sign  out')).toBe(true);
    expect(unsafeToPress('Accept all cookies')).toBe(true);
  });

  it('accepts ordinary menu controls', () => {
    expect(unsafeToPress('Services')).toBe(false);
  });

  it('flags every phrase of the never-press list every engine shares (#119)', () => {
    for (const phrase of NEVER_PRESS_PHRASES) expect(unsafeToPress(phrase), phrase).toBe(true);
    // Words the shared list brought that this engine's own list lacked before.
    for (const name of ['Wipe my data', 'Close my account', 'Clear history', 'Discard changes'])
      expect(unsafeToPress(name), name).toBe(true);
    for (const name of ['Clear filters', 'Close', 'Open gallery'])
      expect(unsafeToPress(name), name).toBe(false);
  });
});
