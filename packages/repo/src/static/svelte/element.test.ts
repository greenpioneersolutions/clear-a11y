import { parse } from 'svelte/compiler';
import { describeElement, type AstNode } from '../element.js';
import { fromSvelteElement, startTagEnd, svelteElementAt } from './element.js';

// The legacy AST Svelte 4 and 5 both return from parse() (here from the Svelte 5 dev dependency).
const text =
  '{#if a}<a href="/x"><img src="a.png" {alt} {...rest} on:click={f} onclick={g} title="a {b}" data-x></a>{:else}<Foo bar="1"/>{/if}';
const ast = (parse(text) as unknown as { html: AstNode }).html;
const img = svelteElementAt(ast, text.indexOf('src=')) as AstNode;

describe('svelteElementAt', () => {
  it('finds the innermost element around an offset, in every branch', () => {
    expect(img.name).toBe('img');
    expect(svelteElementAt(ast, text.indexOf('href'))?.name).toBe('a');
    expect(svelteElementAt(ast, text.indexOf('bar='))?.name).toBe('Foo');
    expect(svelteElementAt(ast, 2)).toBeUndefined();
    expect(svelteElementAt(undefined, 2)).toBeUndefined();
  });
});

describe('fromSvelteElement', () => {
  it('reads literal, computed and bare attributes, handlers and spreads', () => {
    const el = fromSvelteElement(img);
    expect(el).toEqual({
      tag: 'img',
      attributes: {
        src: 'a.png',
        alt: '{…}',
        'on:click': true,
        onclick: '{…}',
        title: '{…}',
        'data-x': true,
      },
      hasSpread: true,
      isDomElement: true,
      syntax: 'svelte',
    });
    expect(describeElement(el)).toBe('<img src="a.png" on:click {...}>');
  });

  it('counts actions as spread props, and components and svelte:element as not DOM elements', () => {
    const action = fromSvelteElement({
      type: 'Element',
      name: 'img',
      attributes: [{ type: 'Action', name: 'lazy' }],
    });
    expect(action.hasSpread).toBe(true);
    expect(fromSvelteElement({ type: 'InlineComponent', name: 'Foo' }).isDomElement).toBe(false);
    expect(fromSvelteElement({ type: 'Element', name: 'svelte:element' }).isDomElement).toBe(false);
  });

  it('describes Svelte 5 event attributes as handlers', () => {
    const el = fromSvelteElement({
      type: 'Element',
      name: 'div',
      attributes: [{ type: 'Attribute', name: 'onclick', value: [{ type: 'MustacheTag' }] }],
    });
    expect(describeElement(el)).toBe('<div onclick={…}>');
  });
});

describe('startTagEnd', () => {
  it('ends after the last attribute', () => {
    expect(text.slice(Number(img.start), startTagEnd(img, text))).toBe(
      '<img src="a.png" {alt} {...rest} on:click={f} onclick={g} title="a {b}" data-x>',
    );
  });
});
