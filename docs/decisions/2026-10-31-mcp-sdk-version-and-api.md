<!-- From slice S13 (mcp) -->

## 2026-10-31: MCP SDK version and API

- **Decision:** `@modelcontextprotocol/sdk` `^1.32.2` (latest stable on the registry, added to the pnpm catalog), with `McpServer.registerTool` / `registerResource` and `StdioServerTransport`. Input schemas are zod v4 raw shapes (the SDK turns them into JSON Schema); every tool also declares an `outputSchema` and returns `structuredContent` plus a short human-readable text block.
- **Why:** 1.32 supports zod v4 (our catalog version) and output schemas, and validates arguments for us: invalid input comes back as an `isError` tool result the agent can read, not a protocol error. The text block is compact prose (not a JSON dump of `structuredContent`) so clients that show both don't pay twice for the same tokens.
- **Alternatives:** The low-level `Server` class with hand-written JSON Schemas (more code, schemas drift from validation); no output schemas (clients lose typed results). Output schemas use loose objects for findings so new Finding fields don't break clients that validate strictly.
