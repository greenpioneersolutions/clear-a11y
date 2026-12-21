import * as mcp from './index.js';

describe('@clear-a11y/mcp', () => {
  it('re-exports the server factory and tools from @clear-a11y/mcp-tools', () => {
    expect(typeof mcp.createServer).toBe('function');
    expect(typeof mcp.optionsFromEnv).toBe('function');
    expect(mcp.TOOL_NAMES).toEqual([
      'scan_url',
      'scan_repo',
      'scan_app',
      'keyboard_walk',
      'get_findings',
      'get_report',
      'fix_guidance',
      'fix_context',
      'explain_rule',
      'lookup_wcag',
      'aria_pattern',
      'check_widget',
      'list_rules',
      'retest',
    ]);
  });

  it('re-exports the input safety checks, including the app scan ones', () => {
    for (const check of [
      mcp.checkUrl,
      mcp.checkRepoPath,
      mcp.checkAppId,
      mcp.checkAppPath,
      mcp.checkAppiumUrl,
      mcp.checkDeepLink,
    ])
      expect(typeof check).toBe('function');
    expect(mcp.checkAppId('com.example.shop')).toBe('com.example.shop');
    expect(() => mcp.checkAppId('not an id')).toThrow(mcp.InputError);
  });
});
