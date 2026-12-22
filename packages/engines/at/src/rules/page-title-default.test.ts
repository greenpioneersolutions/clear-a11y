import {
  describeTitleProblem,
  pageTitleDefaultRule,
  titleProblem,
  titleProblemConfidence,
} from './page-title-default.js';

describe('at/page-title-default', () => {
  it('has rule metadata', () => {
    expect(pageTitleDefaultRule.id).toBe('at/page-title-default');
    expect(pageTitleDefaultRule.wcag).toEqual(['2.4.2']);
    // Starts at likely until reviewer verdicts (#117) back a violation for exact defaults.
    expect(pageTitleDefaultRule.tier).toBe('likely');
  });

  it('finds the titles starter templates ship with', () => {
    for (const title of [
      'React App',
      'Vite App',
      'Vite + React',
      'Vite + React + TS',
      'Vite + Vue',
      'vite + svelte + ts',
      'Create Next App',
      'New Remix App',
      'Ionic App',
      'Gatsby Default Starter',
      'Hello World!',
    ]) {
      expect(titleProblem(title)?.kind, title).toBe('framework-default');
    }
  });

  it('finds editor placeholders and loading titles, whatever the case and spacing', () => {
    for (const title of [
      'Untitled',
      'Untitled Document',
      '  untitled   document ',
      'UNTITLED-1',
      'Document',
      'Insert title here',
      'New Page',
      'Page title',
      'Title',
      'Loading...',
      'Loading…',
    ]) {
      expect(titleProblem(title)?.kind, title).toBe('placeholder');
    }
  });

  it('finds titles that are a web address or a file name', () => {
    expect(titleProblem('https://shop.example.com/orders')?.kind).toBe('url');
    expect(titleProblem('www.example.com')?.kind).toBe('url');
    expect(titleProblem('localhost:3000')?.kind).toBe('url');
    expect(titleProblem('example.com/products/ferns')?.kind).toBe('url');
    expect(titleProblem('index.html')?.kind).toBe('file-name');
    expect(titleProblem('page.php')?.kind).toBe('file-name');
    expect(titleProblem('Default.aspx')?.kind).toBe('file-name');
  });

  it('finds template values that were never filled in', () => {
    expect(titleProblem('{{title}}')).toEqual({ kind: 'template-token', matched: '{{title}}' });
    expect(titleProblem('{{ pageTitle }} | Northwind')?.matched).toBe('{{ pageTitle }}');
    expect(titleProblem('{% block title %}')?.kind).toBe('template-token');
    expect(titleProblem('<%= title %>')?.kind).toBe('template-token');
    expect(titleProblem('${title} – Shop')?.kind).toBe('template-token');
    expect(titleProblem('%PUBLIC_URL% app')?.kind).toBe('template-token');
    expect(titleProblem('[object Object]')?.kind).toBe('template-token');
    expect(titleProblem('undefined')).toEqual({ kind: 'template-token', matched: 'undefined' });
    expect(titleProblem('undefined | Northwind')?.matched).toBe('undefined');
    expect(titleProblem('Orders – null')?.matched).toBe('null');
  });

  it('passes real titles that contain the same words', () => {
    for (const title of [
      'Document management software',
      'Untitled Goose Game',
      'React App development services – Acme',
      'Building a Vite app with React',
      'Page title best practices',
      'Loading bay opening hours',
      'Booking.com',
      'Node.js',
      'Null values in SQL',
      'Order history – Northwind',
      '100% organic – Northwind',
    ]) {
      expect(titleProblem(title), title).toBeUndefined();
    }
  });

  it('leaves an empty title to static/document-title', () => {
    expect(titleProblem('')).toBeUndefined();
    expect(titleProblem('   ')).toBeUndefined();
  });

  it('is surest about framework defaults and unfilled tokens', () => {
    expect(titleProblemConfidence('framework-default')).toBeGreaterThan(
      titleProblemConfidence('url'),
    );
    expect(titleProblemConfidence('template-token')).toBeGreaterThan(
      titleProblemConfidence('file-name'),
    );
    expect(describeTitleProblem({ kind: 'template-token', matched: '{{title}}' })).toContain(
      '{{title}}',
    );
  });
});
