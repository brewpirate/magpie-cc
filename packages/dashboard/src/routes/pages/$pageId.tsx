import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import { AddCardPicker } from '@/components/cards/AddCardPicker'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
import {
  useCreatePageTemplate,
  useDashboardPage,
  useDeleteDashboardPage,
  usePatchPageManifest,
  useUpdateDashboardPage,
} from '@/hooks/useQueries'
import {
  addCardToManifest,
  manifestContainsCard,
  removeCardFromManifest,
} from '@/lib/page-manifest'
import type { DashboardPageResponse } from '@/lib/schemas'

export const Route = createFileRoute('/pages/$pageId')({
  component: DynamicPage,
})

/**
 * `/pages/$pageId` — one server-persisted, user-composed dashboard page
 * (#338 Slice 3+4). Loads the page row, then hands a loaded page to
 * {@link PageEditor} keyed by `pageId` so navigating between pages remounts the
 * editor and re-seeds its local working copy (rather than leaking one page's
 * in-flight edits into another).
 */
function DynamicPage(): React.ReactElement {
  const { pageId } = Route.useParams()
  const pageQuery = useDashboardPage(pageId)

  if (pageQuery.isLoading) {
    return (
      <div className="py-16 text-center font-mono text-muted-foreground text-xs">
        Loading page…
      </div>
    )
  }
  if (pageQuery.isError || pageQuery.data === undefined) {
    return (
      <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground text-sm">
        <span className="font-medium">Page not found</span>
        <Link to="/pages" className="text-primary text-xs hover:underline">
          ← Back to pages
        </Link>
      </div>
    )
  }

  // `key` forces a fresh PageEditor (and a fresh seeded manifest) per page.
  return <PageEditor key={pageId} page={pageQuery.data} />
}

/**
 * The editor for one loaded page. Holds a LOCAL working copy of the manifest
 * seeded once from the server row — the grid is controlled off this local
 * state, NOT bound straight to the query, so the write-back's `setQueryData`
 * can never refetch-clobber an in-flight edit. Each layout change writes
 * through to the server immediately (resize is a discrete button and drag
 * fires once on drop, so there is no per-pointermove write storm to debounce).
 */
function PageEditor({
  page,
}: {
  page: DashboardPageResponse
}): React.ReactElement {
  const navigate = useNavigate()
  const patchManifest = usePatchPageManifest()
  const updatePage = useUpdateDashboardPage()
  const deletePage = useDeleteDashboardPage()
  const createTemplate = useCreatePageTemplate()

  // Local working copy. Seeded once (this component remounts per page via the
  // `key` in DynamicPage). PageManifestEntry is structurally MagpieCardManifestEntry.
  const [manifest, setManifestLocal] = useState<
    readonly MagpieCardManifestEntry[]
  >(() => page.manifest)
  const [name, setName] = useState(page.name)
  const [isEditMode, setIsEditMode] = useState(false)
  const [isPickerOpen, setIsPickerOpen] = useState(false)

  const isEmpty = manifest.length === 0

  // Apply a layout change locally (instant UI) and persist it to the server.
  // No debounce: the grid only emits on discrete actions (resize +/- click,
  // hide/collapse, drag-drop), not per pointer move.
  function applyManifest(next: readonly MagpieCardManifestEntry[]): void {
    setManifestLocal(next)
    patchManifest.mutate({ pageId: page.page_id, manifest: next })
  }

  // The picker toggles TRUE add/remove on the server manifest (unlike the Main
  // page, which hides/restores). Server pages have no merge-with-defaults
  // back-fill, so a removed card stays removed — no resurrection.
  function toggleCard(cardKey: string): void {
    applyManifest(
      manifestContainsCard(manifest, cardKey)
        ? removeCardFromManifest(manifest, cardKey)
        : addCardToManifest(manifest, cardKey),
    )
  }

  // Persist a rename when the field commits (blur / Enter), only if it changed.
  function commitName(): void {
    const trimmed = name.trim()
    if (trimmed.length === 0 || trimmed === page.name) {
      setName(page.name)
      return
    }
    updatePage.mutate({ pageId: page.page_id, name: trimmed })
  }

  // Snapshot the current layout into a new user template. Reuses the page's
  // name as the template name (rename the page first to name the template) —
  // no separate name prompt in v1.
  function handleSaveAsTemplate(): void {
    createTemplate.mutate({
      name,
      manifest,
      page_defaults: page.page_defaults,
    })
  }

  function handleDelete(): void {
    deletePage.mutate(page.page_id, {
      onSuccess: () => {
        navigate({ to: '/pages' }).catch(() => {})
      },
    })
  }

  return (
    <PageProvider range={page.page_defaults.range ?? '7d'}>
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <input
            value={name}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setName(event.target.value)
            }
            onBlur={commitName}
            onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>): void => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
            aria-label="Page name"
            className="-ml-1 rounded bg-transparent px-1 font-semibold text-foreground text-lg outline-none focus:bg-muted"
          />
          <div className="flex shrink-0 items-center gap-2">
            {isEditMode && (
              <button
                type="button"
                onClick={(): void => setIsPickerOpen(true)}
                className="rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
              >
                Manage cards
              </button>
            )}
            {isEditMode && (
              <button
                type="button"
                onClick={handleSaveAsTemplate}
                disabled={createTemplate.isPending || isEmpty}
                className="rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                {createTemplate.isSuccess ? 'Saved ✓' : 'Save as template'}
              </button>
            )}
            {isEditMode && (
              <button
                type="button"
                onClick={handleDelete}
                className="rounded border border-destructive/40 px-3 py-1 font-mono text-destructive text-xs transition-colors hover:bg-destructive/10"
              >
                Delete page
              </button>
            )}
            <button
              type="button"
              onClick={(): void => setIsEditMode((previous) => !previous)}
              aria-pressed={isEditMode}
              className="rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
            >
              {isEditMode ? 'Done' : 'Edit layout'}
            </button>
          </div>
        </div>

        {isEmpty ? (
          <button
            type="button"
            onClick={(): void => setIsPickerOpen(true)}
            className="flex w-full flex-col items-center justify-center gap-2 rounded border border-border border-dashed px-6 py-16 text-center text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground"
          >
            <span className="font-medium">No cards yet</span>
            <span className="text-xs">
              Click “Manage cards” to add cards from the library.
            </span>
          </button>
        ) : (
          <RegistryCardGrid
            manifest={manifest}
            onManifestChange={applyManifest}
            isEditMode={isEditMode}
          />
        )}
      </div>

      <AddCardPicker
        open={isPickerOpen}
        onClose={(): void => setIsPickerOpen(false)}
        isCardPresent={(cardKey: string): boolean =>
          manifestContainsCard(manifest, cardKey)
        }
        onToggleCard={toggleCard}
      />
    </PageProvider>
  )
}
