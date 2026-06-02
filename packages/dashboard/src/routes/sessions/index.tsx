import type { Session } from '@magpie/core'
import type { StandardRange } from '@/lib/schemas'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  deriveSessionStatus,
  lastActiveAt,
  SessionListCard,
  type SessionStatus,
} from '@/components/panels/sessions/SessionListCard'
import { AccountFilterSelect } from '@/components/layout/AccountFilterSelect'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import {
  useAccounts,
  useLiveSessions,
  useSessions,
  useTags,
} from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { shortId, splitCwd } from '@/lib/format'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'

/** The time window the sessions list filters to. */
type Range = StandardRange
/** Lifecycle filter applied to the sessions list via the status segmented control. */
type StatusFilter = 'all' | 'active' | 'completed' | 'errored'
/** Whether the list is flat (`'none'`) or grouped into per-tag sections (`'tag'`). */
type GroupMode = 'none' | 'tag'
/** Ordering of the sessions list: most-recently-active or creation order. */
type SortMode = 'active' | 'created'

/** Range presets the `/sessions` search param accepts; anything else falls back
 *  to the persisted range or {@link DEFAULT_SESSION_RANGE}. */
const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']
/** Status filter values the search param accepts; anything else is dropped. */
const VALID_STATUS: StatusFilter[] = ['all', 'active', 'completed', 'errored']
/** Group-mode values the search param accepts; anything else is dropped. */
const VALID_GROUP: GroupMode[] = ['none', 'tag']
/** Sort-mode values the search param accepts; anything else is dropped. */
const VALID_SORT: SortMode[] = ['active', 'created']
/** Page-size options offered in the limit picker; the search param is only
 *  honoured when it matches one of these. */
const VALID_LIMITS = [5, 25, 50, 100] as const
/** Page size used when the `limit` search param is absent or invalid. */
const DEFAULT_LIMIT = 50
/** Sort order used when the `sort` search param is absent or invalid. */
const DEFAULT_SORT: SortMode = 'active'
/** Synthetic bucket key for sessions with no tags when grouping by tag, kept
 *  distinct from any real tag slug. */
const UNTAGGED_KEY = '__untagged__'

/**
 * Default time window for the `/sessions` route. Exported so tag links in the
 * sidebar and `/tags` page can navigate here with a valid `range` search
 * param without each call site hardcoding the literal.
 */
export const DEFAULT_SESSION_RANGE = '7d' as const

/**
 * Search params for `/sessions`. Only `range` and `tag` are required so
 * external `<Link to="/sessions" search={…}>` callers (sidebar tag links,
 * tags-page chips, command palette) don't need to know about the page-local
 * filters added later. Defaults are applied in the component via destructuring.
 */
interface SessionsSearch {
  range: Range
  tag: string
  status?: StatusFilter
  project?: string
  group?: GroupMode
  sort?: SortMode
  limit?: number
  /**
   * Account-facet filter (issue #306, Phase 4). When set, the list is
   * scoped to sessions whose attributed account matches this id. Absent
   * means "all accounts" — explicitly distinct from a wildcard sentinel
   * so external `<Link>` callers don't have to know about the filter.
   */
  account?: string
}

export const Route = createFileRoute('/sessions/')({
  validateSearch: (search: Record<string, unknown>): SessionsSearch => {
    const normalizedSearch: SessionsSearch = {
      range: VALID_RANGES.includes(search.range as Range)
        ? (search.range as Range)
        : (getPersistedRange(VALID_RANGES) ?? DEFAULT_SESSION_RANGE),
      // Comma-separated tag slugs. Multiple selected slugs use AND semantics
      // server-side (issue #113); kept as a single string in the URL so it
      // round-trips cleanly through TanStack Router's search serialiser.
      tag: typeof search.tag === 'string' ? search.tag : '',
    }
    if (VALID_STATUS.includes(search.status as StatusFilter)) {
      normalizedSearch.status = search.status as StatusFilter
    }
    if (typeof search.project === 'string' && search.project.length > 0) {
      normalizedSearch.project = search.project
    }
    if (VALID_GROUP.includes(search.group as GroupMode)) {
      normalizedSearch.group = search.group as GroupMode
    }
    if (VALID_SORT.includes(search.sort as SortMode)) {
      normalizedSearch.sort = search.sort as SortMode
    }
    if (
      typeof search.limit === 'number' &&
      (VALID_LIMITS as readonly number[]).includes(search.limit)
    ) {
      normalizedSearch.limit = search.limit
    }
    if (typeof search.account === 'string' && search.account.length > 0) {
      normalizedSearch.account = search.account
    }
    return normalizedSearch
  },
  component: SessionsListPage,
})

