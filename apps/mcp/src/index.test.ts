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
      'list_rules',
      'retest',
    ]);
  });
});
