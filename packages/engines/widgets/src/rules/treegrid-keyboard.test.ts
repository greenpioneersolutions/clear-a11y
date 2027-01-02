import {
  evaluateTreegrid,
  treegridKeyboardRule,
  type TreegridBranchStep,
  type TreegridObservation,
} from './treegrid-keyboard.js';

const step = (key: string, expanded: string | null, visibleRows: number): TreegridBranchStep => ({
  key,
  expanded,
  visibleRows,
});

const obs = (over: Partial<TreegridObservation> = {}): TreegridObservation => ({
  treegrid: '#files',
  rows: 3,
  tabbable: true,
  allRowsTabbable: false,
  unreached: [],
  nav: [
    { key: 'start', active: '#row-1' },
    { key: 'ArrowDown', active: '#row-2' },
    { key: 'ArrowDown', active: '#row-3' },
  ],
  ...over,
});

const branch = { row: '#row-1', holder: '#row-1', rowFocus: true };
const stuck = [
  { key: 'start', active: '#row-1' },
  { key: 'ArrowDown', active: '#row-1' },
  { key: 'ArrowDown', active: '#row-1' },
];

describe('widgets/treegrid-keyboard', () => {
  it('has rule metadata', () => {
    expect(treegridKeyboardRule.id).toBe('widgets/treegrid-keyboard');
    expect(treegridKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  it('accepts the APG pattern: Down Arrow moves, Right Arrow opens and sets aria-expanded', () => {
    expect(
      evaluateTreegrid(
        obs({
          branch,
          keys: [step('start', 'false', 3), step('ArrowRight', 'true', 5)],
        }),
      ),
    ).toEqual([]);
  });

  it('ignores a treegrid with fewer than two rows and nothing to open', () => {
    expect(evaluateTreegrid(obs({ rows: 1, nav: [] }))).toEqual([]);
  });

  it('reports a treegrid with rows to open that nothing in the Tab sequence reaches', () => {
    const [p] = evaluateTreegrid(obs({ tabbable: false, nav: [], branch }));
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#files' });
  });

  it('asks about a treegrid with nothing focusable and nothing to open', () => {
    const [p] = evaluateTreegrid(obs({ tabbable: false, nav: [] }));
    expect(p?.tier).toBe('needs-review');
    expect(p?.question).toMatch(/\?$/);
  });

  it('reports rows Down Arrow does not reach and Tab skips', () => {
    const [p] = evaluateTreegrid(obs({ nav: stuck, unreached: ['#row-2', '#row-3'] }));
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#files' });
    expect(p?.message).toContain('"#row-2", "#row-3" are not in the Tab sequence');
  });

  it('asks about Tab-only treegrids and ones with static rows Down Arrow misses', () => {
    expect(evaluateTreegrid(obs({ nav: stuck, allRowsTabbable: true }))[0]?.question).toBe(
      'Is it acceptable that this treegrid is navigated with Tab only?',
    );
    expect(evaluateTreegrid(obs({ nav: stuck }))[0]?.tier).toBe('needs-review');
  });

  it('counts moving focus out of the treegrid as not moving', () => {
    const out = evaluateTreegrid(
      obs({
        nav: [
          { key: 'start', active: '#row-1' },
          { key: 'ArrowDown', active: null },
          { key: 'ArrowDown', active: null },
        ],
        unreached: ['#row-2'],
      }),
    );
    expect(out[0]?.tier).toBe('violation');
    expect(out[0]?.message).toContain('"#row-2" is not in the Tab sequence');
  });

  it('reports child rows a key shows while aria-expanded stays "false"', () => {
    const [p] = evaluateTreegrid(
      obs({ branch, keys: [step('start', 'false', 3), step('ArrowRight', 'false', 5)] }),
    );
    expect(p).toMatchObject({ tier: 'violation', wcag: ['4.1.2'], selector: '#row-1' });
  });

  it('reports the element carrying aria-expanded when it is not the row', () => {
    const [p] = evaluateTreegrid(
      obs({
        branch: { row: '#row-1', holder: '#toggle-1', rowFocus: false },
        keys: [
          step('start', 'false', 3),
          step('ArrowRight', 'false', 3),
          step('Enter', 'false', 5),
        ],
      }),
    );
    expect(p).toMatchObject({ wcag: ['4.1.2'], selector: '#toggle-1' });
  });

  it('asks when a focused row opens with Enter or Space but not Right Arrow', () => {
    const enter = evaluateTreegrid(
      obs({
        branch,
        keys: [step('start', 'false', 3), step('ArrowRight', 'false', 3), step('Enter', 'true', 5)],
      }),
    );
    expect(enter[0]).toMatchObject({ tier: 'needs-review', selector: '#row-1' });
    expect(enter[0]?.message).toContain('opens with Enter');
    const space = evaluateTreegrid(
      obs({
        branch,
        keys: [
          step('start', 'false', 3),
          step('ArrowRight', 'false', 3),
          step('Enter', 'false', 3),
          step('Space', 'true', 5),
        ],
      }),
    );
    expect(space[0]?.message).toContain('opens with Space');
  });

  it('accepts Enter on the first cell when only cells take focus', () => {
    expect(
      evaluateTreegrid(
        obs({
          branch: { ...branch, rowFocus: false },
          keys: [
            step('start', 'false', 3),
            step('ArrowRight', 'false', 3),
            step('Enter', 'true', 5),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('reports a row that only a click opens', () => {
    const [p] = evaluateTreegrid(
      obs({
        branch,
        keys: [
          step('start', 'false', 3),
          step('ArrowRight', 'false', 3),
          step('Enter', 'false', 3),
          step('Space', 'false', 3),
        ],
        click: [step('start', 'false', 3), step('click', 'true', 5)],
      }),
    );
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#row-1' });
  });

  it('says nothing when neither a key nor a click opens the row', () => {
    expect(
      evaluateTreegrid(
        obs({
          branch,
          keys: [step('start', 'false', 3), step('ArrowRight', 'false', 3)],
          click: [step('start', 'false', 3), step('click', 'false', 3)],
        }),
      ),
    ).toEqual([]);
  });
});
