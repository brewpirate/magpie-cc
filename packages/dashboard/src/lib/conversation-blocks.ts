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
 * The minimal session-event shape this module walks: a `message.content` that
 * may be a string, an array of blocks, or absent. Typed structurally (not
 * imported from `@/lib/api`) so this leaf module stays free of a cross-module
 * dependency — every concrete `SessionEvent` already satisfies it.
 */
interface SessionEventLike {
  message?: { content?: unknown } | null
}

/**
 * Yields every `tool_use` content block across a list of session events,
 * already narrowed to {@link ToolUseBlock}. Encapsulates the
 * event → `message.content` → array-guard → block → {@link isToolUseBlock}
 * traversal that ToolsCard and GitStatsCard (and the timeline/diagnostics
 * panels) each open-coded identically. The "how you reach a tool_use block
 * from a session event" knowledge belongs in one place so a change to the
 * event shape updates every tally at once; callers keep only their own
 * per-block logic (`block.name` tally, `git commit` regex, etc.).
 *
 * A generator rather than an array so large sessions don't allocate an
 * intermediate list just to be iterated once.
 *
 * @param events - Session events whose content may carry tool_use blocks
 * @yields Each `tool_use` block in document order
 */
export function* toolUseBlocksOf(
  events: readonly SessionEventLike[],
): Generator<ToolUseBlock> {
  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      yield block
    }
  }
}

/**
 * Whether a message's `content` array carries a `tool_result` block flagged
 * `is_error: true`. Reads the loosely-typed JSON defensively so a malformed
 * block is skipped rather than throwing mid-scan.
 *
 * Both timeline builders (the horizontal `Timeline` and the
 * `SessionVerticalTimeline`) inlined a byte-for-byte copy of this scan to
 * decide whether a turn gets an error marker. The "what counts as an errored
 * tool result" knowledge belongs with the rest of the block vocabulary here,
 * so it changes in one place if the error-flag shape shifts.
 *
 * @param content - A message's `content`, of any shape
 * @returns True when any block is an errored `tool_result`
 */
export function contentHasToolError(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  for (const block of content) {
    if (
      typeof block === 'object' &&
      block !== null &&
      (block as { type?: unknown }).type === 'tool_result' &&
      (block as { is_error?: unknown }).is_error === true
    ) {
      return true
    }
  }
  return false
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
