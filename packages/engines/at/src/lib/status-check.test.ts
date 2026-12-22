import { describe, expect, it } from 'vitest';
import type { ChangedElement, ProbeReport } from './recorder.js';
import {
  statusActionKind,
  statusActionOf,
  unannouncedTexts,
  type StatusTrigger,
} from './status-check.js';
import { judgeStatusMessages } from './status-messages.js';

const trigger = (over: Partial<StatusTrigger> = {}): StatusTrigger => ({
  selector: '#save-draft',
  tag: 'button',
  name: 'Save draft',
  attributes: ['id', 'type'],
  ...over,
});

const ctx = {
  url: 'http://127.0.0.1:4173/at/status-message-not-announced.html',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 720 },
};

const shown = (over: Partial<ChangedElement> = {}): ChangedElement => ({
  selector: '#save-status',
  text: 'Draft saved.',
  isPopup: false,
  hasFocusable: false,
  insideTrigger: false,
  inLiveRegion: false,
  hasFocus: false,
  ...over,
});

const report = (over: Partial<ProbeReport> = {}): ProbeReport => ({
  announcements: [],
  insertedWithContent: [],
  changedText: [],
  shown: [shown()],
  hidden: [],
  reverted: false,
  focus: { before: '#save-draft', after: '#save-draft', kind: 'trigger' },
  nativeSubmit: false,
  descriptions: [],
  ...over,
});

describe('statusActionKind', () => {
  it('counts buttons, links and no control at all as a press', () => {
    expect(statusActionKind(undefined)).toBe('press');
    expect(statusActionKind(trigger())).toBe('press');
    expect(statusActionKind(trigger({ tag: 'a' }))).toBe('press');
    expect(statusActionKind(trigger({ tag: 'input', type: 'submit' }))).toBe('press');
  });

  it('counts typing into text fields and editable regions as input', () => {
    expect(statusActionKind(trigger({ tag: 'input' }))).toBe('input');
    expect(statusActionKind(trigger({ tag: 'input', type: 'search' }))).toBe('input');
    expect(statusActionKind(trigger({ tag: 'textarea' }))).toBe('input');
    expect(statusActionKind(trigger({ tag: 'div', contentEditable: true }))).toBe('input');
    expect(statusActionKind(trigger({ tag: 'div', role: 'combobox' }))).toBe('input');
  });

  it('counts selects, checkboxes, radios and sliders as a change', () => {
    expect(statusActionKind(trigger({ tag: 'select' }))).toBe('change');
    expect(statusActionKind(trigger({ tag: 'input', type: 'checkbox' }))).toBe('change');
    expect(statusActionKind(trigger({ tag: 'input', type: 'radio' }))).toBe('change');
    expect(statusActionKind(trigger({ tag: 'div', role: 'switch' }))).toBe('change');
  });
});

describe('statusActionOf', () => {
  it('names the control in the message and points findings at it', () => {
    const { action, revealsSection } = statusActionOf(trigger());
    expect(action).toEqual({
      selector: '#save-draft',
      kind: 'press',
      phrase: 'Pressing "Save draft"',
      name: 'Save draft',
    });
    expect(revealsSection).toBe(false);
  });

  it('falls back to the selector when the control has no name', () => {
    const { action } = statusActionOf(trigger({ name: '  ' }), 'input');
    expect(action.phrase).toBe('Typing into #save-draft');
    expect(action.name).toBeUndefined();
  });

  it('says "The action" and points at body without a control', () => {
    expect(statusActionOf(undefined).action).toEqual({
      selector: 'body',
      kind: 'press',
      phrase: 'The action',
    });
  });

  it('treats controls that declare a state or what they control as revealing a section', () => {
    expect(statusActionOf(trigger({ attributes: ['aria-expanded'] })).revealsSection).toBe(true);
    expect(statusActionOf(trigger({ attributes: ['ARIA-CONTROLS'] })).revealsSection).toBe(true);
  });

  it('keeps a very long name short', () => {
    const { action } = statusActionOf(trigger({ name: 'Save '.repeat(10_000) }));
    expect((action.name ?? '').length).toBeLessThanOrEqual(120);
  });
});

describe('unannouncedTexts', () => {
  it('lists the message nobody heard, with the probe rules', () => {
    const { action, revealsSection } = statusActionOf(trigger());
    const findings = judgeStatusMessages(ctx, { report: report(), messages: [] }, action, {
      revealsSection,
    });
    expect(findings.map((f) => f.ruleId)).toEqual(['at/status-message-not-announced']);
    expect(findings[0]?.message).toMatch(/^Pressing "Save draft" shows "Draft saved\."/);
    expect(unannouncedTexts(findings)).toEqual(['Draft saved.']);
  });

  it('is empty when a live region said the message', () => {
    const { action, revealsSection } = statusActionOf(trigger());
    const findings = judgeStatusMessages(
      ctx,
      {
        report: report({
          shown: [],
          changedText: [],
          announcements: [
            { politeness: 'polite', text: 'Draft saved.', spoken: 'Draft saved.', selector: '#s' },
          ],
        }),
        messages: [],
      },
      action,
      { revealsSection },
    );
    expect(findings).toEqual([]);
    expect(unannouncedTexts(findings)).toEqual([]);
  });
});
