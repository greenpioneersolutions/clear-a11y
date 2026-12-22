import { FindingSchema } from '@clear-a11y/core';
import { componentTemplates } from '../context-change/angular.js';
import { COMPUTED } from '../element.js';
import { parseSource } from '../page-title/ast.js';
import { toFindings } from '../to-finding.js';
import {
  angularTagInfo,
  angularTemplateRoots,
  inlineInputPurposeMessages,
} from './angular-inline.js';
import { expectedToken } from './plugin.js';
import type { TemplateChild, TemplateElement } from './fields.js';

const isElement = (c: TemplateChild): c is TemplateElement => 'info' in c;
/** `tag(child, child)` outline of a tree, text in quotes, `?` for an interpolation. */
const outline = (children: readonly TemplateChild[]): string =>
  children
    .map((c) => {
      if (isElement(c)) return `${c.info.tag}(${outline(c.children)})`;
      if ('text' in c) {
        const t = c.text.replace(/\s+/g, ' ').trim();
        return t ? `"${t}"` : '';
      }
      return '?';
    })
    .filter(Boolean)
    .join(' ');

/** [rule, line, column, expected token] for one template starting at line 1, column 1. */
const hits = (html: string) =>
  inlineInputPurposeMessages(html, 'src/app/form.component.ts', { line: 1, column: 1 }).map((m) => [
    m.lintRuleId.slice('input-purpose/'.length),
    expectedToken(m.message),
  ]);

