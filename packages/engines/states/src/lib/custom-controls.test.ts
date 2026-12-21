import {
  COMBOBOX_KEYS,
  dateKeys,
  listboxStep,
  mergeCandidates,
  planCustomControl,
  selectArrowTarget,
  sliderKey,
  type CustomControlRaw,
  type InputCandidate,
} from './custom-controls.js';
import { DESTRUCTIVE_NAME } from './safety.js';

const raw = (over: Partial<CustomControlRaw> = {}): CustomControlRaw => ({
  order: 1,
  selector: '#c',
  role: 'checkbox',
  native: false,
  focusSelector: '#c',
  name: 'Control',
  notice: [{ source: 'before', text: 'Settings' }],
  around: null,
  editable: false,
  hasPopup: null,
  multiselectable: false,
  checked: 'false',
  valueNow: null,
  valueMin: null,
  valueMax: null,
  options: [],
  ...over,
});

const opt = (text: string, selected = false, disabled = false) => ({
  selector: `#${text.toLowerCase().replace(/\W+/g, '-')}`,
  text,
  selected,
  disabled,
});

describe('sliderKey', () => {
  it('steps up, or down when the slider is at its maximum', () => {
    expect(sliderKey(5, 0, 10)).toBe('ArrowRight');
    expect(sliderKey(10, 0, 10)).toBe('ArrowLeft');
  });

  it('uses the ARIA defaults when values are missing', () => {
    expect(sliderKey(null, null, null)).toBe('ArrowRight');
    expect(sliderKey(100, null, null)).toBe('ArrowLeft');
  });

  it('leaves a slider with no range alone', () => {
    expect(sliderKey(3, 3, 3)).toBeNull();
    expect(sliderKey(3, 10, 0)).toBeNull();
  });
});

describe('listboxStep', () => {
  it('moves down from the selected option, or up from the last one', () => {
    expect(listboxStep([opt('A', true), opt('B'), opt('C')])).toEqual({
      key: 'ArrowDown',
      index: 1,
      reaches: [1],
    });
    expect(listboxStep([opt('A'), opt('B'), opt('C', true)])).toEqual({
      key: 'ArrowUp',
      index: 1,
      reaches: [1],
    });
  });

  it('may reach the first or second option when nothing is selected', () => {
    expect(listboxStep([opt('A'), opt('B')])).toMatchObject({ index: 1, reaches: [0, 1] });
  });

  it('skips a list with one option or a disabled next option', () => {
    expect(listboxStep([opt('A', true)])).toBeNull();
    expect(listboxStep([opt('A', true), opt('B', false, true)])).toBeNull();
  });
});

