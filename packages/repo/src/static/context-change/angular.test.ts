import { FindingSchema } from '@clear-a11y/core';
import { parseSource } from '../page-title/ast.js';
import { toFindings } from '../to-finding.js';
import { analyzeAngularTemplate, componentTemplates, eventName, templateTags } from './angular.js';
import { indexFunctions, type ImportResolver } from './handlers.js';
import { contextChangeParts } from './plugin.js';

const component = `import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-store-picker',
  templateUrl: './store-picker.component.html',
})
export class StorePickerComponent {
  private router = inject(Router);
  store = '';

  goToStore(id: string) {
    this.router.navigate(['/stores', id]);
  }

  remember(id: string) {
    this.store = id;
  }

  openHelp() {
    window.open('/help/sizes', 'help');
  }
}
`;

const index = indexFunctions(parseSource('store-picker.component.ts', component) as never);
const hits = (html: string) =>
  analyzeAngularTemplate(html, index, 'store-picker.component.html').map(
    (m) => `${m.lintRuleId} ${m.line}:${m.column}`,
  );

describe('Angular templates: context-change rules', () => {
  it('asks about a select whose (change) handler navigates, through a class method', () => {
    const html =
      '<label for="store">Store</label>\n<select id="store" (change)="goToStore($any($event.target).value)">\n  <option value="1">Leeds</option>\n</select>\n';
    const messages = analyzeAngularTemplate(html, index, 'store-picker.component.html');
    expect(messages.map((m) => `${m.lintRuleId} ${m.line}:${m.column}`)).toEqual([
      'context-change/on-input 2:1',
    ]);
    expect(messages[0]?.message).toBe(
      'Changing this select runs (change) code that loads another page. Change: navigation, `this.router.navigate()`.',
    );
    expect(contextChangeParts(messages[0]?.message ?? '')).toEqual({
      kind: 'navigation',
      code: 'this.router.navigate()',
    });
    const [finding] = toFindings(messages);
    expect(finding).toMatchObject({
      ruleId: 'repo/context-change/on-input',
      tier: 'needs-review',
      wcag: ['3.2.2'],
    });
    expect(FindingSchema.safeParse(finding).success).toBe(true);
  });

  it("names the class method's line, in the component file for a templateUrl", () => {
    const html = '<select (change)="goToStore($any($event.target).value)"></select>\n';
    const [external] = analyzeAngularTemplate(
      html,
      index,
      'src/app/store-picker.component.html',
      undefined,
      'src/app/store-picker.component.ts',
    );
    expect(contextChangeParts(external?.message ?? '')).toEqual({
      kind: 'navigation',
      code: 'this.router.navigate()',
      handlerFile: 'src/app/store-picker.component.ts',
      handlerLine: 13,
    });
    expect(toFindings(external ? [external] : [])[0]?.evidence.data).toMatchObject({
      handlerFile: 'src/app/store-picker.component.ts',
      handlerLine: 13,
    });
    const [inline] = analyzeAngularTemplate(
      '<a href="/sizes" (focus)="openHelp()">Sizes</a>',
      index,
      'src/app/store-picker.component.ts',
      { line: 5, column: 3 },
      'src/app/store-picker.component.ts',
    );
    expect(contextChangeParts(inline?.message ?? '')).toMatchObject({ handlerLine: 21 });
    expect(contextChangeParts(inline?.message ?? '').handlerFile).toBeUndefined();
    // Code written in the template itself has no line of its own: the element's line is it.
    const [direct] = analyzeAngularTemplate(
      '<form #f><input type="checkbox" (change)="f.submit()" /></form>',
      index,
      'src/app/store-picker.component.html',
      undefined,
      'src/app/store-picker.component.ts',
    );
    expect(contextChangeParts(direct?.message ?? '').handlerLine).toBeUndefined();
  });

  it('reads ngModelChange, checkboxes, Angular Material and form.submit()', () => {
    expect(hits('<mat-select (selectionChange)="goToStore($event.value)"></mat-select>')).toEqual([
      'context-change/on-input 1:1',
    ]);
    expect(
      hits(
        '<form #filter action="/search">\n  <input type="checkbox" name="stock" (ngModelChange)="filter.submit()" [(ngModel)]="inStock" />\n</form>',
      ),
    ).toEqual(['context-change/on-input 2:3']);
  });

  it('asks about a focus handler that opens a window, on any element', () => {
    expect(hits('<a href="/sizes" (focus)="openHelp()">Size guide</a>')).toEqual([
      'context-change/on-focus 1:1',
    ]);
  });

  it('stays quiet for handlers that only update state, text fields and non-control changes', () => {
    expect(hits('<select (change)="remember($event.target.value)"></select>')).toEqual([]);
    expect(hits('<input type="text" (change)="goToStore(\'x\')" />')).toEqual([]);
    expect(hits('<div (change)="goToStore(\'x\')"></div>')).toEqual([]);
    expect(hits('<!-- <select (change)="goToStore(1)"></select> -->')).toEqual([]);
    expect(hits('<select (change)="onPick.emit($event)"></select>')).toEqual([]);
    expect(hits('<select (change)="this is not code ((("></select>')).toEqual([]);
  });

  it('finds inline templates with their position in the component file', () => {
    const code = `@Component({\n  selector: 'x',\n  template: \`\n    <select (change)="go()"></select>\n  \`,\n})\nexport class X {\n  go() { location.assign('/x'); }\n}\n`;
    const program = parseSource('x.component.ts', code);
    const [t] = componentTemplates(program as never, code);
    expect(t?.inline?.line).toBe(3);
    const messages = analyzeAngularTemplate(
      t?.inline?.html ?? '',
      indexFunctions(program as never),
      'x.component.ts',
      { line: t?.inline?.line ?? 1, column: t?.inline?.column ?? 1 },
    );
    expect(messages.map((m) => `${m.line}:${m.column}`)).toEqual(['4:5']);
    expect(
      componentTemplates(parseSource('y.ts', component) as never, component).map((c) => c.url),
    ).toEqual(['./store-picker.component.html']);
  });

  it('parses start tags by hand, quotes and all', () => {
    const [tag] = templateTags('<select class="a" (change)="a > b && go()" disabled>');
    expect(tag?.name).toBe('select');
    expect(tag?.attributes).toEqual([
      { name: 'class', value: 'a' },
      { name: '(change)', value: 'a > b && go()' },
      { name: 'disabled', value: true },
    ]);
    expect(eventName('(change)')).toBe('change');
    expect(eventName('on-focus')).toBe('focus');
    expect(eventName('[value]')).toBeUndefined();
  });

  it('scans a long adversarial template quickly', () => {
    const long = `${'<select (change)="'.repeat(20_000)}${'<'.repeat(50_000)}`;
    const started = Date.now();
    templateTags(long);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('follows a class method into a function the component imports, never a bare template name', () => {
    const cls = parseSource(
      'jump.component.ts',
      "import { goToRegion } from '../lib/region';\nexport class JumpComponent {\n  pick(id: string) {\n    goToRegion(id);\n  }\n}\n",
    );
    const lib = parseSource(
      'region.ts',
      'export function goToRegion(id: string) {\n  window.location.assign(`/regions/${id}`);\n}\n',
    );
    const libIndex = indexFunctions(lib as never);
    const imports: ImportResolver = (name) =>
      name === 'goToRegion'
        ? { functions: libIndex.get(name) ?? [], index: libIndex, file: 'src/lib/region.ts' }
        : undefined;
    const classIndex = indexFunctions(cls as never);
    const run = (html: string) =>
      analyzeAngularTemplate(
        html,
        classIndex,
        'src/app/jump.component.html',
        undefined,
        'src/app/jump.component.ts',
        imports,
      ).map((m) => contextChangeParts(m.message));
    expect(run('<select (change)="pick($any($event.target).value)"></select>')).toEqual([
      {
        kind: 'navigation',
        code: 'window.location.assign()',
        handlerFile: 'src/lib/region.ts',
        handlerLine: 2,
      },
    ]);
    // A template only sees the component's members, so an import of the same name isn't it.
    expect(run('<select (change)="goToRegion($any($event.target).value)"></select>')).toEqual([]);
  });
});
