/** The product token Clear A11Y matches in robots.txt `User-agent` lines. */
export const ROBOTS_AGENT = 'clear-a11y';

interface RobotsRule {
  allow: boolean;
  /** The path pattern as written (`/admin/`, `/*.pdf$`). */
  pattern: string;
  regex: RegExp;
}

export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

export interface Robots {
  groups: RobotsGroup[];
  /** `Sitemap:` URLs, as written (absolute). */
  sitemaps: string[];
}

/** robots.txt path pattern -> RegExp: `*` is any run of characters, a trailing `$` anchors. */
function patternRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/**
 * Parses robots.txt (RFC 9309): groups of `User-agent` lines followed by `Allow`/`Disallow`
 * rules, and `Sitemap` lines anywhere. Unknown lines and comments are ignored. Never throws.
 */
export function parseRobots(text: string): Robots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let current: RobotsGroup | undefined;
  let lastWasAgent = false;
  for (const raw of text.slice(0, 500_000).split(/\r?\n|\r/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const value = (m[2] as string).trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if ((key === 'allow' || key === 'disallow') && current) {
      // An empty Disallow allows everything; it adds no rule.
      if (!value) continue;
      const pattern = value.startsWith('/') || value.startsWith('*') ? value : `/${value}`;
      current.rules.push({ allow: key === 'allow', pattern, regex: patternRegex(pattern) });
    }
  }
  return { groups, sitemaps };
}

/**
 * The rules that apply to `agent`: every group naming a product token that `agent` starts with
 * (the longest match wins, merged when several groups name it), else the `*` groups, else none.
 */
export function rulesFor(robots: Robots, agent = ROBOTS_AGENT): RobotsRule[] {
  const a = agent.toLowerCase();
  let best = 0;
  let rules: RobotsRule[] = [];
  for (const g of robots.groups) {
    for (const name of g.agents) {
      if (name === '*' || !a.startsWith(name)) continue;
      if (name.length > best) {
        best = name.length;
        rules = [...g.rules];
      } else if (name.length === best) rules.push(...g.rules);
    }
  }
  if (best) return rules;
  return robots.groups.filter((g) => g.agents.includes('*')).flatMap((g) => g.rules);
}

/**
 * True when robots.txt lets `agent` fetch `url`: the longest matching rule decides, `Allow` wins a
 * tie, and no matching rule means allowed. `/robots.txt` itself is always allowed.
 */
export function robotsAllows(robots: Robots, url: string, agent = ROBOTS_AGENT): boolean {
  let path: string;
  try {
    const u = new URL(url);
    path = `${u.pathname}${u.search}`;
  } catch {
    return false;
  }
  if (path === '/robots.txt') return true;
  let winner: RobotsRule | undefined;
  for (const rule of rulesFor(robots, agent)) {
    if (!rule.regex.test(path)) continue;
    if (
      !winner ||
      rule.pattern.length > winner.pattern.length ||
      (rule.pattern.length === winner.pattern.length && rule.allow && !winner.allow)
    )
      winner = rule;
  }
  return winner ? winner.allow : true;
}
