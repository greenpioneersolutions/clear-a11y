import { fixtureHarness } from '@clear-a11y/test-utils';
import { discoverHoverMenus, hasHoverMenuTriggers } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

describe('hover menus (integration, #131)', () => {
  it('the pre-check finds a hover fly-out without moving the pointer', async () => {
    const fx = await harness.open('keyboard/hover-link-unreachable.html');
    expect(await hasHoverMenuTriggers(fx.ctx)).toBe(true);
    // Read-only: nothing was hovered, so the submenu is still hidden.
    expect(await fx.page.locator('#sub-web').isVisible()).toBe(false);
  });

  it('the pre-check finds nothing to hover on a page without hover triggers', async () => {
    const fx = await harness.open('static/img-missing-alt.html');
    expect(await hasHoverMenuTriggers(fx.ctx)).toBe(false);
  });

  it('discovery hovers the trigger and records the links it shows', async () => {
    const fx = await harness.open('keyboard/hover-link-unreachable.html');
    const { menus, cut } = await discoverHoverMenus(fx.ctx);
    expect(cut).toBe(false);
    expect(menus.flatMap((m) => m.links.map((l) => l.selector))).toEqual(
      expect.arrayContaining(['#sub-web', '#sub-hosting', '#sub-support']),
    );
  });
});
