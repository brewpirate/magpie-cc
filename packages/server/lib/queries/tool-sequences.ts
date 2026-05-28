/** Number of top tool-to-tool transitions returned, ranked by frequency. */
export const TOP_TOOL_TRANSITIONS = 20

/** Number of top thrashing sessions returned, ranked by cycle count. */
export const TOP_THRASHING_SESSIONS = 20

/**
 * Minimum tool calls in a session before it's considered for thrash detection.
 * Below this an alternation can't reach {@link THRASH_MIN_CYCLES} cycles anyway.
 */
export const THRASH_MIN_TOOLS = 8

/**
 * Minimum A,B,A,B alternations for a tool pair to count as thrashing. Four
 * full cycles (eight calls) is the floor for a confident "stuck in a loop".
 */
export const THRASH_MIN_CYCLES = 4

/** Total tool-call rows below which the result is flagged statistically thin. */
export const TOOLSEQ_LOW_SAMPLE_THRESHOLD = 100

/** One ordered tool→tool transition and how often it occurred across all sessions. */
export interface ToolTransition {
  from: string
  to: string
  count: number
}

/**
 * A session that alternated between two tools for at least
 * {@link THRASH_MIN_CYCLES} cycles — a signal it was stuck in a loop.
 */
export interface ThrashingSession {
  session_id: string
  pair: string
  cycles: number
}

/** Combined output of {@link analyzeToolSequences}: ranked transitions plus thrashing sessions. */
export interface ToolSequenceAnalysis {
  transitions: ToolTransition[]
  thrashingSessions: ThrashingSession[]
}

/**
 * One row fed into {@link analyzeToolSequences} — the per-call shape the DB
 * read produces (ordered by session, then time). Both fields are nullable
 * because malformed / partial rows are tolerated and skipped during analysis.
 */
interface ToolCallRow {
  session_id: string | null
  tool_name: string | null
}

/**
 * Tab joins the (from-tool, to-tool) pair into a single Map key. Tab can't
 * appear in a tool name, so the round-trip split back into the pair is
 * unambiguous.
 */
const TRANSITION_KEY_SEPARATOR = '\t'

/**
 * Derives tool-usage patterns from per-call rows (ordered by session, then
 * time): the most frequent tool-to-tool transitions, and sessions that thrash
 * between two tools. Pure — the route handler does the DB read and owns the
 * `low_sample` flag via {@link TOOLSEQ_LOW_SAMPLE_THRESHOLD}.
 *
 * @param rows - Tool calls ordered by `session_id` then timestamp; null
 *   `session_id`/`tool_name` rows are skipped
 */
export function analyzeToolSequences(
  rows: readonly ToolCallRow[],
): ToolSequenceAnalysis {
  const toolsBySession = new Map<string, string[]>()
  for (const row of rows) {
    if (row.session_id == null || row.tool_name == null) continue
    const existing = toolsBySession.get(row.session_id)
    if (existing) existing.push(row.tool_name)
    else toolsBySession.set(row.session_id, [row.tool_name])
  }

  const transitionCounts = new Map<string, number>()
  for (const tools of toolsBySession.values()) {
    for (let index = 1; index < tools.length; index++) {
      const key = `${tools[index - 1]}${TRANSITION_KEY_SEPARATOR}${tools[index]}`
      transitionCounts.set(key, (transitionCounts.get(key) ?? 0) + 1)
    }
  }

  const transitions = Array.from(transitionCounts.entries())
    .sort(([, firstCount], [, secondCount]) => secondCount - firstCount)
    .slice(0, TOP_TOOL_TRANSITIONS)
    .map(([key, count]) => {
      const [from = '', to = ''] = key.split(TRANSITION_KEY_SEPARATOR)
      return { from, to, count }
    })

  const thrashingSessions: ThrashingSession[] = []
  for (const [sessionId, tools] of toolsBySession) {
    if (tools.length < THRASH_MIN_TOOLS) continue
    const cyclesByPair = new Map<string, number>()
    for (let index = 0; index < tools.length - 1; index++) {
      const toolA = tools[index]
      const toolB = tools[index + 1]
      if (toolA === toolB) continue
      let cycles = 1
      let lookahead = index + 2
      while (
        lookahead + 1 < tools.length &&
        tools[lookahead] === toolA &&
        tools[lookahead + 1] === toolB
      ) {
        cycles++
        lookahead += 2
      }
      if (cycles >= THRASH_MIN_CYCLES) {
        const pair = `${toolA}→${toolB}`
        cyclesByPair.set(pair, Math.max(cyclesByPair.get(pair) ?? 0, cycles))
      }
    }
    for (const [pair, cycles] of cyclesByPair) {
      thrashingSessions.push({ session_id: sessionId, pair, cycles })
    }
  }
  thrashingSessions.sort((first, second) => second.cycles - first.cycles)

  return {
    transitions,
    thrashingSessions: thrashingSessions.slice(0, TOP_THRASHING_SESSIONS),
  }
}
