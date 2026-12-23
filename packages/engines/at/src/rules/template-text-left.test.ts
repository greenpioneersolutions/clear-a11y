import { leftoverText } from '../lib/spoken.js';
import {
  detectTemplateTextLeft,
  leftoverPlaceOf,
  templateTextLeftRule,
} from './template-text-left.js';

describe('at/template-text-left', () => {
  it('has rule metadata', () => {
    expect(templateTextLeftRule.id).toBe('at/template-text-left');
    expect(templateTextLeftRule.wcag).toEqual(['2.4.6', '4.1.2']);
    expect(templateTextLeftRule.tier).toBe('likely');
  });

  it('reads headings, fields and other controls, and nothing else', () => {
    expect(leftoverPlaceOf('heading')).toBe('heading');
    for (const role of ['textbox', 'combobox', 'checkbox', 'radio', 'searchbox'])
      expect(leftoverPlaceOf(role)).toBe('field');
    for (const role of ['button', 'link', 'menuitem', 'tab'])
      expect(leftoverPlaceOf(role)).toBe('control');
    for (const role of ['columnheader', 'cell', 'paragraph', 'StaticText', 'image', 'option'])
      expect(leftoverPlaceOf(role)).toBeUndefined();
    expect(detectTemplateTextLeft({ role: 'columnheader', name: 'Title' })).toBeUndefined();
    expect(
      detectTemplateTextLeft({ role: 'paragraph', name: 'Lorem ipsum dolor' }),
    ).toBeUndefined();
  });

  it('finds placeholder headings, reusing the heading outline words', () => {
    for (const name of ['Heading', 'Heading 2', 'Title', 'Untitled', 'Section title', 'Subtitle:'])
      expect(detectTemplateTextLeft({ role: 'heading', name })).toEqual({
        kind: 'placeholder',
        place: 'heading',
        wcag: ['2.4.6'],
      });
    expect(
      detectTemplateTextLeft({
        role: 'heading',
        name: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do',
      }),
    ).toMatchObject({ kind: 'placeholder' });
  });

  it('passes real headings that start with a template word, and task board columns', () => {
    for (const name of [
      'Title deeds',
      'Headings and labels',
      'Price',
      'Reviews',
      'Section 1',
      'More',
      'Todo',
      'To do',
    ])
      expect(detectTemplateTextLeft({ role: 'heading', name })).toBeUndefined();
  });

  it('finds placeholder field labels, with 2.4.6 and 4.1.2', () => {
    for (const name of [
      'Label',
      'Field label',
      'label:',
      'Label *',
      'Input label',
      'Placeholder',
      'Label 2',
      'Field 3',
    ])
      expect(detectTemplateTextLeft({ role: 'textbox', name })).toEqual({
        kind: 'placeholder',
        place: 'field',
        wcag: ['2.4.6', '4.1.2'],
      });
  });

  it('passes field labels that are real words in some forms', () => {
    for (const name of [
      'Title',
      'Link',
      'Text',
      'Input',
      'Field',
      'Label name',
      'Field name',
      'Email address',
    ])
      expect(detectTemplateTextLeft({ role: 'textbox', name })).toBeUndefined();
  });

  it('finds placeholder control names, but not words that name real actions', () => {
    for (const name of ['Button', 'button text', 'Button label', 'Link text'])
      expect(detectTemplateTextLeft({ role: 'button', name })).toMatchObject({
        kind: 'placeholder',
        place: 'control',
        wcag: ['2.4.6', '4.1.2'],
      });
    for (const name of ['Label', 'Title', 'Heading', 'Link', 'Label printer settings', 'Submit'])
      expect(detectTemplateTextLeft({ role: 'button', name })).toBeUndefined();
    expect(detectTemplateTextLeft({ role: 'link', name: 'Link' })).toBeUndefined();
  });

  it('finds unfilled template variables anywhere it reads', () => {
    for (const name of [
      '{{label}}',
      '{{ field.label }}',
      '{% trans "title" %}',
      '<%= title %>',
      '${buttonText}',
      '#{name}',
      '{title}',
      '{user.first_name}',
    ])
      for (const role of ['heading', 'textbox', 'button'])
        expect(detectTemplateTextLeft({ role, name })).toMatchObject({ kind: 'token' });
    for (const name of ['{}', '{{}}', '{ }', '{1}', 'Hello {{name}}', '{a b}', 'Sets {x, y}'])
      expect(leftoverText(name, 'control')).toBeUndefined();
  });

  it('finds values code printed for nothing, as code prints them', () => {
    for (const name of [
      'undefined',
      'null',
      'NaN',
      'undefined undefined',
      '[object Object]',
      'null:',
    ])
      for (const role of ['heading', 'textbox', 'link'])
        expect(detectTemplateTextLeft({ role, name })).toMatchObject({ kind: 'missing-value' });
    for (const name of ['Nan', 'Null', 'Undefined', 'nan', 'None', 'Object', 'null pointer'])
      expect(leftoverText(name, 'control')).toBeUndefined();
  });

  it('finds lorem ipsum anywhere it reads', () => {
    for (const place of ['heading', 'field', 'control'] as const)
      expect(leftoverText('Lorem ipsum dolor sit amet', place)).toBe('placeholder');
  });

  it('reads long and hostile input without trouble', () => {
    expect(leftoverText(`{{${'{'.repeat(50_000)}`, 'control')).toBeUndefined();
    expect(leftoverText(`${'undefined '.repeat(50_000)}`, 'heading')).toBeUndefined();
    expect(leftoverText(`Label${' :*'.repeat(50_000)}`, 'field')).toBeUndefined();
    expect(leftoverText(`{${'a'.repeat(190)}}`, 'control')).toBe('token');
    expect(leftoverText(`{${'a.'.repeat(50_000)}}`, 'control')).toBeUndefined();
  });
});
