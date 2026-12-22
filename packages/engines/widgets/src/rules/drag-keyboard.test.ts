import {
  dragKeyboardRule,
  evaluateDragKeyboard,
  groupDragCandidates,
  isMoveName,
  needsKeyTrial,
  type DragGroup,
  type KeyTrial,
  type RawDragCandidate,
} from './drag-keyboard.js';

const candidate = (over: Partial<RawDragCandidate> = {}): RawDragCandidate => ({
  selector: '#list > li:nth-child(1)',
  kind: 'sortable',
  signals: ['draggable="true"'],
  item: '#list > li:nth-child(1)',
  list: '#list',
  listParent: '#tasks',
  focus: null,
  focusName: '',
  declared: false,
  moveControl: null,
  otherControls: 0,
  ...over,
});

const group = (over: Partial<DragGroup> = {}): DragGroup => ({
  selector: '#list',
  kind: 'sortable',
  signals: ['draggable="true"'],
  count: 3,
  item: '#list > li:nth-child(1)',
  handle: '#list > li:nth-child(1)',
  focus: null,
  focusName: '',
  declared: false,
  moveControl: null,
  otherControls: 0,
  ...over,
});

const trial = (over: Partial<KeyTrial> = {}): KeyTrial => ({
  keys: ['Space', 'ArrowDown', 'Space'],
  moved: false,
  reacted: false,
  ...over,
});

