/**
 * The parts of an `mcp__<server>__<tool>` wire name. `tool` is the empty
 * string (never null) for a bare `mcp__<server>` with no tool segment.
 */
export interface McpToolName {
  server: string
  tool: string
}

/**
 * Wire-protocol prefix that distinguishes MCP tool names from native
 * Claude Code tool names. Every MCP tool name starts with this; the rest
 * is `<server>__<tool>` (see {@link MCP_SEGMENT_SEPARATOR}).
 */
const MCP_PREFIX = 'mcp__'

/**
 * Separator between server and tool segments inside an MCP wire name.
 * Double underscore was chosen by Anthropic so single-underscore identifiers
 * inside server/tool names survive splitting; that's why this isn't `_` or
 * a character-class regex.
 */
const MCP_SEGMENT_SEPARATOR = '__'

/**
 * Parse an `mcp__<server>__<tool>` wire name into its parts. The first
 * `__`-separated segment after the prefix is the server; everything after is
 * the tool, re-joined with `__` so tool names containing the separator survive.
 * Server names may themselves contain underscores, which is why this splits on
 * the `__` separator rather than a character class.
 *
 * `tool` is the empty string for a bare `mcp__<server>` with no tool segment —
 * callers that require a tool should gate on `parsed.tool`. Returns null for
 * non-MCP names and for a missing server.
 *
 * @param name - Tool name, possibly in `mcp__server__tool` form
 * @returns The `{ server, tool }` parts, or null if `name` isn't an MCP tool
 */
export function splitMcpToolName(name: string): McpToolName | null {
  if (!name.startsWith(MCP_PREFIX)) return null
  const segments = name.slice(MCP_PREFIX.length).split(MCP_SEGMENT_SEPARATOR)
  const server = segments[0] ?? ''
  if (server === '') return null
  const tool = segments.slice(1).join(MCP_SEGMENT_SEPARATOR)
  return { server, tool }
}
