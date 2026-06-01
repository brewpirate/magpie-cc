import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import { AddCardPicker } from '@/components/cards/AddCardPicker'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
import { useManifestState } from '@/hooks/useManifestState'
import {
  addCardToManifest,
  manifestContainsCard,
  removeCardFromManifest,
} from '@/lib/page-manifest'

export const Route = createFileRoute('/pages/')({
  component: PagesPage,
})

/**
 * The Pages index's empty starting layout. Deliberately EMPTY: the page is
 * composed entirely from the add-card picker, so there is nothing to seed.
 *
 * This is also load-bearing for correct add/remove round-tripping.
 * {@link useManifestState}'s merge-with-defaults re-appends any default entry
 * the stored manifest is missing — so seeding a card here would resurrect it on
 * reload after the user removed it (the membership-authoritative trap fixed for
 * the Main page's sections in #354). An empty default has nothing to resurrect.
 */
const PAGES_EMPTY_DEFAULT_MANIFEST = [] as const

/**
 * `/pages` — the index of the user-composed pages namespace (#338 Slice 2a). A
 * blank page you compose entirely from the card library: it renders a single
 * {@link RegistryCardGrid} over a flat manifest; the {@link AddCardPicker} adds
 * and removes cards, and the grid's own chrome handles resize / hide / collapse
 * / drag. The layout persists in localStorage via {@link useManifestState}.
 *
 * This is the first page proving the registry-driven composition end-to-end —
 * the Main page still uses its bespoke sections-as-data layout; bringing the
 * picker to the Main page (section-aware) is the next slice. A later slice adds
 * multiple named pages under this namespace (`/pages/$pageId`), with this route
 * as their index.
 *
 * **Range is fixed at `7d` for v1** (see the explicit {@link PageProvider}
 * below). Range-aware cards render their 7-day window; a real range control is
 * deferred to a later slice to keep this page minimal.
 */
function PagesPage(): React.ReactElement {
  // The page's single flat manifest — the source of truth for which cards are
  // present and their order. Empty until the user adds cards via the picker.
  const [manifest, setManifest] = useManifestState({
    storageKey: 'pages-index',
    defaultManifest: PAGES_EMPTY_DEFAULT_MANIFEST,
  })

  // Layout-edit mode: pins every card's chrome visible and enables resize,
  // mirroring the Main page's "Edit layout" toggle.
  const [isEditMode, setIsEditMode] = useState(false)

  // Whether the add-card picker sheet is open.
  const [isPickerOpen, setIsPickerOpen] = useState(false)

  const isEmpty = manifest.length === 0

  return (
    // Explicit range="7d": range-aware cards read usePageContext(). Making the
    // window explicit here (rather than relying on the context default) keeps
    // the v1 "always 7d, no control" choice visible in code, not an accident.
    <PageProvider range="7d">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold text-foreground text-lg">Pages</h2>
            <p className="text-muted-foreground text-xs">
              A blank page you compose from the card library. Add cards, then
              resize, hide, and rearrange them in edit mode. Your layout is
              saved in this browser.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={(): void => setIsPickerOpen(true)}
              className="rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
            >
              Manage cards
            </button>
            {/* Edit-layout toggle, identical in behaviour to the Main page's. */}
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
          // Blank-state prompt: with an empty manifest the grid renders nothing,
          // so point the user at the only way to populate the page.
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
            onManifestChange={setManifest}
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
        onToggleCard={(cardKey: string): void => {
          // On the flat-manifest Scratchpad, toggle = true add/remove. The
          // empty default makes removal safe (nothing to resurrect).
          setManifest(
            manifestContainsCard(manifest, cardKey)
              ? removeCardFromManifest(manifest, cardKey)
              : addCardToManifest(manifest, cardKey),
          )
        }}
      />
    </PageProvider>
  )
}