/** Props for {@link StatusSegmented}; `counts` supplies the per-status badge
 *  numbers shown alongside each segment label. */
interface StatusSegmentedProps {
  value: StatusFilter
  onChange: (next: StatusFilter) => void
  counts: Record<StatusFilter, number>
}

/**
 * Segmented toggle for the session status filter (All / Active / Completed /
 * Errors), each segment annotated with its live count. The primary lifecycle
 * filter control above the sessions list.
 */
function StatusSegmented({
  value,
  onChange,
  counts,
}: StatusSegmentedProps): React.ReactElement {
  const labels: Record<StatusFilter, string> = {
    all: 'All',
    active: 'Active',
    completed: 'Completed',
    errored: 'Errors',
  }
  return (
    <div className="inline-flex overflow-hidden rounded-lg border border-border bg-background">
      {VALID_STATUS.map((option) => {
        const isActive = option === value
        const count = counts[option]
        return (
          <button
            type="button"
            key={option}
            onClick={(): void => onChange(option)}
            className={mergeClassNames(
              'flex items-center gap-1.5 px-3 py-1 font-mono text-xs transition-colors',
              isActive
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span>{labels[option]}</span>
            {count > 0 && (
              <span
                className={mergeClassNames(
                  'rounded-full px-1 text-[10px]',
                  option === 'active' && 'text-status-green',
                  option === 'errored' && 'text-status-red',
                  option !== 'active' &&
                    option !== 'errored' &&
                    'text-muted-foreground',
                )}
              >
                {count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** One entry in the project filter dropdown: the cwd value, its display name,
 *  and how many sessions in the current list belong to it. */
interface ProjectOption {
  value: string
  label: string
  count: number
}

/**
 * Builds the project filter options from the loaded sessions by bucketing on
 * `cwd` and counting, sorted most-active-first. Derives the dropdown contents
 * from whatever sessions are in view rather than a separate projects fetch.
 */
function deriveProjectOptions(
  sessions: readonly Session[],
): readonly ProjectOption[] {
  const buckets = new Map<string, number>()
  for (const session of sessions) {
    if (session.cwd != null) {
      buckets.set(session.cwd, (buckets.get(session.cwd) ?? 0) + 1)
    }
  }
  const entries: ProjectOption[] = []
  for (const [cwd, count] of buckets) {
    entries.push({ value: cwd, label: splitCwd(cwd).name, count })
  }
  entries.sort((first, second) => second.count - first.count)
  return entries
}

/** A tag bucket for grouped display: the tag slug (or {@link UNTAGGED_KEY}),
 *  its human label, and the sessions that carry it. */
interface TagGroup {
  key: string
  label: string
  sessions: Session[]
}

/**
 * Groups sessions into per-tag buckets for the grouped list view, ordered by
 * bucket size with an "Untagged" bucket appended last. A session with multiple
 * tags appears in each of its tags' buckets.
 */
function groupSessionsByTag(sessions: readonly Session[]): readonly TagGroup[] {
  const buckets = new Map<string, TagGroup>()
  const untagged: TagGroup = {
    key: UNTAGGED_KEY,
    label: 'Untagged',
    sessions: [],
  }
  for (const session of sessions) {
    if (session.tags.length === 0) {
      untagged.sessions.push(session)
      continue
    }
    for (const tag of session.tags) {
      const existing = buckets.get(tag.slug)
      if (existing) {
        existing.sessions.push(session)
      } else {
        buckets.set(tag.slug, {
          key: tag.slug,
          label: tag.name,
          sessions: [session],
        })
      }
    }
  }
  const groups = Array.from(buckets.values())
  groups.sort((first, second) => second.sessions.length - first.sessions.length)
  if (untagged.sessions.length > 0) groups.push(untagged)
  return groups
}

/**
 * Renders the `/sessions` index screen: the master list of sessions with the
 * range, status, project, tag, group, and sort filters driving it (all
 * round-tripped through the URL search params). The main entry point for
 * browsing sessions and drilling into a session detail page.
 */
function SessionsListPage(): React.ReactElement {
  const {
    range,
    tag,
    status = 'all',
    project = '',
    group = 'none',
    sort = DEFAULT_SORT,
    limit = DEFAULT_LIMIT,
    account,
  } = Route.useSearch()
  const navigate = useNavigate({ from: '/sessions/' })

  // Mirror the active range into shared persistence so other pages stay
  // in sync.
  useEffect(() => {
    setPersistedRange(range)
  }, [range])

  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const activeTagSlugs = useMemo(
    () =>
      tag
        .split(',')
        .map((slug) => slug.trim())
        .filter((slug) => slug.length > 0),
    [tag],
  )
  const { data: tagsData } = useTags()
  const allTags = tagsData?.tags ?? []

  // Reset page when filters change (derived state during render).
  const filtersKey = `${range}|${tag}|${status}|${project}|${limit}|${account ?? ''}`
  const prevFiltersRef = useRef(filtersKey)
  if (prevFiltersRef.current !== filtersKey) {
    prevFiltersRef.current = filtersKey
    setPage(1)
  }

  // Errored is the only status the server can pre-filter — Active/Completed
  // need per-row classification, which depends on the live-sessions endpoint.
  // Send `has_errors=true` only for `status === 'errored'`.
  const params = useMemo<Record<string, string>>(() => {
    const next: Record<string, string> = {
      range,
      page: String(page),
      limit: String(limit),
    }
    if (status === 'errored') next.has_errors = 'true'
    if (activeTagSlugs.length > 0) next.tag = activeTagSlugs.join(',')
    if (account !== undefined) next.account_id = account
    return next
  }, [range, status, page, limit, activeTagSlugs, account])

  const { data, isLoading } = useSessions(params)
  const { data: liveData } = useLiveSessions()
  const { data: accountsData } = useAccounts()
  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0

  // Build the account-id → human-label map once per accounts payload so each
  // row doesn't re-traverse the array. Identifier is the user-chosen short
  // label (the catalog enforces non-empty); username is the fallback.
  const accountLabelById = useMemo(() => {
    const map = new Map<string, string>()
    for (const account of accountsData?.accounts ?? []) {
      map.set(account.id, account.identifier || account.username || account.id)
    }
    return map
  }, [accountsData])

  const liveIds = useMemo(
    () =>
      new Set<string>(
        (liveData?.sessions ?? []).map((session) => session.session_id),
      ),
    [liveData],
  )

  const statusOfSession = useMemo(() => {
    const map = new Map<string, SessionStatus>()
    for (const session of sessions) {
      map.set(session.session_id, deriveSessionStatus({ session, liveIds }))
    }
    return map
  }, [sessions, liveIds])

  // Page-scoped counts. Server gives us a paginated window, so these reflect
  // the current page, not the database. Cheap to compute, useful for the
  // segmented control even if not globally accurate.
  const statusCounts = useMemo<Record<StatusFilter, number>>(() => {
    const counts: Record<StatusFilter, number> = {
      all: sessions.length,
      active: 0,
      completed: 0,
      errored: 0,
    }
    for (const session of sessions) {
      const sessionStatus =
        statusOfSession.get(session.session_id) ?? 'completed'
      if (sessionStatus === 'active') counts.active += 1
      else if (sessionStatus === 'errored') counts.errored += 1
      else if (sessionStatus === 'completed') counts.completed += 1
    }
    return counts
  }, [sessions, statusOfSession])

  const projectOptions = useMemo(
    () => deriveProjectOptions(sessions),
    [sessions],
  )

  const filtered = useMemo<readonly Session[]>(() => {
    const query = search.trim().toLowerCase()
    const matched = sessions.filter((session) => {
      if (project !== '' && session.cwd !== project) return false
      if (status === 'active' || status === 'completed') {
        const sessionStatus =
          statusOfSession.get(session.session_id) ?? 'completed'
        if (sessionStatus !== status) return false
      }
      if (query.length === 0) return true
      const title =
        session.user_title ??
        session.title ??
        `session:${shortId(session.session_id)}`
      return (
        title.toLowerCase().includes(query) ||
        (session.cwd ?? '').toLowerCase().includes(query) ||
        session.session_id.toLowerCase().includes(query) ||
        session.tags.some((sessionTag) => sessionTag.slug.includes(query))
      )
    })
    // Sort client-side on the current page. Server returns `started_at DESC`
    // already, so 'created' is a no-op; 'active' (default) reorders so live
    // sessions float above stale ones with later start times.
    if (sort === 'active') {
      const scored = matched.map((session) => ({
        session,
        score: lastActiveAt({ session, liveIds }),
      }))
      scored.sort((first, second) => second.score - first.score)
      return scored.map((scoredSession) => scoredSession.session)
    }
    return matched
  }, [sessions, search, project, status, statusOfSession, sort, liveIds])

  const totalPages = Math.max(1, Math.ceil(total / limit))

  const setSearchParam = <K extends 'status' | 'project' | 'group' | 'sort'>(
    key: K,
    value: K extends 'status'
      ? StatusFilter
      : K extends 'group'
        ? GroupMode
        : K extends 'sort'
          ? SortMode
          : string,
  ): void => {
    navigate({
      search: (prev: SessionsSearch) => ({ ...prev, [key]: value }),
    }).catch(() => {})
  }

  const setLimit = (next: number): void => {
    navigate({
      search: (prev: SessionsSearch) => ({ ...prev, limit: next }),
    }).catch(() => {})
  }

  // Account-facet setter (issue #306, Phase 4). `undefined` removes the
  // filter entirely so the URL stays clean when the operator picks "all
  // accounts" — the search-param schema treats absence as the default.
  const setAccountFilter = (nextAccountId: string | undefined): void => {
    navigate({
      search: (prev: SessionsSearch) => ({
        ...prev,
        account: nextAccountId,
      }),
    }).catch(() => {})
  }

  const setTagFilter = (slugs: string[]): void => {
    navigate({
      search: (prev: SessionsSearch) => ({ ...prev, tag: slugs.join(',') }),
    }).catch(() => {})
  }
  const toggleTag = (slug: string): void => {
    if (activeTagSlugs.includes(slug)) {
      setTagFilter(activeTagSlugs.filter((existing) => existing !== slug))
    } else {
      setTagFilter([...activeTagSlugs, slug])
    }
  }
  const clearTags = (): void => setTagFilter([])

  function renderCard(session: Session): React.ReactNode {
    const accountLabel = session.account_id
      ? (accountLabelById.get(session.account_id) ?? session.account_id)
      : null
    return (
      <SessionListCard
        key={session.session_id}
        session={session}
        status={statusOfSession.get(session.session_id) ?? 'completed'}
        activeTagSlugs={activeTagSlugs}
        onToggleTag={toggleTag}
        accountLabel={accountLabel}
      />
    )
  }

  let listBody: React.ReactNode
  if (isLoading) {
    listBody = <SkeletonCard />
  } else if (filtered.length === 0) {
    listBody = <EmptyState message="No sessions match these filters" />
  } else if (group === 'tag') {
    const groups = groupSessionsByTag(filtered)
    listBody = (
      <div className="space-y-4">
        {groups.map((tagGroup) => (
          <TagGroupSection
            key={tagGroup.key}
            label={tagGroup.label}
            count={tagGroup.sessions.length}
          >
            <div className="space-y-2">
              {tagGroup.sessions.map((session) => renderCard(session))}
            </div>
          </TagGroupSection>
        ))}
      </div>
    )
  } else {
    listBody = (
      <div className="space-y-2">
        {filtered.map((session) => renderCard(session))}
      </div>
    )
  }

  const visibilityNote = useMemo(() => {
    if (filtered.length === sessions.length) return null
    return `${filtered.length} of ${sessions.length} on page match filters`
  }, [filtered, sessions])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-mono text-foreground text-lg">Sessions</h1>
        <span className="font-mono text-muted-foreground text-xs">
          {total.toLocaleString()} total
        </span>
      </div>

      <WindowControlBar
        value={{ range }}
        onChange={(next: TokensQuery): void => {
          if ('range' in next) {
            navigate({
              search: (prev: SessionsSearch) => ({
                ...prev,
                range: next.range,
              }),
            }).catch(() => {})
          }
        }}
        showCwd={false}
        showCustom={false}
      />

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusSegmented
            value={status}
            onChange={(next: StatusFilter): void =>
              setSearchParam('status', next)
            }
            counts={statusCounts}
          />

          <AccountFilterSelect value={account} onChange={setAccountFilter} />

          {projectOptions.length > 0 && (
            <Select
              value={project === '' ? '__all__' : project}
              onValueChange={(next: string) =>
                setSearchParam('project', next === '__all__' ? '' : next)
              }
            >
              <SelectTrigger className="h-8 w-44 font-mono text-xs">
                <SelectValue placeholder="All projects" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All projects</SelectItem>
                {projectOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                    <span className="ml-2 text-muted-foreground">
                      {option.count}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {allTags.length > 0 && (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-lg border border-border px-3 py-1 font-mono text-muted-foreground text-xs hover:text-foreground">
                Tags
                {activeTagSlugs.length > 0 && (
                  <span className="ml-1 text-primary">
                    ({activeTagSlugs.length})
                  </span>
                )}
              </summary>
              <div className="absolute z-10 mt-1 max-h-64 w-56 overflow-y-auto rounded-lg border border-border bg-popover p-2 shadow-lg">
                {allTags.map((tagOption) => {
                  const isActiveFilter = activeTagSlugs.includes(tagOption.slug)
                  return (
                    <button
                      type="button"
                      key={tagOption.tag_id}
                      onClick={(): void => toggleTag(tagOption.slug)}
                      className={mergeClassNames(
                        'flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-xs transition-colors hover:bg-muted',
                        isActiveFilter
                          ? 'text-primary'
                          : 'text-muted-foreground',
                      )}
                    >
                      <span
                        className={mergeClassNames(
                          'flex size-3 shrink-0 items-center justify-center rounded border',
                          isActiveFilter
                            ? 'border-primary bg-primary/20'
                            : 'border-border',
                        )}
                      >
                        {isActiveFilter && (
                          <span className="size-1.5 rounded-sm bg-primary" />
                        )}
                      </span>
                      <span className="truncate">{tagOption.name}</span>
                    </button>
                  )
                })}
              </div>
            </details>
          )}

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1 font-mono text-muted-foreground text-xs hover:text-foreground">
            <input
              type="checkbox"
              checked={group === 'tag'}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setSearchParam('group', event.target.checked ? 'tag' : 'none')
              }
              className="size-3 accent-primary"
            />
            Group by tag
          </label>

          <Input
            type="search"
            placeholder="Search title / cwd / id / tag…"
            value={search}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setSearch(event.target.value)
            }
            className="ml-auto min-w-[16rem] max-w-md flex-1 font-mono text-xs"
          />

          <Select
            value={sort}
            onValueChange={(next: string) =>
              setSearchParam('sort', next as SortMode)
            }
          >
            <SelectTrigger className="h-8 w-36 font-mono text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Last active</SelectItem>
              <SelectItem value="created">Created</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={String(limit)}
            onValueChange={(next: string) => setLimit(Number(next))}
          >
            <SelectTrigger className="h-8 w-24 font-mono text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VALID_LIMITS.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {option} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {activeTagSlugs.length > 0 && (
          <div className="mb-3 flex items-center gap-1">
            {activeTagSlugs.map((slug) => {
              const tagInfo = allTags.find(
                (tagOption) => tagOption.slug === slug,
              )
              return (
                <button
                  type="button"
                  key={slug}
                  onClick={(): void => toggleTag(slug)}
                  className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-primary text-xs hover:bg-primary/20"
                  title={`Remove "${tagInfo?.name ?? slug}" filter`}
                >
                  {tagInfo?.name ?? slug}
                  <X size={10} />
                </button>
              )
            })}
            <button
              type="button"
              onClick={clearTags}
              className="ml-1 font-mono text-muted-foreground text-xs hover:text-foreground"
            >
              clear
            </button>
          </div>
        )}

        {visibilityNote && (
          <p className="mb-3 font-mono text-[11px] text-muted-foreground">
            {visibilityNote}
          </p>
        )}

        {listBody}

        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between border-border border-t pt-2">
            <button
              type="button"
              disabled={page === 1}
              onClick={(): void =>
                setPage((current) => Math.max(1, current - 1))
              }
              className="font-mono text-muted-foreground text-xs hover:text-foreground disabled:opacity-30"
            >
              ← prev
            </button>
            <span className="font-mono text-muted-foreground text-xs">
              page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={(): void => setPage((current) => current + 1)}
              className="font-mono text-muted-foreground text-xs hover:text-foreground disabled:opacity-30"
            >
              next →
            </button>
          </div>
        )}
      </Card>
    </div>
  )
}

/** Props for {@link TagGroupSection}: the tag label, its session count for the
 *  header, and the rendered session rows as children. */
interface TagGroupSectionProps {
  label: string
  count: number
  children: React.ReactNode
}

/**
 * Collapsible section wrapping one tag group's sessions in the grouped list
 * view, with a clickable header showing the label and count. Lets the operator
 * fold away tags they aren't interested in; defaults to open.
 */
function TagGroupSection({
  label,
  count,
  children,
}: TagGroupSectionProps): React.ReactElement {
  const [open, setOpen] = useState(true)
  return (
    <section>
      <button
        type="button"
        onClick={(): void => setOpen((current) => !current)}
        className="mb-2 flex w-full items-center gap-2 text-left text-muted-foreground hover:text-foreground"
      >
        {open ? (
          <ChevronDown size={12} aria-hidden />
        ) : (
          <ChevronRight size={12} aria-hidden />
        )}
        <span className="font-mono text-[11px] uppercase tracking-wider">
          {label}
        </span>
        <span className="font-mono text-[11px] text-muted-foreground/60">
          {count}
        </span>
        <span className="ml-2 h-px flex-1 bg-border" />
      </button>
      {open && children}
    </section>
  )
}
