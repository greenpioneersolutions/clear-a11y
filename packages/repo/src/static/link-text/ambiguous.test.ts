import { allGenericLinkPhrases, FindingSchema } from '@clear-a11y/core';
import { GENERIC_LINK_TEXT } from '@clear-a11y/engine-at/link-text';
import { Linter } from 'eslint';
import { jsxConfig, vueConfig } from '../eslint-config.js';
import { lintSource } from '../lint.js';
import { enabledRules, RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import {
  AMBIGUOUS_LINK_WORDS,
  ambiguousTextMessage,
  ambiguousTextParts,
  phraseSpellings,
} from './ambiguous.js';

const RULE = 'jsx-a11y/anchor-ambiguous-text';
const linter = new Linter({ configType: 'flat', cwd: '/repo' });
const configs = [...jsxConfig(), ...vueConfig()];
const lint = (code: string, file = 'src/Links.tsx') => {
  const r = lintSource(linter, configs, code, file);
  expect(r.error).toBeUndefined();
  return r.messages.filter((m) => m.lintRuleId === RULE);
};
/** The link texts reported for one JSX snippet rendered by a component. */
const texts = (jsx: string) =>
  lint(`export function Links({ post, item, props }) {\n  return (\n    ${jsx}\n  );\n}\n`).map(
    (m) => ambiguousTextParts(m.message).text,
  );

describe('anchor-ambiguous-text (2.4.4)', () => {
  it('is enabled as a needs-review question on 2.4.4, for JSX only', () => {
    expect(enabledRules('jsx-a11y')).toContain(RULE);
    const entry = RULE_MAP[RULE];
    expect(entry?.wcag).toEqual(['2.4.4']);
    expect(entry?.tier).toBe('needs-review');
    expect(entry?.question).toMatch(/\?$/);
    expect(enabledRules('vuejs-accessibility').some((id) => id.includes('ambiguous'))).toBe(false);
  });

  it("uses the runtime rule's generic phrases and the plugin's defaults", () => {
    for (const phrase of GENERIC_LINK_TEXT) expect(AMBIGUOUS_LINK_WORDS).toContain(phrase);
    for (const phrase of ['click here', 'here', 'link', 'a link', 'learn more'])
      expect(AMBIGUOUS_LINK_WORDS).toContain(phrase);
    for (const phrase of AMBIGUOUS_LINK_WORDS) {
      expect(phrase).toBe(phrase.toLowerCase().trim());
      expect(phrase).not.toMatch(/[,.?¿!‽¡;:]/);
    }
  });

  it('has every language of the shared list, with and without accents', () => {
    for (const phrase of allGenericLinkPhrases()) expect(AMBIGUOUS_LINK_WORDS).toContain(phrase);
    for (const phrase of ['leer más', 'leer mas', 'en savoir plus', "plus d'infos", 'plus d’infos'])
      expect(AMBIGUOUS_LINK_WORDS).toContain(phrase);
    expect(phraseSpellings('plus de détails')).toEqual(['plus de détails', 'plus de details']);
  });

  it.each([
    ['<a href="/returns">Read more</a>', 'Read more'],
    ['<a href="/returns">Click here!</a>', 'Click here!'],
    ['<a href="/docs">  Learn   more </a>', 'Learn more'],
    ['<a href="/a"><span>Click</span> here</a>', 'Click here'],
    ['<a href="/a">More{" "}<svg aria-hidden="true" /></a>', 'More'],
    ['<a href="/a">Details<span aria-hidden="true">{post.icon}</span></a>', 'Details'],
    ['<a href="/a" aria-label="Read more">Read more about returns</a>', 'Read more'],
    [
      '<div className="card"><h3>{post.title}</h3><a href={post.url}>Read more</a></div>',
      'Read more',
    ],
    ['<p>Or <a href="/b">here</a></p>', 'here'],
    ['<a href="/noticias/1">Leer más</a>', 'Leer más'],
    ['<a href="/noticias/1">Leer mas</a>', 'Leer mas'],
    ['<a href="/actualites/1">En savoir plus</a>', 'En savoir plus'],
    ['<a href="/aktuelles/1">Weiterlesen</a>', 'Weiterlesen'],
  ])('asks about %s', (jsx, text) => {
    expect(texts(jsx)).toEqual([text]);
  });

  it.each([
    // The link says where it goes.
    '<a href="/returns">Read more about returns</a>',
    '<a href="/returns">Returns policy</a>',
    // Part of the name comes from code or from elsewhere: source can't show it.
    '<a href={post.url}>Read more {post.title}</a>',
    '<a href={post.url}>Read more<span className="sr-only"> about {post.title}</span></a>',
    '<a href={post.url}>Read more <img src="/i.png" alt={post.title} /></a>',
    '<a href="/a" aria-labelledby="t1 r1">Read more</a>',
    '<a href="/a" aria-describedby="t1">Read more</a>',
    '<a href="/a" aria-label={post.label}>Read more</a>',
    '<a href="/a" {...props}>Read more</a>',
    '<a href="/a">{post.linkText}</a>',
    // The sentence, list item or table cell gives the context (Understanding 2.4.4).
    '<p>To read our returns policy, <a href="/returns">click here</a>.</p>',
    '<li>Shipping rates for Europe: <a href="/eu">details</a></li>',
    '<li>{item.name} <a href={item.url}>Details</a></li>',
    '<table><tbody><tr><td>Annual report 2026 <a href="/r.pdf">download</a></td></tr></tbody></table>',
    // Components may render anything.
    '<Link href="/returns">Read more</Link>',
  ])('stays quiet on %s', (jsx) => {
    expect(texts(jsx)).toEqual([]);
  });

  it('turns a hit into a finding that quotes the link text, with a fix and a question', () => {
    const code =
      'export const Card = () => (\n  <div>\n    <a href="/returns">Read more</a>\n  </div>\n);\n';
    const r = lintSource(linter, configs, code, 'src/Card.tsx');
    const findings = toFindings(r.messages.filter((m) => m.lintRuleId === RULE));
    expect(findings).toHaveLength(1);
    const f = findings[0];
    expect(() => FindingSchema.parse(f)).not.toThrow();
    expect(f?.ruleId).toBe('repo/jsx-a11y/anchor-ambiguous-text');
    expect(f?.wcag).toEqual(['2.4.4']);
    expect(f?.tier).toBe('needs-review');
    expect(f?.question).toMatch(/\?$/);
    expect(f?.source).toMatchObject({ file: 'src/Card.tsx', line: 3 });
    expect(f?.evidence.data?.['linkText']).toBe('Read more');
    expect(f?.fix).toContain('"Read more"');
  });

  it('reads the link text back from the message, and caps it', () => {
    expect(ambiguousTextParts(ambiguousTextMessage('Read more'))).toEqual({ text: 'Read more' });
    expect(ambiguousTextParts('something else')).toEqual({});
    const long = `${'a'.repeat(100_000)}"`;
    const started = performance.now();
    expect(ambiguousTextParts(`Ambiguous link text: "${long}`)).toEqual({});
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('handles a link with a very long text quickly', () => {
    const words = 'more '.repeat(20_000);
    const started = performance.now();
    texts(`<a href="/a">${words}</a>`);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
