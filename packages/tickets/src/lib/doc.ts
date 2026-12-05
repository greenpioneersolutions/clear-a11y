/**
 * A small document model for ticket bodies. The body is built once from the finding and rendered
 * per tracker: Markdown (GitHub), Atlassian Document Format (Jira), HTML (Azure DevOps) and plain
 * text (CSV, terminal). Text in it may come from the scanned page or repo, so every renderer
 * escapes it for its format; nothing in a ticket body is ever interpreted as markup.
 */
export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'link'; text: string; href: string };

export type Block =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'fields'; rows: { label: string; value: Inline[] }[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; lang: string; text: string };

export interface TicketDoc {
  blocks: Block[];
}

export const text = (t: string): Inline => ({ kind: 'text', text: t });
export const code = (t: string): Inline => ({ kind: 'code', text: t });
export const strong = (t: string): Inline => ({ kind: 'strong', text: t });
/** A link, or plain text when `href` is not an http(s) URL (page data can't inject other schemes). */
export const link = (t: string, href: string): Inline =>
  isWebUrl(href) ? { kind: 'link', text: t, href } : { kind: 'text', text: t };

export function isWebUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Shortens text to `max` characters, ending with an ellipsis when cut. */
export function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/**
 * Parses the small Markdown subset used by Clear A11Y's own rule docs (paragraphs, `-` lists,
 * fenced code, `code`, **bold** and [links](url)) into blocks. Only for trusted text from the
 * knowledge package, never for page content.
 */
export function markdownToBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | undefined;
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'paragraph', content: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    if (list)
      blocks.push({ type: 'list', ordered: list.ordered, items: list.items.map(parseInline) });
    list = undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushPara();
      flushList();
      const body: string[] = [];
      const close = fence[1] as string;
      for (i++; i < lines.length && !(lines[i] ?? '').trim().startsWith(close); i++)
        body.push(lines[i] ?? '');
      blocks.push({ type: 'code', lang: fence[2] ?? '', text: body.join('\n') });
      continue;
    }
    const item = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (item) {
      flushPara();
      const ordered = Boolean(item[2]);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push(item[3] ?? '');
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      blocks.push({ type: 'paragraph', content: [strong(heading[1] ?? '')] });
      continue;
    }
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return blocks;
}

/** `code`, **bold** and [text](url) in trusted Markdown; everything else is plain text. */
export function parseInline(md: string): Inline[] {
  const out: Inline[] = [];
  // Link text and URL exclude brackets and parentheses, so a failed match stops at the next one
  // and matching stays linear on any input.
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^[\]]+)\]\(([^()[\]\s]+)\)/g;
  let last = 0;
  for (let m = re.exec(md); m; m = re.exec(md)) {
    if (m.index > last) out.push(text(md.slice(last, m.index)));
    if (m[1] !== undefined) out.push(code(m[1]));
    else if (m[2] !== undefined) out.push(strong(m[2]));
    else out.push(link(m[3] ?? '', m[4] ?? ''));
    last = m.index + m[0].length;
  }
  if (last < md.length) out.push(text(md.slice(last)));
  return out;
}

/** Plain text of inline content. */
export const plain = (content: readonly Inline[]): string => content.map((c) => c.text).join('');

/**
 * Only `code` spans become code; everything else stays plain text. Safe for text that may quote
 * the page (a finding's own fix): it can't create links or other markup.
 */
export function codeSpansOnly(value: string): Inline[] {
  return value
    .split(/(`[^`\n]+`)/)
    .filter(Boolean)
    .map((part) => (/^`[^`]+`$/.test(part) ? code(part.slice(1, -1)) : text(part)));
}
