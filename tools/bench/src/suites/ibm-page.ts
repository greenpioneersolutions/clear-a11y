/**
 * Runs in the scanned page, after the IBM Equal Access engine (`ace.js` from the
 * `accessibility-checker-engine` package) was added to it. Playwright serializes the function, so it
 * must not use anything from the module around it.
 */

/** One IBM result that isn't a pass, as the page returns it. */
export interface IbmRawResult {
  ruleId: string;
  reasonId: string;
  /** IBM's first value: VIOLATION, RECOMMENDATION or INFORMATION. */
  level: string;
  /** IBM's second value: FAIL, POTENTIAL or MANUAL. */
  outcome: string;
  /** IBM's path to the element (an XPath, with `#document-fragment` for a shadow root). */
  xpath: string;
  /** A CSS selector for the element (`#id` when unique, otherwise a short path), when it resolved. */
  selector?: string;
  message: string;
  snippet?: string;
  /** The checkpoints of the policy that list the rule, e.g. ["1.4.11"]. */
  checkpoints: string[];
}

export async function runAceInPage(policy: string): Promise<IbmRawResult[]> {
  interface AceResult {
    ruleId: string;
    reasonId?: string | number;
    value: [string, string];
    path?: { dom?: string };
    message?: string;
    snippet?: string;
  }
  interface AceChecker {
    getGuidelines(): Array<{
      id: string;
      checkpoints: Array<{ num: string; rules?: Array<{ id: string }> }>;
    }>;
    check(node: Document, guidelineIds: string[]): Promise<{ results: AceResult[] }>;
  }
  const ace = (globalThis as unknown as { ace?: { Checker: new () => AceChecker } }).ace;
  if (!ace) throw new Error('the IBM Equal Access engine (ace.js) did not load in the page');
  const checker = new ace.Checker();

  // Rule id -> the policy's checkpoints (WCAG success criteria) that list it.
  const checkpoints = new Map<string, string[]>();
  for (const guideline of checker.getGuidelines()) {
    if (guideline.id !== policy) continue;
    for (const cp of guideline.checkpoints) {
      for (const rule of cp.rules ?? []) {
        checkpoints.set(rule.id, [...(checkpoints.get(rule.id) ?? []), cp.num]);
      }
    }
  }

  const isElement = (n: Node | null): n is Element => n !== null && n.nodeType === 1;

  // IBM's path: /html[1]/body[1]/my-field[1]/#document-fragment[1]/input[1], with frames entered
  // through their element (/iframe[1]/html[1]/...). Parsed by hand, one segment at a time.
  const resolve = (xpath: string): Element | null => {
    let node: Node | null = document;
    for (const segment of xpath.split('/')) {
      if (!segment) continue;
      if (!node) return null;
      const open = segment.lastIndexOf('[');
      const rawName = (open < 0 ? segment : segment.slice(0, open)).toLowerCase();
      const name = rawName.slice(rawName.lastIndexOf(':') + 1);
      const index = open < 0 ? 1 : Number.parseInt(segment.slice(open + 1), 10) || 1;
      if (name === '#document-fragment') {
        node = isElement(node) ? node.shadowRoot : null;
        continue;
      }
      const parent: Node | null =
        isElement(node) && 'contentDocument' in node
          ? ((node as HTMLIFrameElement).contentDocument as Node | null)
          : node;
      if (!parent) return null;
      const same = Array.from(parent.childNodes).filter(
        (c): c is Element => isElement(c) && c.localName.toLowerCase() === name,
      );
      node = same[index - 1] ?? null;
    }
    return isElement(node) ? node : null;
  };

  // `#id` when the id is unique in its document or shadow root, otherwise a path of tag names
  // (with :nth-of-type where needed) up to such an id or the top of the root.
  const selectorOf = (el: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur) {
      const root = cur.getRootNode() as Document | ShadowRoot;
      if (cur.id) {
        const byId = `#${CSS.escape(cur.id)}`;
        if (root.querySelectorAll(byId).length === 1) {
          parts.unshift(byId);
          break;
        }
      }
      const tag = cur.localName;
      const parent: Element | null = cur.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const same = Array.from(parent.children).filter((c) => c.localName === tag);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };

  const report = await checker.check(document, [policy]);
  const out: IbmRawResult[] = [];
  for (const r of report.results) {
    const [level, outcome] = r.value;
    if (outcome === 'PASS') continue;
    const xpath = r.path?.dom ?? '';
    const el = xpath ? resolve(xpath) : null;
    out.push({
      ruleId: r.ruleId,
      reasonId: String(r.reasonId ?? ''),
      level,
      outcome,
      xpath,
      ...(el ? { selector: selectorOf(el) } : {}),
      message: r.message ?? '',
      ...(r.snippet ? { snippet: r.snippet } : {}),
      checkpoints: checkpoints.get(r.ruleId) ?? [],
    });
  }
  return out;
}