describe('planCustomControl', () => {
  it('clicks ARIA checkboxes and switches, and an unchecked ARIA radio only', () => {
    expect(planCustomControl(raw({ role: 'switch' }), DESTRUCTIVE_NAME)).toMatchObject({
      kind: 'switch',
      aria: true,
    });
    expect(planCustomControl(raw({ role: 'checkbox' }), DESTRUCTIVE_NAME)).toMatchObject({
      kind: 'checkbox',
    });
    expect(planCustomControl(raw({ role: 'radio' }), DESTRUCTIVE_NAME)).toMatchObject({
      kind: 'radio',
    });
    expect(planCustomControl(raw({ role: 'radio', checked: 'true' }), DESTRUCTIVE_NAME)).toBeNull();
  });

  it('steps a slider with one arrow key, and a native range input the same way', () => {
    expect(
      planCustomControl(
        raw({ role: 'slider', valueNow: 5, valueMin: 0, valueMax: 10 }),
        DESTRUCTIVE_NAME,
      ),
    ).toMatchObject({ kind: 'slider', keys: ['ArrowRight'], focusSelector: '#c', aria: true });
    const range = planCustomControl(
      raw({ role: 'slider', native: true, valueNow: 200, valueMin: 0, valueMax: 200 }),
      DESTRUCTIVE_NAME,
    );
    expect(range).toMatchObject({ kind: 'slider', keys: ['ArrowLeft'] });
    expect(range?.aria).toBeUndefined();
    // Nothing takes focus: there is no key to press.
    expect(
      planCustomControl(raw({ role: 'slider', focusSelector: null }), DESTRUCTIVE_NAME),
    ).toBeNull();
  });

  it('moves a single-select listbox with an arrow key, or clicks an option when nothing takes focus', () => {
    const options = [opt('Antwerp', true), opt('Ghent')];
    expect(planCustomControl(raw({ role: 'listbox', options }), DESTRUCTIVE_NAME)).toMatchObject({
      kind: 'listbox',
      focusSelector: '#c',
      keys: ['ArrowDown'],
      value: 'Ghent',
      valueLabel: 'Ghent',
    });
    const click = planCustomControl(
      raw({ role: 'listbox', options, focusSelector: null }),
      DESTRUCTIVE_NAME,
    );
    expect(click).toMatchObject({ kind: 'listbox', clickSelector: '#ghent' });
    expect(click?.keys).toBeUndefined();
  });

  it('never chooses a destructive option, in a single- or multi-select listbox', () => {
    for (const multiselectable of [false, true]) {
      expect(
        planCustomControl(
          raw({
            role: 'listbox',
            multiselectable,
            options: [opt('Keep', true), opt('Delete account')],
          }),
          DESTRUCTIVE_NAME,
        ),
      ).toBeNull();
    }
  });

  it('moves a multi-select listbox with an arrow key and toggles the option with Space (#231)', () => {
    const options = [opt('Cycling', true), opt('Walking'), opt('Running')];
    expect(
      planCustomControl(raw({ role: 'listbox', multiselectable: true, options }), DESTRUCTIVE_NAME),
    ).toMatchObject({
      kind: 'listbox',
      multiple: true,
      focusSelector: '#c',
      keys: ['ArrowDown', 'Space'],
      value: 'Walking',
    });
    // Nothing selected: focus may start on the first option, so either may be toggled.
    const none = [opt('Cycling'), opt('Delete account'), opt('Running')];
    expect(
      planCustomControl(
        raw({ role: 'listbox', multiselectable: true, options: none }),
        DESTRUCTIVE_NAME,
      ),
    ).toBeNull();
    // Nothing in it takes focus: the option is clicked, which toggles it.
    expect(
      planCustomControl(
        raw({ role: 'listbox', multiselectable: true, options, focusSelector: null }),
        DESTRUCTIVE_NAME,
      ),
    ).toMatchObject({ kind: 'listbox', multiple: true, clickSelector: '#walking' });
    // A single-select listbox is not a multi-select.
    expect(
      planCustomControl(raw({ role: 'listbox', options }), DESTRUCTIVE_NAME),
    ).not.toHaveProperty('multiple');
  });

  it('opens a combobox with a listbox popup and moves once; Enter is decided in the page', () => {
    expect(planCustomControl(raw({ role: 'combobox' }), DESTRUCTIVE_NAME)).toMatchObject({
      kind: 'combobox',
      keys: [...COMBOBOX_KEYS],
      editable: false,
    });
    expect(
      planCustomControl(
        raw({ role: 'combobox', hasPopup: 'listbox', editable: true, focusSelector: '#c input' }),
        DESTRUCTIVE_NAME,
      ),
    ).toMatchObject({ editable: true, focusSelector: '#c input' });
  });

  it('does not open a dialog, grid, tree or menu popup, but types into its text field', () => {
    for (const hasPopup of ['dialog', 'grid', 'tree', 'menu', 'true']) {
      expect(planCustomControl(raw({ role: 'combobox', hasPopup }), DESTRUCTIVE_NAME)).toBeNull();
      // <input role="combobox" aria-haspopup="dialog">: a text field (a date field with a picker).
      expect(
        planCustomControl(
          raw({ role: 'combobox', hasPopup, native: true, editable: true, focusSelector: '#d' }),
          DESTRUCTIVE_NAME,
        ),
      ).toEqual({
        selector: '#c',
        name: 'Control',
        notice: [{ source: 'before', text: 'Settings' }],
        kind: 'text',
        focusSelector: '#d',
        value: 'test',
        valueLabel: 'test',
      });
    }
    expect(
      planCustomControl(raw({ role: 'combobox', focusSelector: null }), DESTRUCTIVE_NAME),
    ).toBeNull();
  });
});

describe('mergeCandidates', () => {
  const native = (order: number, selector: string): InputCandidate & { order: number } => ({
    order,
    selector,
    kind: 'checkbox',
    name: selector,
    value: '',
    valueLabel: '',
    notice: [],
  });

  it('keeps DOM order, drops controls the plan leaves alone, and caps the list', () => {
    const merged = mergeCandidates(
      [native(1, '#a'), native(4, '#d')],
      [
        raw({ order: 2, selector: '#b', role: 'switch' }),
        raw({ order: 3, selector: '#x', role: 'radio', checked: 'true' }),
        raw({ order: 5, selector: '#e', role: 'switch' }),
      ],
      DESTRUCTIVE_NAME,
      3,
    );
    expect(merged.map((c) => c.selector)).toEqual(['#a', '#b', '#d']);
    expect(merged[0]).not.toHaveProperty('order');
  });
});

