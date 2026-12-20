import type { Finding } from '@clear-a11y/core';
import { metaViewportFindings, type MetaViewport } from './meta-viewport.js';

const page = { url: 'https://example.test/', state: 'default', viewport: 'desktop' };
const meta = (content: string, selector = 'head > meta:nth-of-type(2)'): MetaViewport => ({
  selector,
  content,
  html: `<meta name="viewport" content="${content}">`,
});
const axeFinding = (selector: string) =>
  ({ ruleId: 'static/meta-viewport', target: { selector }, evidence: {} }) as unknown as Finding;

describe('metaViewportFindings', () => {
  it('reports the forms axe misses as violations', () => {
    const [f, g] = metaViewportFindings(
      [meta('user-scalable=invalid', 'a'), meta('maximum-scale=no', 'b')],
      page,
      [],
    );
    expect(f?.ruleId).toBe('static/meta-viewport-zoom-blocked');
    expect(f?.tier).toBe('violation');
    expect(f?.wcag).toEqual(['1.4.4']);
    expect(f?.message).toContain('user-scalable=invalid');
    expect(g?.message).toContain('limits zoom to 0%');
  });

  it('leaves a tag axe already reported to axe', () => {
    const m = meta('user-scalable=no');
    expect(metaViewportFindings([m], page, [axeFinding(m.selector)])).toEqual([]);
    // axe's selector could not be mapped, but there is only one viewport tag.
    expect(metaViewportFindings([m], page, [axeFinding('meta')])).toEqual([]);
  });

  it('reports nothing for viewports that allow zoom', () => {
    expect(
      metaViewportFindings(
        [meta('width=device-width, initial-scale=1'), meta('maximum-scale=device-width')],
        page,
        [],
      ),
    ).toEqual([]);
  });
});
