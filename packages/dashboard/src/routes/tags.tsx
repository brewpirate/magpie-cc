import { createFileRoute, Link } from '@tanstack/react-router'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { EmptyState } from '@/components/ui/Skeleton'
import {
  useCreateTag,
  useDeleteTag,
  usePatchTag,
  useTags,
} from '@/hooks/useQueries'
import type { Tag } from '@/lib/api'
import { DEFAULT_SESSION_RANGE } from '@/routes/sessions/index'

/**
 * Renders the body of the tag list, switching between loading, empty, and
 * populated states so {@link TagsPage} doesn't carry that branching inline.
 */
function TagList({
  isLoading,
  tags,
}: {
  isLoading: boolean
  tags: Tag[]
}): React.ReactElement {
  if (isLoading) return <EmptyState message="Loading…" />
  if (tags.length === 0) {
    return <EmptyState message="No tags yet. Create one above." />
  }
  return (
    <ul className="divide-y divide-border">
      {tags.map((tag) => (
        <TagRow key={tag.tag_id} tag={tag} />
      ))}
    </ul>
  )
}

/**
 * Tag CRUD page. Phase 2 of issue #113: list + add + rename + delete. No
 * merge UI (deferred). Per-tag rename is inline; deletion is gated by a
 * native `confirm()` since it cascades to every session tagged with it.
 */
export const Route = createFileRoute('/tags')({
  component: TagsPage,
})

/**
 * Renders the /tags screen: the create-tag form plus the full tag list. Owns the
 * new-tag-name input and create-mutation error state; per-row edit/delete lives
 * in {@link TagRow}.
 */
function TagsPage(): React.ReactElement {
  const { data, isLoading } = useTags()
  const tags = data?.tags ?? []
  const [newName, setNewName] = useState('')
  const [createError, setCreateError] = useState<string | null>(null)
  const createMutation = useCreateTag()

  const submit = (): void => {
    const name = newName.trim()
    if (!name) return
    setCreateError(null)
    createMutation.mutate(name, {
      onSuccess: () => setNewName(''),
      onError: (error: Error): void => setCreateError(error.message),
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-mono text-foreground text-lg">Tags</h1>
        <Link
          to="/sessions"
          search={{ range: DEFAULT_SESSION_RANGE, tag: '' }}
          className="font-mono text-muted-foreground text-xs hover:text-foreground"
        >
          ← back to sessions
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Create tag</CardTitle>
        </CardHeader>
        <div className="flex items-center gap-2">
          <Input
            value={newName}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setNewName(event.target.value)
            }
            onKeyDown={(event: React.KeyboardEvent): void => {
              if (event.key === 'Enter') submit()
            }}
            placeholder="Tag name…"
            className="font-mono text-sm"
          />
          <button
            type="button"
            onClick={submit}
            disabled={!newName.trim() || createMutation.isPending}
            className="rounded-lg bg-primary px-3 py-1.5 font-mono text-primary-foreground text-xs hover:bg-primary/90 disabled:opacity-50"
          >
            Add
          </button>
        </div>
        {createError && (
          <p className="mt-2 font-mono text-status-red text-xs">
            {createError}
          </p>
        )}
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          Tags are case-insensitive — "Bug Fix" and "bug fix" share the same
          slug.
        </p>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            All tags ({tags.length.toLocaleString()})
          </CardTitle>
        </CardHeader>
        <TagList isLoading={isLoading} tags={tags} />
      </Card>
    </div>
  )
}

/**
 * Renders one row in the /tags list: the tag name (linking to its filtered
 * sessions view), its slug, and inline rename/delete controls. Holds its own
 * edit-mode and draft-name state so each row edits independently. Delete is
 * confirmed because it cascades to every session carrying the tag.
 */
function TagRow({ tag }: { tag: Tag }): React.ReactElement {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(tag.name)
  const [error, setError] = useState<string | null>(null)
  const patchMutation = usePatchTag()
  const deleteMutation = useDeleteTag()

  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (editing && inputRef.current) inputRef.current.focus()
  }, [editing])

  const saveRename = (): void => {
    const name = draft.trim()
    if (!name || name === tag.name) {
      setEditing(false)
      return
    }
    setError(null)
    patchMutation.mutate(
      { id: tag.tag_id, name },
      {
        onSuccess: () => setEditing(false),
        onError: (error: Error): void => setError(error.message),
      },
    )
  }

  const remove = (): void => {
    if (
      !window.confirm(
        `Delete tag "${tag.name}"? This detaches it from every session.`,
      )
    )
      return
    deleteMutation.mutate(tag.tag_id, {
      onError: (error: Error): void => setError(error.message),
    })
  }

  return (
    <li className="flex items-center gap-2 py-2">
      {editing ? (
        <>
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setDraft(event.target.value)
            }
            onKeyDown={(event: React.KeyboardEvent): void => {
              if (event.key === 'Enter') saveRename()
              else if (event.key === 'Escape') {
                setDraft(tag.name)
                setEditing(false)
              }
            }}
            className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-foreground text-sm outline-none focus:border-primary"
          />
          <span className="font-mono text-muted-foreground text-xs">
            slug: {draft.trim().toLowerCase()}
          </span>
          <button
            type="button"
            onClick={saveRename}
            disabled={patchMutation.isPending}
            className="rounded p-1 text-status-green hover:bg-status-green/10 disabled:opacity-50"
            title="Save"
          >
            <Check size={14} />
          </button>
          <button
            type="button"
            onClick={(): void => {
              setDraft(tag.name)
              setEditing(false)
            }}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Cancel"
          >
            <X size={14} />
          </button>
        </>
      ) : (
        <>
          <Link
            to="/sessions"
            search={{ range: DEFAULT_SESSION_RANGE, tag: tag.slug }}
            className="flex-1 font-mono text-foreground text-sm hover:text-primary"
          >
            {tag.name}
          </Link>
          <span className="font-mono text-muted-foreground text-xs">
            {tag.slug}
          </span>
          <button
            type="button"
            onClick={(): void => setEditing(true)}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Rename"
          >
            <Pencil size={14} />
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={deleteMutation.isPending}
            className="rounded p-1 text-muted-foreground hover:bg-status-red/10 hover:text-status-red disabled:opacity-50"
            title="Delete"
          >
            <Trash2 size={14} />
          </button>
        </>
      )}
      {error && (
        <span className="font-mono text-status-red text-xs">{error}</span>
      )}
    </li>
  )
}
