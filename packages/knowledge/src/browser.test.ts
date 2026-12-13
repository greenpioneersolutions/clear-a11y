import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { explainRule, findRule, ruleDocUrl, scRefs } from './browser.js';
import { KNOWLEDGE } from './lib/data.js';

const here = dirname(fileURLToPath(import.meta.url));

/** The file at `path` (a .ts source) and every relative module it imports, transitively. */
function collectSources(path: string, out = new Map<string, string>()): Map<string, string> {
  if (out.has(path)) return out;
  const text = readFileSync(path, 'utf8');
  out.set(path, text);
  for (const m of text.matchAll(/(?:from|import)\s+['"](\.[^'"]+)['"]/g)) {
    const spec = m[1] as string;
    if (spec.endsWith('.json')) continue;
    collectSources(resolve(dirname(path), spec.replace(/\.js$/, '.ts')), out);
  }
  return out;
}

describe('browser entry', () => {
  it('explains a real rule', () => {
    const e = explainRule('static/image-alt');
    expect(e?.title).toBeTruthy();
    expect(e?.howToFix).toBeTruthy();
    expect(findRule('static/image-alt')?.id).toBe('static/image-alt');
    expect(scRefs(['1.1.1'])).toHaveLength(1);
  });

  it('returns undefined for an unknown rule', () => {
    expect(explainRule('nope/nope')).toBeUndefined();
  });

  it('links to the page that documents the rule', () => {
    expect(ruleDocUrl('keyboard/focus-order-backward')).toBe(
      'https://greenpioneersolutions.github.io/clear-a11y/reference/rules/keyboard/focus-order-backward/',
    );
    // An axe rule we wrote a page for links that page (docs/rules/static/image-alt.md).
    expect(ruleDocUrl('static/image-alt')).toBe(
      'https://greenpioneersolutions.github.io/clear-a11y/reference/rules/static/image-alt/',
    );
    // An axe rule without a page of ours links the shared static page. Picked from the index, so
    // new pages don't break the test.
    const noPage = KNOWLEDGE.rules.find((r) => r.source === 'axe' && r.doc.shared);
    expect(noPage).toBeDefined();
    expect(ruleDocUrl(noPage?.id ?? '')).toBe(
      'https://greenpioneersolutions.github.io/clear-a11y/reference/rules/static/',
    );
  });

  it('takes the docs site from the generated index, not a hard-coded URL', () => {
    const pkg = JSON.parse(readFileSync(resolve(here, '..', 'package.json'), 'utf8')) as {
      homepage: string;
    };
    const base = pkg.homepage.replace(/\/?$/, '/');
    expect(ruleDocUrl('static/image-alt')).toBe(findRule('static/image-alt')?.doc.url);
    expect(ruleDocUrl('static/image-alt').startsWith(base)).toBe(true);
    // A rule the index doesn't know still gets a link under the same site.
    expect(ruleDocUrl('nope/nope')).toBe(`${base}reference/rules/nope/nope/`);
  });

  it('imports nothing from node: in browser.ts or its relative imports', () => {
    const sources = collectSources(resolve(here, 'browser.ts'));
    expect(sources.size).toBeGreaterThan(3);
    for (const [path, text] of sources) {
      expect(text, path).not.toMatch(/from\s+['"]node:/);
    }
  });
});
