import type { LabelPiece } from '@clear-a11y/browser';
import { isLabelSized, pickNearbyLabel, type Box, type NearbyInput } from './nearby-label.js';

const pieces = (text: string): LabelPiece[] => [{ kind: 'text', from: 'node', text }];
const text = (t: string, box: Box) => ({ pieces: pieces(t), box });

// A text field at x 200..440, y 100..136.
const field: Box = { x: 200, y: 100, width: 240, height: 36 };
const input = (over: Partial<NearbyInput> = {}): NearbyInput => ({
  field,
  rtl: false,
  choice: false,
  texts: [],
  controls: [],
  ...over,
});

describe('isLabelSized', () => {
  it('takes short speakable text, not paragraphs or symbols', () => {
    expect(isLabelSized('Gift message')).toBe(true);
    expect(isLabelSized('*')).toBe(false);
    expect(isLabelSized('Tab inserts spaces. Press Escape, then Tab, to leave the editor.')).toBe(
      false,
    );
  });
});

describe('pickNearbyLabel', () => {
  it('takes the text just before the field on its line, clearly', () => {
    const label = text('Gift message', { x: 80, y: 108, width: 100, height: 20 });
    expect(pickNearbyLabel(input({ texts: [label] }))).toEqual({
      text: 'Gift message',
      place: 'before',
      distance: 20,
      clear: true,
    });
  });

  it('takes the text just above the field, clearly', () => {
    const label = text('Delivery note', { x: 200, y: 70, width: 110, height: 20 });
    expect(pickNearbyLabel(input({ texts: [label] }))).toMatchObject({
      text: 'Delivery note',
      place: 'above',
      distance: 10,
      clear: true,
    });
  });

  it('takes the text on the right of a right-to-left field', () => {
    const label = text('ملاحظة', { x: 452, y: 108, width: 60, height: 20 });
    expect(pickNearbyLabel(input({ rtl: true, texts: [label] }))).toMatchObject({
      place: 'before',
      clear: true,
    });
  });

  it('prefers the text after a checkbox, where its label sits', () => {
    const box: Box = { x: 200, y: 100, width: 24, height: 24 };
    const before = text('Apples', { x: 120, y: 102, width: 60, height: 20 });
    const after = text('Pears', { x: 232, y: 102, width: 50, height: 20 });
    expect(pickNearbyLabel(input({ field: box, choice: true, texts: [before, after] }))).toEqual({
      text: 'Pears',
      place: 'after',
      distance: 8,
      clear: true,
    });
  });

  it('is not clear when two texts are about as close', () => {
    const left = text('Gift message', { x: 80, y: 108, width: 100, height: 20 });
    const above = text('Optional extras', { x: 200, y: 66, width: 120, height: 20 });
    expect(pickNearbyLabel(input({ texts: [left, above] }))).toMatchObject({
      text: 'Optional extras',
      clear: false,
    });
  });

  it("is not clear when the text is in another table cell (it may be the row's item)", () => {
    const item = {
      ...text('Blue mug', { x: 80, y: 108, width: 100, height: 20 }),
      otherCell: true,
    };
    expect(pickNearbyLabel(input({ texts: [item] }))).toMatchObject({
      text: 'Blue mug',
      clear: false,
    });
  });

  it('ignores text in another list item or table row (the task above an edit field)', () => {
    const above = {
      ...text('Pick up oat milk', { x: 200, y: 76, width: 130, height: 20 }),
      otherItem: true,
    };
    expect(pickNearbyLabel(input({ texts: [above] }))).toBeUndefined();
    const own = text('Rename task', { x: 80, y: 108, width: 100, height: 20 });
    expect(pickNearbyLabel(input({ texts: [above, own] }))).toMatchObject({
      text: 'Rename task',
      clear: true,
    });
  });

  it('is not clear when the nearest text is a long way off', () => {
    const far = text('Gift message', { x: 0, y: 108, width: 100, height: 20 });
    expect(pickNearbyLabel(input({ texts: [far] }))).toMatchObject({ clear: false });
  });

  it('ignores text below or after a text field, and text too far away', () => {
    const below = text('Up to 200 characters', { x: 200, y: 140, width: 160, height: 20 });
    const after = text('Edit', { x: 450, y: 108, width: 40, height: 20 });
    const farAbove = text('Your order', { x: 200, y: 20, width: 100, height: 20 });
    expect(pickNearbyLabel(input({ texts: [below, after, farAbove] }))).toBeUndefined();
  });

  it('ignores text that belongs to another control in between', () => {
    const label = text('Day', { x: 0, y: 108, width: 40, height: 20 });
    const day: Box = { x: 60, y: 100, width: 120, height: 36 };
    expect(pickNearbyLabel(input({ texts: [label], controls: [day] }))).toBeUndefined();
    const above = text('Remember me', { x: 200, y: 32, width: 100, height: 20 });
    const checkbox: Box = { x: 200, y: 58, width: 24, height: 24 };
    expect(pickNearbyLabel(input({ texts: [above] }))).toMatchObject({ place: 'above' });
    expect(pickNearbyLabel(input({ texts: [above], controls: [checkbox] }))).toBeUndefined();
  });

  it('ignores text too long to be a label', () => {
    const hint = text('Tab inserts spaces. Press Escape, then Tab, to leave the editor.', {
      x: 200,
      y: 70,
      width: 400,
      height: 20,
    });
    expect(pickNearbyLabel(input({ texts: [hint] }))).toBeUndefined();
  });

  it('returns nothing without texts', () => {
    expect(pickNearbyLabel(input())).toBeUndefined();
  });
});
