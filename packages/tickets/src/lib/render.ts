import type { Block, Inline, TicketDoc } from './doc.js';

/* ------------------------------------------------------------------ Markdown (GitHub Issues) */

/**
 * Escapes text for GitHub-flavoured Markdown. Characters that start inline markup anywhere
 * (`\\`, backtick, `*`, `_`, `[`, `]`, `|`, `~`) are backslash-escaped, `<` and `>` become entities
 * (no raw HTML), a leading heading, quote or list marker is escaped, and `@name` / `#123` get a
 * zero-width space so page text can never mention a person or link an issue.
 */
export function escapeMarkdown(value: string): string {
  return value
    .replace(/\r?\n/g, ' ')
    .replace(/[\\`*_[\]|~]/g, (c) => `\\${c}`)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/^(\s*)([#+-]|\d+[.)])(?=\s|$)/, '$1\\$2')
    .replace(/#(?=\d)/g, '#\u200b')
    .replace(/@(?=\w)/g, '@\u200b');
}

/** An inline code span that survives backticks in the content. */
export function codeSpan(value: string): string {
  const flat = value.replace(/\r?\n/g, ' ');
  const longest = Math.max(0, ...(flat.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = flat.startsWith('`') || flat.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${flat}${pad}${fence}`;
}

function codeFence(value: string): string {
  const longest = Math.max(2, ...(value.match(/`{3,}/g) ?? []).map((r) => r.length));
  return '`'.repeat(longest + 1);
}

function mdInline(content: readonly Inline[]): string {
  return content
    .map((c) => {
      if (c.kind === 'code') return codeSpan(c.text);
      if (c.kind === 'strong') return `**${escapeMarkdown(c.text)}**`;
      if (c.kind === 'link')
        return `[${escapeMarkdown(c.text)}](<${c.href.replace(/[<>\s]/g, encodeURIComponent)}>)`;
      return escapeMarkdown(c.text);
    })
    .join('');
}

function mdBlock(b: Block): string {
  switch (b.type) {
    case 'heading':
      return `### ${escapeMarkdown(b.text)}`;
    case 'paragraph':
      return mdInline(b.content);
    case 'fields':
      return b.rows.map((r) => `- **${escapeMarkdown(r.label)}:** ${mdInline(r.value)}`).join('\n');
    case 'list':
      return b.items
        .map((item, i) => `${b.ordered ? `${i + 1}.` : '-'} ${mdInline(item)}`)
        .join('\n');
    case 'code': {
      const fence = codeFence(b.text);
      return `${fence}${/^[\w+-]*$/.test(b.lang) ? b.lang : ''}\n${b.text}\n${fence}`;
    }
  }
}

/** GitHub Markdown. `marker` (an HTML comment) is appended so the issue can be found again. */
export function toMarkdown(doc: TicketDoc, marker?: string): string {
  const body = doc.blocks.map(mdBlock).join('\n\n');
  return marker ? `${body}\n\n${marker}\n` : `${body}\n`;
}

/* ------------------------------------------------------------------ HTML (Azure DevOps) */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function htmlInline(content: readonly Inline[]): string {
  return content
    .map((c) => {
      if (c.kind === 'code') return `<code>${escapeHtml(c.text)}</code>`;
      if (c.kind === 'strong') return `<strong>${escapeHtml(c.text)}</strong>`;
      if (c.kind === 'link') return `<a href="${escapeHtml(c.href)}">${escapeHtml(c.text)}</a>`;
      return escapeHtml(c.text);
    })
    .join('');
}

function htmlBlock(b: Block): string {
  switch (b.type) {
    case 'heading':
      return `<h3>${escapeHtml(b.text)}</h3>`;
    case 'paragraph':
      return `<p>${htmlInline(b.content)}</p>`;
    case 'fields':
      return `<ul>${b.rows.map((r) => `<li><strong>${escapeHtml(r.label)}:</strong> ${htmlInline(r.value)}</li>`).join('')}</ul>`;
    case 'list': {
      const tag = b.ordered ? 'ol' : 'ul';
      return `<${tag}>${b.items.map((i) => `<li>${htmlInline(i)}</li>`).join('')}</${tag}>`;
    }
    case 'code':
      return `<pre><code>${escapeHtml(b.text)}</code></pre>`;
  }
}

/** HTML for Azure DevOps rich-text fields. Every piece of text is escaped. */
export function toHtml(doc: TicketDoc): string {
  return doc.blocks.map(htmlBlock).join('\n');
}

/* ------------------------------------------------------------------ ADF (Jira Cloud) */

/** An Atlassian Document Format node (only the parts ticket bodies use). */
export interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

const adfText = (value: string, marks?: AdfNode['marks']): AdfNode | undefined =>
  value ? { type: 'text', text: value, ...(marks ? { marks } : {}) } : undefined;

function adfInline(content: readonly Inline[]): AdfNode[] {
  const nodes: (AdfNode | undefined)[] = content.map((c) => {
    if (c.kind === 'code') return adfText(c.text.replace(/\r?\n/g, ' '), [{ type: 'code' }]);
    if (c.kind === 'strong') return adfText(c.text, [{ type: 'strong' }]);
    if (c.kind === 'link') return adfText(c.text, [{ type: 'link', attrs: { href: c.href } }]);
    return adfText(c.text);
  });
  return nodes.filter((n): n is AdfNode => Boolean(n));
}

const adfParagraph = (content: readonly Inline[]): AdfNode => ({
  type: 'paragraph',
  content: adfInline(content),
});

function adfBlock(b: Block): AdfNode {
  switch (b.type) {
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: 3 },
        content: adfInline([{ kind: 'text', text: b.text }]),
      };
    case 'paragraph':
      return adfParagraph(b.content);
    case 'fields':
      return {
        type: 'bulletList',
        content: b.rows.map((r) => ({
          type: 'listItem',
          content: [
            adfParagraph([
              { kind: 'strong', text: `${r.label}:` },
              { kind: 'text', text: ' ' },
              ...r.value,
            ]),
          ],
        })),
      };
    case 'list':
      return {
        type: b.ordered ? 'orderedList' : 'bulletList',
        content: b.items.map((i) => ({ type: 'listItem', content: [adfParagraph(i)] })),
      };
    case 'code':
      return {
        type: 'codeBlock',
        ...(b.lang ? { attrs: { language: b.lang } } : {}),
        ...(b.text ? { content: [{ type: 'text', text: b.text }] } : {}),
      };
  }
}

/** Atlassian Document Format for Jira Cloud's REST API v3. Text nodes are plain text by design. */
export function toAdf(doc: TicketDoc): AdfDoc {
  return { type: 'doc', version: 1, content: doc.blocks.map(adfBlock) };
}

export interface AdfDoc {
  type: 'doc';
  version: 1;
  content: AdfNode[];
}

/* ------------------------------------------------------------------ Plain text (CSV, terminal) */

function textInline(content: readonly Inline[]): string {
  return content
    .map((c) => (c.kind === 'link' && c.href !== c.text ? `${c.text} (${c.href})` : c.text))
    .join('');
}

function textBlock(b: Block): string {
  switch (b.type) {
    case 'heading':
      return b.text.toUpperCase();
    case 'paragraph':
      return textInline(b.content);
    case 'fields':
      return b.rows.map((r) => `${r.label}: ${textInline(r.value)}`).join('\n');
    case 'list':
      return b.items.map((i, n) => `${b.ordered ? `${n + 1}.` : '-'} ${textInline(i)}`).join('\n');
    case 'code':
      return b.text
        .split('\n')
        .map((l) => `    ${l}`)
        .join('\n');
  }
}

export function toPlainText(doc: TicketDoc): string {
  return doc.blocks.map(textBlock).join('\n\n');
}
