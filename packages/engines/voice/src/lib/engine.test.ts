import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { collectVoiceView } from './collect.js';
import { CONTROL_RULE_IDS, createVoiceEngine, ENGINE_NAME } from './engine.js';

vi.mock('./collect.js', () => ({ collectVoiceView: vi.fn() }));
const collect = vi.mocked(collectVoiceView);

function setup() {
  const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
  // Only the fields the engine reads; a full PageContext needs a browser.
  const ctx = {
    url: 'http://x/',
    state: 'default',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    page: {},
    config: {},
    reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
      reports.push({ reason, ...options }),
  } as unknown as PageContext;
  return { ctx, reports };
}

describe('createVoiceEngine', () => {
  it('exposes the engine name', () => {
    expect(createVoiceEngine().name).toBe(ENGINE_NAME);
  });

  it('reports cap for each control rule when maxControls stopped the collection', async () => {
    collect.mockResolvedValueOnce({ controls: [], clickables: [], truncated: true });
    const { ctx, reports } = setup();
    await createVoiceEngine().run(ctx);
    expect(CONTROL_RULE_IDS).toEqual([
      'voice/no-match',
      'voice/ambiguous-name',
      'voice/no-visible-label',
    ]);
    expect(reports).toEqual(CONTROL_RULE_IDS.map((ruleId) => ({ reason: 'cap', ruleId })));
  });

  it('reports nothing when the collection was complete', async () => {
    collect.mockResolvedValueOnce({ controls: [], clickables: [], truncated: false });
    const { ctx, reports } = setup();
    await createVoiceEngine().run(ctx);
    expect(reports).toEqual([]);
  });

  it('suggests a name that starts with the visible label, and gives the command it tested', async () => {
    const search = {
      selector: '#search',
      role: 'button',
      name: 'Find products',
      visibleLabel: 'Search',
      labelSource: 'content' as const,
      tag: 'button',
    };
    collect.mockResolvedValueOnce({ controls: [search], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.ruleId).toBe('voice/no-match');
    expect(f?.fix).toContain('Suggested name: "Search products"');
    expect(f?.evidence.announcement).toBe('click Search');
    expect(f?.evidence.data).toMatchObject({ suggestedName: 'Search products' });
  });

  it('gives the role and name of each control the command reaches instead, beside the selectors', async () => {
    const offers = {
      selector: '#offers',
      role: 'checkbox',
      name: 'Marketing consent',
      visibleLabel: 'Email me offers',
      labelSource: 'label' as const,
      tag: 'input',
    };
    const news = {
      selector: '#news',
      role: 'link',
      name: 'Email me offers and news',
      visibleLabel: 'Email me offers and news',
      labelSource: 'content' as const,
      tag: 'a',
    };
    collect.mockResolvedValueOnce({ controls: [offers, news], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.ruleId).toBe('voice/no-match');
    expect(f?.target.selector).toBe('#offers');
    expect(f?.evidence.data).toMatchObject({
      reaches: ['#news'],
      reachedControls: [{ selector: '#news', role: 'link', name: 'Email me offers and news' }],
    });
  });

  it('gives empty reached lists when nothing answers to the command', async () => {
    const offers = {
      selector: '#offers',
      role: 'checkbox',
      name: 'Marketing consent',
      visibleLabel: 'Email me offers',
      labelSource: 'label' as const,
      tag: 'input',
    };
    collect.mockResolvedValueOnce({ controls: [offers], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.evidence.data).toMatchObject({ reaches: [], reachedControls: [] });
  });

  it('tags icon-only controls with 2.4.6, not 2.5.3', async () => {
    const ruler = {
      selector: '#size-guide',
      role: 'button',
      name: 'Size guide',
      visibleLabel: '',
      labelSource: 'none' as const,
      tag: 'button',
    };
    collect.mockResolvedValueOnce({ controls: [ruler], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.ruleId).toBe('voice/no-visible-label');
    expect(f?.wcag).toEqual(['2.4.6']);
  });

  it('does not ask about each dot of a carousel whose dot names differ only by a number', async () => {
    const dots = [1, 2, 3, 4].map((n) => ({
      selector: `#dot-${n}`,
      role: 'button',
      name: `Show trip ${n}`,
      visibleLabel: '',
      labelSource: 'none' as const,
      set: '.dots',
      tag: 'button',
    }));
    const ruler = {
      selector: '#size-guide',
      role: 'button',
      name: 'Size guide',
      visibleLabel: '',
      labelSource: 'none' as const,
      set: '.dots',
      tag: 'button',
    };
    collect.mockResolvedValueOnce({
      controls: [...dots, ruler],
      clickables: [],
      truncated: false,
    });
    const { ctx } = setup();
    const findings = await createVoiceEngine().run(ctx);
    expect(findings.map((f) => `${f.ruleId} ${f.target.selector}`)).toEqual([
      'voice/no-visible-label #size-guide',
    ]);
  });

  it('says when the label is text nothing connects to the field, and how sure it is (#205)', async () => {
    const gift = {
      selector: '#gift',
      role: 'textbox',
      name: 'Message',
      visibleLabel: 'Gift message',
      labelSource: 'nearby' as const,
      labelAmbiguous: false,
      tag: 'textarea',
    };
    collect.mockResolvedValueOnce({ controls: [gift], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.tier).toBe('likely');
    expect(f?.message).toContain('nothing connects it');
    expect(f?.fix).toContain('<label for=');
    expect(f?.question).toBeUndefined();
    expect(f?.evidence.data).toMatchObject({ labelSource: 'nearby', labelAmbiguous: false });
  });

  it('asks a person when the label may not be the label: ambiguous nearby text or a placeholder', async () => {
    const near = {
      selector: '#gift',
      role: 'textbox',
      name: 'Message',
      visibleLabel: 'Gift message',
      labelSource: 'nearby' as const,
      labelAmbiguous: true,
      tag: 'textarea',
    };
    const placeholder = {
      selector: '#q',
      role: 'searchbox',
      name: 'Query',
      visibleLabel: 'Search recipes',
      labelSource: 'placeholder' as const,
      tag: 'input',
    };
    collect.mockResolvedValueOnce({
      controls: [near, placeholder],
      clickables: [],
      truncated: false,
    });
    const { ctx } = setup();
    const found = await createVoiceEngine().run(ctx);
    expect(found.map((f) => [f.target.selector, f.tier])).toEqual([
      ['#gift', 'needs-review'],
      ['#q', 'needs-review'],
    ]);
    for (const f of found) expect(f.question).toMatch(/\?$/);
    expect(found[1]?.message).toContain('placeholder');
  });

  describe('voice/ambiguous-name', () => {
    const control = (selector: string, name: string, role: string) => ({
      selector,
      role,
      name,
      visibleLabel: name,
      labelSource: 'content' as const,
      tag: role === 'link' ? 'a' : 'button',
    });

    it('gives the role and name of every control that shares the name, beside the selectors', async () => {
      collect.mockResolvedValueOnce({
        controls: [
          control('#edit-1', 'Edit', 'button'),
          control('#edit-2', 'Edit', 'button'),
          control('#edit-3', 'Edit', 'ToggleButton'),
        ],
        clickables: [],
        truncated: false,
      });
      const { ctx } = setup();
      const [f, ...rest] = await createVoiceEngine().run(ctx);
      expect(rest).toEqual([]);
      expect(f?.ruleId).toBe('voice/ambiguous-name');
      expect(f?.tier).toBe('needs-review');
      expect(f?.confidence).toBe(0.5);
      expect(f?.target.selector).toBe('#edit-1');
      expect(f?.message).toContain('3 buttons are all named "Edit"');
      expect(f?.question).toBe(
        'Can a voice control user tell these 3 "Edit" buttons apart without falling back to numbers?',
      );
      expect(f?.evidence.data).toEqual({
        command: 'click Edit',
        count: 3,
        controls: ['#edit-1', '#edit-2', '#edit-3'],
        matchedControls: [
          { selector: '#edit-1', role: 'button', name: 'Edit' },
          { selector: '#edit-2', role: 'button', name: 'Edit' },
          { selector: '#edit-3', role: 'ToggleButton', name: 'Edit' },
        ],
        roleCounts: { button: 3, link: 0 },
        sameRoleRepeats: true,
      });
    });

    it('asks with lower confidence when one button shares its name only with a link', async () => {
      collect.mockResolvedValueOnce({
        controls: [
          control('#checkout-link', 'Checkout', 'link'),
          control('#checkout', 'Checkout', 'button'),
        ],
        clickables: [],
        truncated: false,
      });
      const { ctx } = setup();
      const [f, ...rest] = await createVoiceEngine().run(ctx);
      expect(rest).toEqual([]);
      expect(f?.ruleId).toBe('voice/ambiguous-name');
      expect(f?.tier).toBe('needs-review');
      expect(f?.confidence).toBe(0.3);
      // The finding sits on the button: the link alone is at/link-text-generic's to judge.
      expect(f?.target).toMatchObject({ selector: '#checkout', role: 'button' });
      expect(f?.message).toContain('A button and a link are all named "Checkout"');
      expect(f?.message).toContain('"click Checkout button"');
      expect(f?.question).toMatch(
        /the button and the link apart without falling back to numbers\?$/,
      );
      expect(f?.evidence.data).toMatchObject({
        count: 2,
        controls: ['#checkout-link', '#checkout'],
        matchedControls: [
          { selector: '#checkout-link', role: 'link', name: 'Checkout' },
          { selector: '#checkout', role: 'button', name: 'Checkout' },
        ],
        roleCounts: { button: 1, link: 1 },
        sameRoleRepeats: false,
      });
    });

    it('keeps the confidence when two buttons repeat beside a link, and says the type does not help', async () => {
      collect.mockResolvedValueOnce({
        controls: [
          control('#l', 'Delete', 'link'),
          control('#b1', 'Delete', 'button'),
          control('#b2', 'Delete', 'button'),
        ],
        clickables: [],
        truncated: false,
      });
      const { ctx } = setup();
      const [f] = await createVoiceEngine().run(ctx);
      expect(f?.confidence).toBe(0.5);
      expect(f?.target.selector).toBe('#b1');
      expect(f?.message).toContain('2 buttons and a link are all named "Delete"');
      expect(f?.message).toContain('("click Delete button") still leaves 2');
    });

    it('reports nothing for links alone that share a name', async () => {
      collect.mockResolvedValueOnce({
        controls: [control('#a', 'Read more', 'link'), control('#b', 'Read more', 'link')],
        clickables: [],
        truncated: false,
      });
      const { ctx } = setup();
      expect(await createVoiceEngine().run(ctx)).toEqual([]);
    });

    it('caps the listed names at 200 characters', async () => {
      const long = `Edit ${'x'.repeat(400)}`;
      collect.mockResolvedValueOnce({
        controls: [control('#1', long, 'button'), control('#2', long, 'button')],
        clickables: [],
        truncated: false,
      });
      const { ctx } = setup();
      const [f] = await createVoiceEngine().run(ctx);
      const listed = f?.evidence.data?.['matchedControls'] as { name: string }[];
      expect(listed.map((c) => c.name.length)).toEqual([200, 200]);
    });
  });
});
