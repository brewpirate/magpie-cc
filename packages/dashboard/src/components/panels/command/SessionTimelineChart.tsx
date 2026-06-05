import { errorMessage } from '@magpie/core'
import { useSessionTimelineLive } from '@/hooks/useQueries'
import type React from 'react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SessionTimeline } from '@/lib/api'
import { fmtTokens } from '@/lib/format'

/** Identifies which timeline segment is currently selected: the lane it lives in (main tool lane, an agent lane, a skill marker, or an error marker) plus its index within that lane's array, so the details pane and highlight can address any clicked event uniformly. */
type SelectedEvent =
  | { kind: 'main'; index: number }
  | { kind: 'agent'; index: number }
  | { kind: 'skill'; index: number }
  | { kind: 'error'; index: number }

/**
 * Bar color per built-in tool name, so each tool reads as a consistent color
 * across the main lane; resolved via {@link toolColor}, which falls back to
 * muted-foreground for tools not listed here. Tool names are a NOMINAL category,
 * so colors come from the `--chart-1..5` categorical ramp (react-patterns.md
 * "Status-color semantic contract"), not the semantic status trio — same-family
 * tools (the Write/Edit/MultiEdit edit family, Glob/Grep search family) share a
 * ramp slot so the family reads as one color. Was hardcoded hex; tokens are
 * theme-aware and contract-compliant.
 */
const TOOL_COLOR: Record<string, string> = {
  Read: 'var(--chart-1)',
  Write: 'var(--chart-4)',
  Edit: 'var(--chart-4)',
  MultiEdit: 'var(--chart-4)',
  Bash: 'var(--chart-3)',
  Glob: 'var(--chart-5)',
  Grep: 'var(--chart-5)',
  TodoWrite: 'var(--muted-foreground)',
}
/** Color for any errored tool-call bar and for error markers, so failures are unmistakable regardless of which tool produced them — `status-red` is the semantic error token ({@link toolColor} returns this whenever a call errored). */
const ERROR_COLOR = 'var(--color-status-red)'
/** Lane background color per known subagent type, so the same agent type reads as the same color across the timeline; NOMINAL → `--chart-1..5` ramp. Resolved via {@link agentColor} with {@link AGENT_DEFAULT} for unmapped types. */
const AGENT_BG: Record<string, string> = {
  Explore: 'var(--chart-3)',
  'general-purpose': 'var(--chart-4)',
  Plan: 'var(--chart-1)',
  Agent: 'var(--chart-5)',
}
/** Fallback lane color for subagents whose type isn't in {@link AGENT_BG}, so every agent lane still gets a stable, distinct-from-tools color. */
const AGENT_DEFAULT = 'var(--muted-foreground)'
/** Marker color for skill-invocation events on the timeline. Skills are a nominal event type, so this uses the `status-lime` categorical accent (not semantic green) to stand out distinctly from tool and agent colors. */
const SKILL_COLOR = 'var(--color-status-lime)'

/** Pixel height of one timeline lane; the chart stacks lanes by this, so it's the single knob for how tall the whole timeline grows with more subagents. */
const LANE_HEIGHT = 22
/** Vertical gap in pixels between stacked lanes, kept separate from {@link LANE_HEIGHT} so spacing can be tuned without resizing the bars. */
const LANE_GAP = 4
/** Pixel width reserved on the left for lane labels; bars start after this, and {@link truncate} clips labels to fit it. */
const LABEL_WIDTH = 180
/** Pixel padding on the right of the plot so the last/longest bar and its end label aren't clipped at the container edge. */
const RIGHT_MARGIN = 60
/** Pixel height reserved at the bottom for the time axis and its tick labels. */
const AXIS_HEIGHT = 24
/** Pixel height of the skill/error marker row that sits above the lanes. */
const MARKER_ROW_HEIGHT = 14

