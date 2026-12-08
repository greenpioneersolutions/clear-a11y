import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Clear A11Y runs from a clone of the repo. The root .mcp.json registers the locally built server
// for Claude Code and GitHub Copilot, so it must keep pointing at the file the build writes.
const appRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

interface StdioEntry {
  type?: string;
  command: string;
  args: string[];
}

const mcpJson = JSON.parse(readFileSync(`${repoRoot}.mcp.json`, 'utf-8')) as {
  mcpServers: Record<string, StdioEntry>;
};
const pkg = JSON.parse(readFileSync(`${appRoot}package.json`, 'utf-8')) as {
  bin: Record<string, string>;
};

describe('the repo .mcp.json', () => {
  const entry = mcpJson.mcpServers['clear-a11y'];

  it('registers clear-a11y as a stdio server started with node', () => {
    expect(entry).toBeDefined();
    expect(entry?.type).toBe('stdio');
    expect(entry?.command).toBe('node');
  });

  it('points at the entry point this package builds', () => {
    const bin = Object.values(pkg.bin)[0] ?? '';
    const built = new URL(bin, `file://${appRoot}`).pathname;
    const registered = new URL(entry?.args[0] ?? '', `file://${repoRoot}`).pathname;
    expect(registered).toBe(built);
  });
});
