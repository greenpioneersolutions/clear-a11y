import { parseRobots, robotsAllows, rulesFor } from './robots.js';

const ROBOTS = `
# Example
User-agent: *
Disallow: /admin/
Disallow: /*.pdf$
Allow: /admin/public/

User-agent: Googlebot
User-agent: clear-a11y
Disallow: /drafts
Allow: /drafts/ok$

Sitemap: https://a.test/sitemap-index.xml
sitemap: /relative.xml
`;

describe('parseRobots / robotsAllows', () => {
  const robots = parseRobots(ROBOTS);

  it('reads groups and sitemaps', () => {
    expect(robots.groups).toHaveLength(2);
    expect(robots.groups[1]?.agents).toEqual(['googlebot', 'clear-a11y']);
    expect(robots.sitemaps).toEqual(['https://a.test/sitemap-index.xml', '/relative.xml']);
  });

  it('uses the group naming our agent instead of *', () => {
    expect(rulesFor(robots).map((r) => r.pattern)).toEqual(['/drafts', '/drafts/ok$']);
    expect(robotsAllows(robots, 'https://a.test/admin/')).toBe(true);
    expect(robotsAllows(robots, 'https://a.test/drafts/post-1')).toBe(false);
    expect(robotsAllows(robots, 'https://a.test/drafts/ok')).toBe(true);
    expect(robotsAllows(robots, 'https://a.test/drafts/ok/more')).toBe(false);
  });

  it('applies * groups with longest match, Allow winning ties, and wildcards', () => {
    expect(robotsAllows(robots, 'https://a.test/admin/users', 'otherbot')).toBe(false);
    expect(robotsAllows(robots, 'https://a.test/admin/public/help', 'otherbot')).toBe(true);
    expect(robotsAllows(robots, 'https://a.test/files/guide.pdf', 'otherbot')).toBe(false);
    expect(robotsAllows(robots, 'https://a.test/files/guide.pdf?x', 'otherbot')).toBe(true);
    expect(robotsAllows(robots, 'https://a.test/', 'otherbot')).toBe(true);
    const tie = parseRobots('User-agent: *\nDisallow: /page\nAllow: /page');
    expect(robotsAllows(tie, 'https://a.test/page')).toBe(true);
  });

  it('allows everything for an empty, missing or nonsense robots.txt, and always /robots.txt', () => {
    expect(robotsAllows(parseRobots(''), 'https://a.test/x')).toBe(true);
    expect(robotsAllows(parseRobots('<html>not robots</html>'), 'https://a.test/x')).toBe(true);
    expect(robotsAllows(parseRobots('User-agent: *\nDisallow:'), 'https://a.test/x')).toBe(true);
    const all = parseRobots('User-agent: *\nDisallow: /');
    expect(robotsAllows(all, 'https://a.test/x')).toBe(false);
    expect(robotsAllows(all, 'https://a.test/robots.txt')).toBe(true);
  });
});