/** Props for {@link SessionTimelineChart} — owns brush state externally and dispatches both agent-click and event-click events for the wrapping page. */
export interface SessionTimelineChartProps {
  sessionId: string
  brushedRange?: { start_ms: number; end_ms: number } | null
  /** Click an agent label/bar — typically opens the SubagentDrawer */
  onSelectAgent?: (agentId: string | null, toolUseId: string) => void
  /** Click any event — fills the details pane */
  onSelectEvent?: (event: TimelineEventDetail) => void
}

/** Payload passed to `onSelectEvent` callbacks — everything the details pane needs to render the clicked event without re-fetching. */
export interface TimelineEventDetail {
  tool_use_id: string
  tool_name: string
  timestamp_ms: number
  duration_ms: number | null
  error: string | null
  lane: 'main' | 'agent' | 'skill' | 'error'
  agent_label?: string
  agent_id?: string | null
}

/** Formats a duration as a compact relative label (ms/s/m/h, single unit) for axis ticks and tooltips, so a span reads as "1.5m" rather than a raw millisecond count. */
function fmtRel(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)}m`
  return `${(ms / 3_600_000).toFixed(1)}h`
}
/** Resolves the lane color for a subagent by its type, falling back to {@link AGENT_DEFAULT} for unrecognised or null types so every agent lane still gets a stable color. */
function agentColor(agentType: string | null): string {
  return AGENT_BG[agentType ?? ''] ?? AGENT_DEFAULT
}
/** Resolves the bar color for a tool-call segment: errors always win ({@link ERROR_COLOR}) so failures are unmistakable, otherwise the per-tool color from {@link TOOL_COLOR} with a slate fallback for unmapped tools. */
function toolColor(toolName: string, hasError: boolean): string {
  if (hasError) return ERROR_COLOR
  return TOOL_COLOR[toolName] ?? 'var(--muted-foreground)'
}

/**
 * Multi-lane timeline of one session's events (main agent, subagents,
 * skills, errors), with brush-to-zoom + click-to-inspect. Drives the
 * left-hand panel of `/sessions/$id_/events`; the details pane on the
 * right hydrates from the `onSelectEvent` callback.
 */
export function SessionTimelineChart({
  sessionId,
  brushedRange,
  onSelectAgent,
  onSelectEvent,
}: SessionTimelineChartProps): React.ReactElement | null {
  const { data, isLoading, isError, error } = useSessionTimelineLive(sessionId)

  const [zoom, setZoom] = useState<1 | 2 | 4>(1)
  const [hideAgents, setHideAgents] = useState(false)
  const [hideSkills, setHideSkills] = useState(false)
  const [hideErrors, setHideErrors] = useState(false)
  const [selected, setSelected] = useState<SelectedEvent | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(960)

  useLayoutEffect(() => {
    if (!containerRef.current) return
    const element = containerRef.current
    const ro = new ResizeObserver(([e]) => {
      if (e) setWidth(e.contentRect.width)
    })
    ro.observe(element)
    return (): void => ro.disconnect()
  }, [])

  if (isLoading) {
    return (
      <div className="py-8 text-center font-mono text-muted-foreground text-xs">
        Loading timeline…
      </div>
    )
  }
  if (isError) {
    return (
      <div className="rounded border border-status-red/30 bg-status-red/5 px-3 py-2 font-mono text-status-red text-xs">
        Failed to load timeline: {errorMessage(error)}
      </div>
    )
  }
  if (!data) return null

  return (
    <SessionTimelineChartInner
      data={data}
      width={width}
      containerRef={containerRef}
      zoom={zoom}
      setZoom={setZoom}
      hideAgents={hideAgents}
      setHideAgents={setHideAgents}
      hideSkills={hideSkills}
      setHideSkills={setHideSkills}
      hideErrors={hideErrors}
      setHideErrors={setHideErrors}
      selected={selected}
      setSelected={setSelected}
      brushedRange={brushedRange ?? null}
      onSelectAgent={onSelectAgent}
      onSelectEvent={onSelectEvent}
    />
  )
}

/** The actual timeline renderer, split out from the live-data wrapper so it can receive already-fetched data plus measured width and the zoom/agent-visibility state it controls. Draws the main tool lane, per-subagent lanes, skill markers and error markers against a shared time axis, wiring clicks back through the parent's select callbacks; kept as one large function because the lane geometry is tightly interdependent. */
function SessionTimelineChartInner({
  data,
  width,
  containerRef,
  zoom,
  setZoom,
  hideAgents,
  setHideAgents,
  hideSkills,
  setHideSkills,
  hideErrors,
  setHideErrors,
  selected,
  setSelected,
  brushedRange,
  onSelectAgent,
  onSelectEvent,
}: {
  data: SessionTimeline
  width: number
  containerRef: React.MutableRefObject<HTMLDivElement | null>
  zoom: 1 | 2 | 4
  setZoom: (z: 1 | 2 | 4) => void
  hideAgents: boolean
  setHideAgents: (next: boolean) => void
  hideSkills: boolean
  setHideSkills: (next: boolean) => void
  hideErrors: boolean
  setHideErrors: (next: boolean) => void
  selected: SelectedEvent | null
  setSelected: (next: SelectedEvent | null) => void
  brushedRange: { start_ms: number; end_ms: number } | null
  onSelectAgent?: (agentId: string | null, toolUseId: string) => void
  onSelectEvent?: (event: TimelineEventDetail) => void
}): React.ReactElement {
  const {
    started_ms,
    duration_ms,
    main_lane,
    agent_lanes,
    skill_markers,
    error_markers,
  } = data
  const plotWidth = Math.max(200, width - LABEL_WIDTH - RIGHT_MARGIN) * zoom

  const tToX = useMemo(() => {
    return (timestampMs: number): number => {
      if (duration_ms <= 0) return 0
      return ((timestampMs - started_ms) / duration_ms) * plotWidth
    }
  }, [started_ms, duration_ms, plotWidth])

  const visibleAgentLanes = hideAgents ? [] : agent_lanes
  const showSkills = !hideSkills && skill_markers.length > 0
  const showErrors = !hideErrors && error_markers.length > 0

  const mainRowY = AXIS_HEIGHT
  const agentRowsStartY = mainRowY + LANE_HEIGHT + LANE_GAP
  const agentRowsHeight = visibleAgentLanes.length * (LANE_HEIGHT + LANE_GAP)
  const skillRowY = agentRowsStartY + agentRowsHeight + LANE_GAP
  const errorRowY = skillRowY + (showSkills ? MARKER_ROW_HEIGHT + LANE_GAP : 0)
  const totalHeight =
    AXIS_HEIGHT +
    LANE_HEIGHT +
    LANE_GAP +
    agentRowsHeight +
    (showSkills ? MARKER_ROW_HEIGHT + LANE_GAP : 0) +
    (showErrors ? MARKER_ROW_HEIGHT + LANE_GAP : 0)

  const ticks = useMemo(() => {
    if (duration_ms <= 0) return []
    const targetTicks = 8
    const rawStride = duration_ms / targetTicks
    const niceStride = niceRound(rawStride)
    const tickMarks: { ms: number; label: string }[] = []
    for (let tickMs = 0; tickMs <= duration_ms; tickMs += niceStride) {
      tickMarks.push({ ms: tickMs, label: fmtRel(tickMs) })
    }
    return tickMarks
  }, [duration_ms])

  const brushOverlay = brushedRange
    ? {
        x1: tToX(brushedRange.start_ms),
        x2: tToX(brushedRange.end_ms),
      }
    : null

  const detailEvent = useMemo<TimelineEventDetail | null>(() => {
    if (!selected) return null
    if (selected.kind === 'main') {
      const event = main_lane[selected.index]
      if (!event) return null
      return { ...event, lane: 'main' }
    }
    if (selected.kind === 'agent') {
      const ag = agent_lanes[selected.index]
      if (!ag) return null
      return {
        tool_use_id: ag.tool_use_id,
        tool_name: 'Agent',
        timestamp_ms: ag.started_ms,
        duration_ms: ag.ended_ms - ag.started_ms,
        error: null,
        lane: 'agent',
        agent_label: ag.label,
        agent_id: ag.agent_id,
      }
    }
    if (selected.kind === 'skill') {
      const skillMarker = skill_markers[selected.index]
      if (!skillMarker) return null
      return {
        tool_use_id: skillMarker.tool_use_id,
        tool_name: 'Skill',
        timestamp_ms: skillMarker.timestamp_ms,
        duration_ms: null,
        error: null,
        lane: 'skill',
      }
    }
    const errorMarker = error_markers[selected.index]
    if (!errorMarker) return null
    return {
      tool_use_id: errorMarker.tool_use_id,
      tool_name: errorMarker.tool_name,
      timestamp_ms: errorMarker.timestamp_ms,
      duration_ms: null,
      error: errorMarker.message,
      lane: 'error',
    }
  }, [selected, main_lane, agent_lanes, skill_markers, error_markers])

  function handleSvgClick(e: React.MouseEvent<SVGSVGElement>): void {
    const element = (e.target as Element).closest<Element>('[data-action]')
    if (!element) return
    const action = element.getAttribute('data-action')
    if (action === 'selectEvent') {
      const kind = element.getAttribute('data-kind') as SelectedEvent['kind']
      const index = Number(element.getAttribute('data-index'))
      selectAndNotify({ kind, index })
    } else if (action === 'selectAgent') {
      const agentId = element.getAttribute('data-agent-id') ?? null
      const toolId = element.getAttribute('data-tool-id') ?? ''
      onSelectAgent?.(agentId, toolId)
    }
  }

  function selectAndNotify(event: SelectedEvent): void {
    setSelected(event)
    if (!onSelectEvent) return
    if (event.kind === 'main') {
      const mainEvent = main_lane[event.index]
      if (mainEvent) onSelectEvent({ ...mainEvent, lane: 'main' })
    } else if (event.kind === 'agent') {
      const agentLane = agent_lanes[event.index]
      if (agentLane)
        onSelectEvent({
          tool_use_id: agentLane.tool_use_id,
          tool_name: 'Agent',
          timestamp_ms: agentLane.started_ms,
          duration_ms: agentLane.ended_ms - agentLane.started_ms,
          error: null,
          lane: 'agent',
          agent_label: agentLane.label,
          agent_id: agentLane.agent_id,
        })
    } else if (event.kind === 'skill') {
      const skillMarker = skill_markers[event.index]
      if (skillMarker)
        onSelectEvent({
          tool_use_id: skillMarker.tool_use_id,
          tool_name: 'Skill',
          timestamp_ms: skillMarker.timestamp_ms,
          duration_ms: null,
          error: null,
          lane: 'skill',
          agent_label: skillMarker.skill_name ?? undefined,
        })
    } else {
      const errorMarker = error_markers[event.index]
      if (errorMarker)
        onSelectEvent({
          tool_use_id: errorMarker.tool_use_id,
          tool_name: errorMarker.tool_name,
          timestamp_ms: errorMarker.timestamp_ms,
          duration_ms: null,
          error: errorMarker.message,
          lane: 'error',
        })
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
        <span className="text-muted-foreground">Lanes</span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">
          {main_lane.length} main · {agent_lanes.length} agents ·{' '}
          {skill_markers.length} skills · {error_markers.length} errors
        </span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">{fmtRel(duration_ms)}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={(): void => setHideAgents(!hideAgents)}
            className={`rounded border px-1.5 py-0.5 ${hideAgents ? 'border-border text-muted-foreground' : 'border-primary/40 text-primary'}`}
          >
            agents
          </button>
          <button
            type="button"
            onClick={(): void => setHideSkills(!hideSkills)}
            className={`rounded border px-1.5 py-0.5 ${hideSkills ? 'border-border text-muted-foreground' : 'border-status-green/40 text-status-green'}`}
          >
            skills
          </button>
          <button
            type="button"
            onClick={(): void => setHideErrors(!hideErrors)}
            className={`rounded border px-1.5 py-0.5 ${hideErrors ? 'border-border text-muted-foreground' : 'border-status-red/40 text-status-red'}`}
          >
            errors
          </button>
          <span className="mx-1 text-muted-foreground">·</span>
          {([1, 2, 4] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={(): void => setZoom(z)}
              className={`rounded border px-1.5 py-0.5 ${zoom === z ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
            >
              {z}x
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative max-h-half-viewport overflow-x-auto overflow-y-auto rounded-lg border border-border bg-card"
      >
        <svg
          aria-hidden="true"
          width={LABEL_WIDTH + plotWidth + RIGHT_MARGIN}
          height={totalHeight}
          className="block"
          onClick={handleSvgClick}
        >
          {/* Time axis */}
          <g transform={`translate(${LABEL_WIDTH}, 0)`}>
            <line
              x1={0}
              x2={plotWidth}
              y1={AXIS_HEIGHT - 1}
              y2={AXIS_HEIGHT - 1}
              stroke="currentColor"
              className="text-border"
            />
            {ticks.map((tick) => (
              <g
                key={tick.ms}
                transform={`translate(${tToX(started_ms + tick.ms)}, 0)`}
              >
                <line
                  x1={0}
                  x2={0}
                  y1={AXIS_HEIGHT - 6}
                  y2={AXIS_HEIGHT - 1}
                  stroke="currentColor"
                  className="text-border"
                />
                <text
                  x={3}
                  y={AXIS_HEIGHT - 8}
                  className="fill-muted-foreground font-mono"
                  fontSize="10"
                >
                  {tick.label}
                </text>
              </g>
            ))}
            {/* brushed window highlight */}
            {brushOverlay && (
              <rect
                x={brushOverlay.x1}
                y={AXIS_HEIGHT}
                width={Math.max(2, brushOverlay.x2 - brushOverlay.x1)}
                height={totalHeight - AXIS_HEIGHT}
                fill="currentColor"
                className="text-primary/10"
                pointerEvents="none"
              />
            )}
          </g>

          {/* Main lane label */}
          <text
            x={8}
            y={mainRowY + LANE_HEIGHT * 0.7}
            className="fill-muted-foreground font-mono"
            fontSize="11"
          >
            Main
          </text>
          {/* Main lane bars */}
          <g transform={`translate(${LABEL_WIDTH}, ${mainRowY})`}>
            <rect
              x={0}
              y={0}
              width={plotWidth}
              height={LANE_HEIGHT}
              fill="currentColor"
              className="text-bg/40"
            />
            {main_lane.map((event, i) => {
              const xPx = tToX(event.timestamp_ms)
              const barWidth =
                event.duration_ms != null
                  ? Math.max(3, (event.duration_ms / duration_ms) * plotWidth)
                  : 3
              const isSel = selected?.kind === 'main' && selected.index === i
              return (
                <rect
                  key={event.tool_use_id}
                  data-action="selectEvent"
                  data-kind="main"
                  data-index={i}
                  x={xPx}
                  y={3}
                  width={barWidth}
                  height={LANE_HEIGHT - 6}
                  fill={toolColor(event.tool_name, Boolean(event.error))}
                  opacity={isSel ? 1 : 0.85}
                  stroke={isSel ? 'var(--foreground)' : 'none'}
                  strokeWidth={1}
                  className="cursor-pointer"
                >
                  <title>{`${event.tool_name} · ${fmtRel(event.duration_ms ?? 0)}${event.error ? ' · ERROR' : ''}`}</title>
                </rect>
              )
            })}
          </g>

          {/* Agent lanes */}
          {visibleAgentLanes.map((agentLane, i) => {
            const yPx = agentRowsStartY + i * (LANE_HEIGHT + LANE_GAP)
            const xPx = tToX(agentLane.started_ms)
            const barWidth = Math.max(3, tToX(agentLane.ended_ms) - xPx)
            const isSel = selected?.kind === 'agent' && selected.index === i
            return (
              <g key={agentLane.tool_use_id}>
                <text
                  data-action="selectAgent"
                  data-agent-id={agentLane.agent_id ?? ''}
                  data-tool-id={agentLane.tool_use_id}
                  x={LABEL_WIDTH - 6}
                  y={yPx + LANE_HEIGHT * 0.7}
                  textAnchor="end"
                  className="cursor-pointer fill-muted-foreground font-mono hover:fill-primary"
                  fontSize="10"
                >
                  {truncate(agentLane.label, 24)}
                </text>
                <g transform={`translate(${LABEL_WIDTH}, ${yPx})`}>
                  <rect
                    x={0}
                    y={0}
                    width={plotWidth}
                    height={LANE_HEIGHT}
                    fill="currentColor"
                    className="text-bg/40"
                  />
                  <rect
                    data-action="selectEvent"
                    data-kind="agent"
                    data-index={i}
                    x={xPx}
                    y={3}
                    width={barWidth}
                    height={LANE_HEIGHT - 6}
                    rx={2}
                    fill={agentColor(agentLane.agent_type)}
                    opacity={isSel ? 1 : 0.85}
                    stroke={isSel ? 'var(--foreground)' : 'none'}
                    strokeWidth={1}
                    className="cursor-pointer"
                  >
                    <title>{`${agentLane.agent_type ?? 'agent'} · ${agentLane.label} · ${fmtRel(agentLane.ended_ms - agentLane.started_ms)} · ${fmtTokens(agentLane.token_cost)} tokens`}</title>
                  </rect>
                  <text
                    x={xPx + 4}
                    y={LANE_HEIGHT * 0.7}
                    className="pointer-events-none fill-text font-mono"
                    fontSize="9"
                  >
                    {fmtTokens(agentLane.token_cost)}
                  </text>
                </g>
              </g>
            )
          })}

          {/* Skills row */}
          {showSkills && (
            <g>
              <text
                x={8}
                y={skillRowY + MARKER_ROW_HEIGHT * 0.8}
                className="fill-muted-foreground font-mono"
                fontSize="10"
              >
                Skills
              </text>
              <g transform={`translate(${LABEL_WIDTH}, ${skillRowY})`}>
                {skill_markers.map((skillMarker, i) => {
                  const xPx = tToX(skillMarker.timestamp_ms)
                  const isSel =
                    selected?.kind === 'skill' && selected.index === i
                  return (
                    <polygon
                      key={skillMarker.tool_use_id}
                      data-action="selectEvent"
                      data-kind="skill"
                      data-index={i}
                      points={`${xPx},${MARKER_ROW_HEIGHT - 2} ${xPx - 4},2 ${xPx + 4},2`}
                      fill={SKILL_COLOR}
                      opacity={isSel ? 1 : 0.85}
                      stroke={isSel ? 'var(--foreground)' : 'none'}
                      className="cursor-pointer"
                    >
                      <title>
                        {skillMarker.skill_name
                          ? `Skill · ${skillMarker.skill_name}`
                          : 'Skill'}
                      </title>
                    </polygon>
                  )
                })}
              </g>
            </g>
          )}

          {/* Errors row */}
          {showErrors && (
            <g>
              <text
                x={8}
                y={errorRowY + MARKER_ROW_HEIGHT * 0.8}
                className="fill-status-red font-mono"
                fontSize="10"
              >
                Errors
              </text>
              <g transform={`translate(${LABEL_WIDTH}, ${errorRowY})`}>
                {error_markers.map((errorMarker, i) => {
                  const xPx = tToX(errorMarker.timestamp_ms)
                  const isSel =
                    selected?.kind === 'error' && selected.index === i
                  return (
                    <g
                      key={errorMarker.tool_use_id}
                      data-action="selectEvent"
                      data-kind="error"
                      data-index={i}
                      className="cursor-pointer"
                    >
                      <line
                        x1={xPx - 4}
                        y1={2}
                        x2={xPx + 4}
                        y2={MARKER_ROW_HEIGHT - 2}
                        stroke={ERROR_COLOR}
                        strokeWidth={isSel ? 2.5 : 1.75}
                      />
                      <line
                        x1={xPx - 4}
                        y1={MARKER_ROW_HEIGHT - 2}
                        x2={xPx + 4}
                        y2={2}
                        stroke={ERROR_COLOR}
                        strokeWidth={isSel ? 2.5 : 1.75}
                      />
                      <title>{`${errorMarker.tool_name} · ${errorMarker.message.slice(0, 120)}`}</title>
                    </g>
                  )
                })}
              </g>
            </g>
          )}
        </svg>
      </div>

      {/* Selected event details */}
      {detailEvent && (
        <div className="rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs">
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="kicker">{detailEvent.lane}</span>
              <span className="text-foreground">{detailEvent.tool_name}</span>
              {detailEvent.agent_label && (
                <span className="text-muted-foreground">
                  · {detailEvent.agent_label}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={(): void => setSelected(null)}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Clear selection"
            >
              ✕
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-muted-foreground sm:grid-cols-4">
            <div>
              <span className="text-muted-foreground">at</span>{' '}
              {fmtRel(detailEvent.timestamp_ms - started_ms)}
            </div>
            <div>
              <span className="text-muted-foreground">duration</span>{' '}
              {detailEvent.duration_ms != null
                ? fmtRel(detailEvent.duration_ms)
                : '—'}
            </div>
            <div className="truncate">
              <span className="text-muted-foreground">tool_use_id</span>{' '}
              {detailEvent.tool_use_id.slice(0, 14)}…
            </div>
            {detailEvent.agent_id && (
              <div className="truncate">
                <span className="text-muted-foreground">agent_id</span>{' '}
                {detailEvent.agent_id.slice(0, 14)}…
              </div>
            )}
          </div>
          {detailEvent.error && (
            <div className="mt-1 whitespace-pre-wrap break-words text-status-red">
              {detailEvent.error}
            </div>
          )}
          {detailEvent.lane === 'agent' && detailEvent.agent_id && (
            <button
              type="button"
              onClick={(): void =>
                onSelectAgent?.(
                  detailEvent.agent_id ?? null,
                  detailEvent.tool_use_id,
                )
              }
              className="mt-2 text-primary hover:underline"
            >
              ↗ Open subagent drawer
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Clips an over-long label to fit a lane's fixed label column, appending an ellipsis, so long tool/agent names don't overflow into the chart area. */
function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text
}

/** Snaps a raw millisecond interval up to the nearest "human" time stride (1s, 5s, 1m, …) so the timeline's axis ticks land on round durations instead of arbitrary values like 7.3s. */
function niceRound(ms: number): number {
  // Round to a sensible time stride so axis ticks are readable.
  const candidates = [
    1000,
    5000,
    10_000,
    15_000,
    30_000,
    60_000,
    2 * 60_000,
    5 * 60_000,
    10 * 60_000,
    15 * 60_000,
    30 * 60_000,
    60 * 60_000,
    2 * 60 * 60_000,
    6 * 60 * 60_000,
    12 * 60 * 60_000,
    24 * 60 * 60_000,
  ]
  for (const candidate of candidates) if (candidate >= ms) return candidate
  return candidates[candidates.length - 1] ?? 60_000
}
