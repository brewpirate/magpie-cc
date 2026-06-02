/**
 * Shared parsers for Anthropic conversation **content blocks** — the
 * loosely-typed `message.content` array that arrives on session events.
 *
 * The session panels (tools, tasks, diagnostics, git-stats, the vertical
 * timeline, the skills card) all walk this same untyped JSON to tally tool
 * calls, count errors, or surface slash-commands. Each used to redeclare the
 * same `tool_use` block shape, the same `is`-guard, and the same
 * `<command-name>` extraction inline; this module is the single home so the
 * block vocabulary changes in one place if Anthropic's event shape shifts.
 *
 * Everything here reads `unknown` defensively (no Zod schema at this boundary)
 * because the content array mixes block types and exporter versions — a
 * malformed block is skipped, never thrown on, mid-walk.
 */

/**
 * The fields of a `tool_use` content block that any session panel reads. This
 * is the superset across all call sites: `name` for usage tallies, `input` for
 * argument inspection (git-stats, tasks), `id` for correlating a call with its
 * later `tool_result` (tasks). Every field but the `type` discriminant is
 * optional because exporters omit what they don't populate.
 */
export interface ToolUseBlock {
  type: 'tool_use'
  id?: string
  name?: string
  input?: Record<string, unknown>
}

/**
 * Narrows one loosely-typed content block to a {@link ToolUseBlock} so callers
 * can safely read its `name` / `input` / `id`. Only the `type` discriminant is
 * checked; the other fields stay optional and are read on demand.
 */
export function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

/**
 * Matches each `<command-name>…</command-name>` chunk Claude Code emits for a
 * slash-command invocation. The `u` flag keeps it Unicode-correct; the `g`
 * flag is required by the {@link String.matchAll} call in
 * {@link extractCommandsFromContent}.
 */
export const COMMAND_NAME_PATTERN = /<command-name>([^<]+)<\/command-name>/gu

/**
 * Collect the user-visible text out of a message's `content`. Content arrives
 * either as a plain string or as an array of typed blocks; this returns the
 * text of every `text` block (or the whole string), skipping `tool_use` /
 * `tool_result` and other non-text blocks. Callers then join it into a title,
 * regex it for slash-commands, or test it — the "is this a text block, what is
 * its text" walk lives here once so all three readers stay in sync.
 */
export function textBlocksOf(content: unknown): string[] {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  const texts: string[] = []
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'text'
    ) {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string') texts.push(text)
    }
  }
  return texts
}

/**
 * Pull every slash-command name out of a message's content. Commands arrive as
 * `<command-name>` tags inside user *text* rather than as `tool_use` blocks,
 * so the server's `Skill`-tool marker stream misses them entirely — the skill
 * lane and skills card walk the conversation directly to backfill them.
 */
export function extractCommandsFromContent(content: unknown): string[] {
  const commandNames: string[] = []
  for (const blockText of textBlocksOf(content)) {
    for (const match of blockText.matchAll(COMMAND_NAME_PATTERN)) {
      commandNames.push(match[1])
    }
  }
  return commandNames
}
