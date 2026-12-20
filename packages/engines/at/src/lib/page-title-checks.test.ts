import { judgeTitleRead, type RawTitleRead } from './page-title-checks.js';

const ctx = {
  url: 'https://shop.example/delivery',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};

const read = (o: Partial<RawTitleRead>): RawTitleRead => ({
  url: ctx.url,
  title: o.titles?.[0] ?? '',
  titles: [],
  homeLinks: [{ name: 'Northwind Gardens', href: 'https://shop.example/' }],
  text: '',
  ...o,
});

const rules = (findings: Array<{ ruleId: string }>) => findings.map((f) => f.ruleId);

describe('judgeTitleRead', () => {
  it('reports a framework default, with the heading as a suggestion', () => {
    const [f, ...rest] = judgeTitleRead(
      ctx,
      read({ title: 'React App', titles: ['React App'], h1: 'Order history' }),
    );
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'at/page-title-default',
      wcag: ['2.4.2'],
      tier: 'likely',
      target: { selector: 'title' },
      evidence: { html: '<title>React App</title>', data: { kind: 'framework-default' } },
    });
    expect(f?.message).toContain('"React App"');
    expect(f?.fix).toContain('Order history');
  });

  it('reports a later title that fits better, once, and quotes the one browsers use', () => {
    const findings = judgeTitleRead(
      ctx,
      read({
        title: 'Northwind Gardens',
        titles: ['Northwind Gardens', 'Fern care guide – Northwind Gardens'],
        h1: 'Fern care guide',
        text: 'Ferns like steady moisture.',
      }),
    );
    // The site-name check would also fire on the first title; one finding says it.
    expect(rules(findings)).toEqual(['at/page-title-multiple']);
    expect(findings[0]?.tier).toBe('needs-review');
    expect(findings[0]?.question).toContain('"Northwind Gardens"');
    expect(findings[0]?.evidence.data).toMatchObject({
      used: 'Northwind Gardens',
      better: 'Fern care guide – Northwind Gardens',
    });
  });

  it('reports an inner page titled with the site name', () => {
    const findings = judgeTitleRead(
      ctx,
      read({
        title: 'Northwind Gardens',
        titles: ['Northwind Gardens'],
        h1: 'Delivery and returns',
      }),
    );
    expect(rules(findings)).toEqual(['at/page-title-site-name-only']);
    expect(findings[0]).toMatchObject({
      tier: 'needs-review',
      evidence: { data: { basis: 'site-name', siteName: 'Northwind Gardens' } },
    });
    expect(findings[0]?.question).toBeTruthy();
  });

  it('reports nothing for a title that names the page', () => {
    expect(
      judgeTitleRead(
        ctx,
        read({
          title: 'Delivery and returns – Northwind Gardens',
          titles: ['Delivery and returns – Northwind Gardens'],
          h1: 'Delivery and returns',
        }),
      ),
    ).toEqual([]);
  });

  it('leaves a missing or empty title to static/document-title', () => {
    expect(judgeTitleRead(ctx, read({ title: '', titles: [] }))).toEqual([]);
    expect(judgeTitleRead(ctx, read({ title: ' ', titles: [' '], h1: 'Orders' }))).toEqual([]);
  });
});