describe('widgets/drag-keyboard', () => {
  it('has rule metadata', () => {
    expect(dragKeyboardRule.id).toBe('widgets/drag-keyboard');
    expect(dragKeyboardRule.wcag).toEqual(['2.1.1', '2.5.7']);
    expect(dragKeyboardRule.tier).toBe('likely');
  });

  describe('groupDragCandidates', () => {
    it('groups the items of one list into one group on the list', () => {
      const groups = groupDragCandidates([
        candidate(),
        candidate({ selector: '#list > li:nth-child(2)', item: '#list > li:nth-child(2)' }),
        candidate({ selector: '#list > li:nth-child(3)', item: '#list > li:nth-child(3)' }),
      ]);
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ selector: '#list', count: 3, kind: 'sortable' });
    });

    it('puts the columns of a board into one group on the board', () => {
      const card = (col: string, n: number) =>
        candidate({
          selector: `#${col} > li:nth-child(${n}) > span`,
          kind: 'handle',
          item: `#${col} > li:nth-child(${n})`,
          list: `#${col}`,
          listParent: '#board',
          signals: ['aria-roledescription="draggable"'],
        });
      const groups = groupDragCandidates([card('todo', 1), card('todo', 2), card('done', 1)]);
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ selector: '#board', kind: 'handle', count: 3 });
    });

    it('keeps a lone list, a lone handle and a drop zone apart', () => {
      const groups = groupDragCandidates([
        candidate(),
        candidate({
          selector: '#thumb',
          kind: 'handle',
          item: '#thumb',
          list: null,
          listParent: null,
          signals: ['a pointerdown listener', 'cursor: grab'],
        }),
        candidate({
          selector: '#drop',
          kind: 'drop-zone',
          item: '#drop',
          list: null,
          listParent: null,
          signals: ['a drop listener'],
        }),
      ]);
      expect(groups.map((g) => [g.selector, g.kind])).toEqual([
        ['#list', 'sortable'],
        ['#thumb', 'handle'],
        ['#drop', 'drop-zone'],
      ]);
    });

    it('takes the first member that can take focus, and any move control', () => {
      const [g] = groupDragCandidates([
        candidate(),
        candidate({
          selector: '#list > li:nth-child(2)',
          item: '#list > li:nth-child(2)',
          focus: '#list > li:nth-child(2)',
          focusName: 'Send invitations',
          declared: true,
        }),
        candidate({
          selector: '#list > li:nth-child(3)',
          item: '#list > li:nth-child(3)',
          moveControl: '#up-3',
        }),
      ]);
      expect(g).toMatchObject({
        focus: '#list > li:nth-child(2)',
        item: '#list > li:nth-child(2)',
        focusName: 'Send invitations',
        declared: true,
        moveControl: '#up-3',
      });
    });
  });

  describe('needsKeyTrial', () => {
    it('presses keys only on focusable handles with no move control', () => {
      expect(needsKeyTrial(group({ focus: '#h' }))).toBe(true);
      expect(needsKeyTrial(group())).toBe(false);
      expect(needsKeyTrial(group({ focus: '#h', moveControl: '#up' }))).toBe(false);
      expect(needsKeyTrial(group({ kind: 'drop-zone', focus: '#h' }))).toBe(false);
    });
  });

  describe('evaluateDragKeyboard', () => {
    it('reports a list nothing can focus and nothing else can move as likely, with 2.5.7', () => {
      const [p, ...rest] = evaluateDragKeyboard({ group: group(), trials: null });
      expect(rest).toEqual([]);
      expect(p).toMatchObject({
        ruleId: 'widgets/drag-keyboard',
        selector: '#list',
        tier: 'likely',
        wcag: ['2.1.1', '2.5.7'],
      });
      expect(p!.message).toContain('3 items');
      expect(p!.message).toContain('draggable="true"');
    });

    it('stays silent when a move control is near', () => {
      expect(evaluateDragKeyboard({ group: group({ moveControl: '#up' }), trials: null })).toEqual(
        [],
      );
    });

    it('stays silent when a key sequence moved the item', () => {
      expect(
        evaluateDragKeyboard({
          group: group({ focus: '#h', declared: true }),
          trials: [trial(), trial({ keys: ['Space', 'ArrowRight', 'Space'], moved: true })],
        }),
      ).toEqual([]);
    });

    it('asks when the item holds other controls that might move it, citing only 2.1.1', () => {
      const [p] = evaluateDragKeyboard({ group: group({ otherControls: 2 }), trials: null });
      expect(p).toMatchObject({ tier: 'needs-review', wcag: ['2.1.1'] });
      expect(p!.question).toMatch(/\?$/);
    });

    it('reports a declared handle whose documented keys move nothing as likely', () => {
      const [p] = evaluateDragKeyboard({
        group: group({ kind: 'handle', focus: '#h', declared: true }),
        trials: [trial(), trial({ keys: ['Enter', 'ArrowDown', 'Enter'] })],
      });
      expect(p).toMatchObject({ tier: 'likely', wcag: ['2.1.1', '2.5.7'] });
      expect(p!.message).toContain('Space ArrowDown Space; Enter ArrowDown Enter');
      expect(p!.question).toBeUndefined();
    });

    it('asks about a focusable handle that declares nothing and moves on no key', () => {
      const [p] = evaluateDragKeyboard({
        group: group({ kind: 'handle', focus: '#h' }),
        trials: [trial()],
      });
      expect(p).toMatchObject({ tier: 'needs-review' });
      expect(p!.question).toMatch(/\?$/);
    });

    it('asks when the keys got an answer but the item stayed', () => {
      const [p] = evaluateDragKeyboard({
        group: group({ kind: 'handle', focus: '#h', declared: true }),
        trials: [trial({ reacted: true })],
      });
      expect(p).toMatchObject({ tier: 'needs-review' });
      expect(p!.question).toMatch(/\?$/);
    });

    it('asks when keys were not tried on a focusable handle', () => {
      const [p] = evaluateDragKeyboard({
        group: group({ kind: 'handle', focus: '#h', declared: true }),
        trials: null,
      });
      expect(p).toMatchObject({ tier: 'needs-review' });
      expect(p!.message).toContain('did not press keys');
    });

    it('asks about a drop zone with no file field or button', () => {
      const [p] = evaluateDragKeyboard({
        group: group({
          selector: '#drop',
          kind: 'drop-zone',
          signals: ['a drop listener'],
          count: 1,
        }),
        trials: null,
      });
      expect(p).toMatchObject({
        selector: '#drop',
        tier: 'needs-review',
        wcag: ['2.1.1', '2.5.7'],
      });
      expect(p!.question).toMatch(/\?$/);
    });

    it('never reports a violation', () => {
      const all = [
        evaluateDragKeyboard({ group: group(), trials: null }),
        evaluateDragKeyboard({
          group: group({ focus: '#h', declared: true }),
          trials: [trial()],
        }),
        evaluateDragKeyboard({ group: group({ kind: 'drop-zone' }), trials: null }),
      ].flat();
      expect(all.length).toBeGreaterThan(0);
      expect(all.every((p) => p.tier !== 'violation')).toBe(true);
    });
  });

  describe('isMoveName', () => {
    it('recognizes names of move controls', () => {
      for (const name of ['Move up: Book the venue', 'Move to Done', 'Reorder', 'Send to top'])
        expect(isMoveName(name), name).toBe(true);
    });

    it('ignores other names', () => {
      for (const name of ['Edit', 'Open details', 'Dropdown', 'Uploaded'])
        expect(isMoveName(name), name).toBe(false);
    });

    it('reads a bounded part of very long names quickly', () => {
      const long = `${'a '.repeat(50_000)}move`;
      const start = performance.now();
      expect(isMoveName(long)).toBe(false);
      expect(isMoveName('Move ' + 'x'.repeat(100_000))).toBe(true);
      expect(performance.now() - start).toBeLessThan(200);
    });
  });
});