describe('dateKeys', () => {
  it('steps a date or time field that has a value with one Up Arrow (#231)', () => {
    for (const type of ['date', 'month', 'week', 'time', 'datetime-local', 'DATE']) {
      expect(dateKeys(type, false)).toEqual(['ArrowUp']);
    }
  });

  it('gives every part of an empty field a value, whatever the order of its parts', () => {
    expect(dateKeys('date', true)).toEqual([
      'ArrowUp',
      'ArrowRight',
      'ArrowUp',
      'ArrowRight',
      'ArrowUp',
    ]);
    expect(dateKeys('month', true)).toEqual(['ArrowUp', 'ArrowRight', 'ArrowUp']);
    expect(dateKeys('datetime-local', true)?.filter((k) => k === 'ArrowUp')).toHaveLength(6);
  });

  it('plans nothing for other types, including names on Object.prototype', () => {
    expect(dateKeys('text', true)).toBeNull();
    expect(dateKeys('constructor', false)).toBeNull();
    expect(dateKeys('__proto__', true)).toBeNull();
  });

  it('turns a date field into its keys when merging, and drops a type it cannot plan', () => {
    const date = (order: number, type: string, empty: boolean) => ({
      order,
      selector: `#${type}-${order}`,
      kind: 'date' as const,
      name: 'Day',
      value: '',
      valueLabel: '',
      notice: [],
      dateField: { type, empty },
    });
    const merged = mergeCandidates(
      [date(1, 'date', false), date(2, 'date', true), date(3, 'color', false)],
      [],
      DESTRUCTIVE_NAME,
      10,
    );
    expect(merged.map((c) => [c.selector, c.keys?.length])).toEqual([
      ['#date-1', 1],
      ['#date-2', 5],
    ]);
    expect(merged[0]).not.toHaveProperty('dateField');
  });
});

describe('mergeCandidates with a multi-select', () => {
  it('keeps the whole selection to set and marks it as a multi-select', () => {
    const [brands] = mergeCandidates(
      [
        {
          order: 1,
          selector: '#brands',
          kind: 'select',
          name: 'Brands',
          value: 'gazelle',
          valueLabel: 'Gazelle',
          notice: [],
          multiple: true,
          values: ['batavus', 'gazelle'],
        },
      ],
      [],
      DESTRUCTIVE_NAME,
      10,
    );
    expect(brands).toMatchObject({ multiple: true, values: ['batavus', 'gazelle'] });
    expect(brands).not.toHaveProperty('arrow');
  });
});

describe('planCustomControl evidence', () => {
  it('keeps the crop target when the collector found one', () => {
    expect(
      planCustomControl(raw({ role: 'switch', around: '#c-field' }), DESTRUCTIVE_NAME),
    ).toMatchObject({ around: '#c-field', notice: [{ source: 'before', text: 'Settings' }] });
    expect(planCustomControl(raw({ role: 'switch' }), DESTRUCTIVE_NAME)).not.toHaveProperty(
      'around',
    );
  });
});

describe('selectArrowTarget', () => {
  const o = (value: string, text = value, disabled = false) => ({ value, text, disabled });

  it('lands on the first enabled option after the selected one', () => {
    expect(selectArrowTarget([o('nl', 'Netherlands'), o('lu')], DESTRUCTIVE_NAME)).toEqual({
      value: 'nl',
      label: 'Netherlands',
    });
    expect(selectArrowTarget([o('x', 'Closed', true), o('lu')], DESTRUCTIVE_NAME)).toEqual({
      value: 'lu',
      label: 'lu',
    });
  });

  it('presses nothing on the last option, or when the next option looks destructive', () => {
    expect(selectArrowTarget([], DESTRUCTIVE_NAME)).toBeNull();
    expect(selectArrowTarget([o('x', 'Gone', true)], DESTRUCTIVE_NAME)).toBeNull();
    expect(selectArrowTarget([o('del', 'Delete account')], DESTRUCTIVE_NAME)).toBeNull();
    expect(selectArrowTarget([o('logout', 'Me')], DESTRUCTIVE_NAME)).toBeNull();
  });

  it('turns the following options of a select into its Down Arrow step when merging', () => {
    const [select] = mergeCandidates(
      [
        {
          order: 1,
          selector: '#country',
          kind: 'select',
          name: 'Country',
          value: 'nl',
          valueLabel: 'Netherlands',
          notice: [],
          following: [o('nl', 'Netherlands')],
        },
      ],
      [],
      DESTRUCTIVE_NAME,
      5,
    );
    expect(select).toMatchObject({ arrow: { value: 'nl', label: 'Netherlands' } });
    expect(select).not.toHaveProperty('following');
  });
});