describe('angularTemplateRoots', () => {
  it('builds the element tree, with void, self-closing and unclosed elements', () => {
    const roots = angularTemplateRoots(
      [
        '<form>',
        '  <!-- <input name="ignored"> -->',
        '  <label>Email <input name="email"></label>',
        '  <app-hint />',
        '  <p>Hello {{ user.name }}<br>there',
        '</form>',
        '</div>',
      ].join('\n'),
    );
    expect(outline(roots)).toBe(
      'form(label("Email" input()) app-hint() p("Hello" ? br() "there"))',
    );
  });

  it("takes Angular's block syntax out of the text", () => {
    const roots = angularTemplateRoots(
      '<label>Email @if (required) {<span>*</span>} @else {<span>(optional)</span>}</label>',
    );
    expect(outline(roots)).toBe('label("Email" span("*") span("(optional)"))');
  });

  it('places each element in the file, from where the template starts', () => {
    const roots = angularTemplateRoots('<form>\n    <input name="email">\n</form>', {
      line: 7,
      column: 14,
    });
    const form = roots[0];
    const input = form?.children.find(isElement);
    expect(form?.loc).toEqual({ line: 7, column: 13 });
    expect(input?.loc).toEqual({ line: 8, column: 4 });
  });

  it('reads bindings and events the way the Angular parser does', () => {
    const info = angularTagInfo('input', [
      { name: 'name', value: 'email' },
      { name: '[autocomplete]', value: 'token' },
      { name: '[attr.aria-label]', value: 'label' },
      { name: '[(ngModel)]', value: 'email' },
      { name: 'bind-placeholder', value: 'hint' },
      { name: '(focus)', value: 'track()' },
      { name: 'required', value: true },
    ]);
    expect(info.attributes).toEqual({
      name: 'email',
      autocomplete: COMPUTED,
      'aria-label': COMPUTED,
      ngModel: COMPUTED,
      placeholder: COMPUTED,
      '(focus)': true,
      required: true,
    });
    expect(info).toMatchObject({ tag: 'input', isDomElement: true, syntax: 'angular' });
  });

  it('stays linear on deep nesting, stray end tags and unclosed blocks', () => {
    const start = Date.now();
    angularTemplateRoots(`${'<div>'.repeat(20_000)}${'</span>'.repeat(20_000)}`);
    angularTemplateRoots(`<label>${'@if '.repeat(50_000)}</label>`);
    angularTemplateRoots(`<label>${'{{'.repeat(50_000)}</label>`);
    angularTemplateRoots(`<input ${'a='.repeat(50_000)}`);
    angularTemplateRoots('<'.repeat(100_000));
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('input purpose in inline Angular templates', () => {
  it.each([
    ['<label for="e">Email address</label><input id="e" type="email">', 'email'],
    ['<label>Full name <input name="n"></label>', 'name'],
    ['<input aria-label="Phone number" formControlName="phone">', 'tel'],
    ['<input placeholder="Postcode" [(ngModel)]="postcode">', 'postal-code'],
    [
      '<fieldset><legend>Date of birth</legend><label for="d">Day</label><input id="d"></fieldset>',
      'bday-day',
    ],
    [
      '@if (showName) {<label>Surname @if (required) {<span>*</span>}<input name="s"></label>}',
      'family-name',
    ],
  ])('reports a missing token: %s', (html, token) => {
    expect(hits(html)).toEqual([['autocomplete-missing', token]]);
  });

  it('asks about autocomplete="off" and reports a token that names another purpose', () => {
    expect(hits('<form autocomplete="off"><input aria-label="Full name"></form>')).toEqual([
      ['autocomplete-off', 'name'],
    ]);
    expect(
      hits('<label for="ph">Phone number</label><input id="ph" autocomplete="email">'),
    ).toEqual([['autocomplete-wrong-purpose', 'tel']]);
  });

  it.each([
    '<label for="e">Email address</label><input id="e" type="email" autocomplete="email">',
    '<input name="email" [autocomplete]="token">',
    '<input name="email" [attr.autocomplete]="token">',
    '<input [type]="kind" name="email">',
    '<label for="e">{{ labels.email }}</label><input id="e" type="email">',
    '<input [attr.aria-label]="label" name="email">',
    '<input name="email" disabled>',
    '<input type="hidden" name="email">',
    '<div role="search"><input name="email" aria-label="Search by email"></div>',
    '<input aria-label="Project name">',
    '<mat-select placeholder="Country"></mat-select>',
    '<!-- <input name="email"> -->',
  ])('does not report %s', (html) => {
    expect(hits(html)).toEqual([]);
  });

  it('reports at the field in the component file, with the HTML attribute in the fix', () => {
    const code = [
      "import { Component } from '@angular/core';",
      '',
      '@Component({',
      "  selector: 'app-signup',",
      '  template: `',
      '    <form>',
      '      <label for="email">Email address</label>',
      '      <input id="email" type="email">',
      '    </form>',
      '  `,',
      '})',
      'export class SignupComponent {}',
    ].join('\n');
    const program = parseSource('signup.component.ts', code);
    if (!program) throw new Error('parse failed');
    const [template] = componentTemplates(program, code);
    if (!template?.inline) throw new Error('no inline template');
    const messages = inlineInputPurposeMessages(template.inline.html, 'src/signup.component.ts', {
      line: template.inline.line,
      column: template.inline.column,
    });
    expect(messages.map((m) => [m.lintRuleId, m.line, m.column])).toEqual([
      ['input-purpose/autocomplete-missing', 8, 7],
    ]);
    const findings = toFindings(messages);
    for (const f of findings) expect(() => FindingSchema.parse(f)).not.toThrow();
    expect(findings.map((f) => [f.ruleId, f.tier, f.source?.file, f.source?.line, f.fix])).toEqual([
      [
        'repo/input-purpose/autocomplete-missing',
        'likely',
        'src/signup.component.ts',
        8,
        'Add autocomplete="email" to this field.',
      ],
    ]);
    expect(findings[0]?.evidence.data).toMatchObject({ expected: 'email' });
  });

  it('places a field on the first line of a one-line template', () => {
    const messages = inlineInputPurposeMessages('<input aria-label="Email">', 'a.ts', {
      line: 4,
      column: 14,
    });
    expect(messages.map((m) => [m.line, m.column])).toEqual([[4, 14]]);
  });
});
