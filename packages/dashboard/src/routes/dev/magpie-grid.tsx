import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import { MagpieCard } from '@/components/magpie/MagpieCard'
import {
  MagpieCardGrid,
  type MagpieCardManifestEntry,
} from '@/components/magpie/MagpieCardGrid'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { useManifestState } from '@/hooks/useManifestState'

/**
 * `/dev/magpie-grid` — companion demo to `/dev/magpie`. Where the
 * lifecycle demo shows {@link MagpieQueryCard}'s state slots, this
 * page exercises the {@link MagpieCardGrid} + {@link MagpieCard}
 * resizable layout primitives.
 *
 * The page is deterministic — every card renders static dummy
 * content, no hooks fire — so layout behaviour is observable
 * regardless of server state.
 *
 * Seven sections, each in its own grid:
 *
 * 1. **Prop-driven spans** — cards declare `defaultColSpan` /
 *    `defaultRowSpan` directly. No manifest. Demonstrates the implicit
 *    3×1 default plus 6×1, 3×2, 6×2, 12×1 footprints on the 12-column grid.
 * 2. **Manifest override** — same cards as #1 but a manifest reshapes
 *    their layout. Toggle button swaps between the prop-only and
 *    manifest-overridden layouts so the diff is visible without
 *    page reload.
 * 3. **Hidden cards via manifest** — manifest entry `hidden: true`
 *    removes a card without touching its JSX.
 * 4. **Anchor-link survival** — three cards with stable ids; the
 *    page surfaces clickable `#card-foo` links that scroll to each.
 *    Anchor stability matters when cards get spans — this section's
 *    strict-order rendering preserves it.
 * 5. **Collapse chevron** — chevron toggles `collapsed` flag; the
 *    card shrinks to its header while neighbours keep their height.
 * 6. **Hide button + restore pill** — `×` on a card hides it;
 *    "N cards hidden" pill below the grid restores.
 * 7. **localStorage persistence** — same controls as #5 + #6 but
 *    state is held by {@link useManifestState}, so a refresh keeps
 *    the layout intact.
 */
export const Route = createFileRoute('/dev/magpie-grid')({
  component: MagpieCardGridDemoPage,
})

/**
 * One-paragraph header that surfaces the load-bearing design
 * decisions so a reviewer landing on this route sees the contract
 * without hunting through the components.
 */
function HeaderNote(): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>MagpieCardGrid + MagpieCard — design decisions</CardTitle>
        <CardDescription>
          Resizable layout primitive: per-card spans, manifest overrides,
          collapse / hide, optional localStorage persistence.
        </CardDescription>
      </CardHeader>
      <ul className="grid gap-2 sm:grid-cols-2">
        <li className="rounded-lg border border-border/60 p-2">
          <p className="font-mono text-foreground text-xs">
            1. Both-API span declaration
          </p>
          <p className="mt-1 text-muted-foreground text-xs">
            `defaultColSpan` / `defaultRowSpan` props are the default; an
            optional grid-level manifest overrides per-card by id.
            Migration-path friendly: today's JSX, tomorrow's drag/hide manifest,
            no breaking change.
          </p>
        </li>
        <li className="rounded-lg border border-border/60 p-2">
          <p className="font-mono text-foreground text-xs">
            2. Strict order, per-card min-height
          </p>
          <p className="mt-1 text-muted-foreground text-xs">
            Row tracks size by content; each expanded card enforces a
            `min-height` (120px × rowSpan + gaps). Collapsed cards drop the
            constraint so a fully-collapsed row shrinks to header height. No
            `grid-auto-flow: dense` — anchor links stay stable. 12-column base
            at `md+`, full-width below.
          </p>
        </li>
      </ul>
    </Card>
  )
}

/**
 * Body block that fills a {@link MagpieCard} with a labelled box
 * showing the card's declared footprint. Helps the eye see which
 * card is which when several render side-by-side.
 */
function DemoBody({ label }: { label: string }): React.ReactElement {
  return (
    <div className="flex h-full items-center justify-center rounded-lg border border-border/60 border-dashed p-3 text-muted-foreground text-xs">
      {label}
    </div>
  )
}

/**
 * Section 1: cards declare spans via props. No manifest.
 */
function PropSpansSection(): React.ReactElement {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-foreground text-sm">
        1. Prop-driven spans (no manifest)
      </h3>
      <p className="text-muted-foreground text-xs">
        Each card declares `defaultColSpan` / `defaultRowSpan` directly. The
        grid honours them at `md+`; below `md` every card collapses to one
        column.
      </p>
      <MagpieCardGrid>
        <MagpieCard
          id="prop-1x1"
          title="Implicit (3 × 1)"
          subtitle="no defaultColSpan → implicit default of 3"
        >
          <DemoBody label="3 × 1 (implicit default)" />
        </MagpieCard>
        <MagpieCard
          id="prop-2x1"
          title="6 × 1"
          subtitle="defaultColSpan=6"
          defaultColSpan={6}
        >
          <DemoBody label="6 × 1" />
        </MagpieCard>
        <MagpieCard
          id="prop-1x2"
          title="3 × 2"
          subtitle="defaultRowSpan=2 (col implicit 3)"
          defaultRowSpan={4}
        >
          <DemoBody label="3 × 2 (tall)" />
        </MagpieCard>
        <MagpieCard
          id="prop-2x2"
          title="6 × 2"
          subtitle="defaultColSpan=6, defaultRowSpan=2"
          defaultColSpan={6}
          defaultRowSpan={4}
        >
          <DemoBody label="6 × 2 (block)" />
        </MagpieCard>
        <MagpieCard
          id="prop-4x1"
          title="12 × 1"
          subtitle="full-row span (defaultColSpan=12)"
          defaultColSpan={12}
        >
          <DemoBody label="12 × 1 (full row)" />
        </MagpieCard>
      </MagpieCardGrid>
    </section>
  )
}

/**
 * Section 2: same cards, but a manifest reshapes them. Toggle button
 * shows the override happening live.
 */
function ManifestOverrideSection(): React.ReactElement {
  const [isManifestActive, setIsManifestActive] = useState(false)
  // Override the prop spans completely — each entry's colSpan/rowSpan
  // fully replaces the card's declared defaults. Column spans are on the
  // 12-column scale (#338); an explicit colSpan here is a "locked" width
  // that the grid's proportional row-stretch leaves untouched.
  const overrideManifest: readonly MagpieCardManifestEntry[] = [
    { id: 'override-a', colSpan: 6, rowSpan: 4 },
    { id: 'override-b', colSpan: 3, rowSpan: 2 },
    { id: 'override-c', colSpan: 12, rowSpan: 2 },
    { id: 'override-d', colSpan: 3, rowSpan: 4 },
  ]
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-foreground text-sm">
          2. Manifest override
        </h3>
        <button
          type="button"
          onClick={(): void => setIsManifestActive((previous) => !previous)}
          className="rounded-lg border border-border bg-card px-3 py-1 font-mono text-xs hover:bg-muted"
        >
          {isManifestActive ? 'Disable manifest' : 'Apply manifest'}
        </button>
      </div>
      <p className="text-muted-foreground text-xs">
        Toggle the manifest to see per-card spans swap. The underlying JSX is
        unchanged; only the grid's `manifest` prop differs between the two
        states.
      </p>
      <MagpieCardGrid
        manifest={isManifestActive ? overrideManifest : undefined}
      >
        <MagpieCard
          id="override-a"
          title="A"
          subtitle="prop: 12×1 · manifest: 6×2"
          defaultColSpan={12}
        >
          <DemoBody label="card A" />
        </MagpieCard>
        <MagpieCard
          id="override-b"
          title="B"
          subtitle="prop: 6×2 · manifest: 3×1"
          defaultColSpan={6}
          defaultRowSpan={4}
        >
          <DemoBody label="card B" />
        </MagpieCard>
        <MagpieCard
          id="override-c"
          title="C"
          subtitle="prop: 3×1 (implicit) · manifest: 12×1"
        >
          <DemoBody label="card C" />
        </MagpieCard>
        <MagpieCard
          id="override-d"
          title="D"
          subtitle="prop: 6×1 · manifest: 3×2"
          defaultColSpan={6}
        >
          <DemoBody label="card D" />
        </MagpieCard>
      </MagpieCardGrid>
    </section>
  )
}

/**
 * Section 3: manifest entry with `hidden: true` removes a card
 * without touching its JSX. Toggle re-introduces it.
 */
function HideViaManifestSection(): React.ReactElement {
  const [isHiddenManifestActive, setIsHiddenManifestActive] = useState(true)
  const hideManifest: readonly MagpieCardManifestEntry[] = [
    { id: 'hide-b', hidden: true },
  ]
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-foreground text-sm">
          3. Hide via manifest
        </h3>
        <button
          type="button"
          onClick={(): void =>
            setIsHiddenManifestActive((previous) => !previous)
          }
          className="rounded-lg border border-border bg-card px-3 py-1 font-mono text-xs hover:bg-muted"
        >
          {isHiddenManifestActive ? 'Show card B' : 'Hide card B'}
        </button>
      </div>
      <p className="text-muted-foreground text-xs">
        Manifest entry `{'{ id: "hide-b", hidden: true }'}` removes card B
        entirely. Cards A and C reflow to fill the row.
      </p>
      <MagpieCardGrid
        manifest={isHiddenManifestActive ? hideManifest : undefined}
      >
        <MagpieCard id="hide-a" title="A" subtitle="always visible">
          <DemoBody label="A" />
        </MagpieCard>
        <MagpieCard
          id="hide-b"
          title="B"
          subtitle="hidden when manifest active"
        >
          <DemoBody label="B" />
        </MagpieCard>
        <MagpieCard id="hide-c" title="C" subtitle="always visible">
          <DemoBody label="C" />
        </MagpieCard>
      </MagpieCardGrid>
    </section>
  )
}

/**
 * Section 4: anchor-link survival. The page exposes clickable
 * `#card-anchor-*` links; clicking scrolls to the corresponding card.
 * Anchor stability is part of the layout contract — `id` props on
 * cards must round-trip cleanly to `#card-<id>` DOM ids.
 */
function AnchorLinkSection(): React.ReactElement {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-foreground text-sm">
        4. Anchor-link survival
      </h3>
      <p className="text-muted-foreground text-xs">
        Each card's wrapper element carries `id="card-{'<'}id{'>'}"`, so deep
        links resolve. Click a link below to scroll to the matching card.
      </p>
      <div className="flex flex-wrap gap-2 font-mono text-xs">
        <a
          href="#card-anchor-alpha"
          className="rounded-lg border border-border bg-card px-2 py-1 hover:bg-muted"
        >
          #card-anchor-alpha
        </a>
        <a
          href="#card-anchor-beta"
          className="rounded-lg border border-border bg-card px-2 py-1 hover:bg-muted"
        >
          #card-anchor-beta
        </a>
        <a
          href="#card-anchor-gamma"
          className="rounded-lg border border-border bg-card px-2 py-1 hover:bg-muted"
        >
          #card-anchor-gamma
        </a>
      </div>
      <MagpieCardGrid>
        <MagpieCard
          id="anchor-alpha"
          title="Alpha"
          subtitle="id='anchor-alpha' → wrapper id='card-anchor-alpha'"
        >
          <DemoBody label="α" />
        </MagpieCard>
        <MagpieCard id="anchor-beta" title="Beta">
          <DemoBody label="β" />
        </MagpieCard>
        <MagpieCard id="anchor-gamma" title="Gamma">
          <DemoBody label="γ" />
        </MagpieCard>
      </MagpieCardGrid>
    </section>
  )
}

/**
 * Section 5: collapse chevron. Cards opt in to collapsibility by
 * being inside a grid that owns manifest state (and supplies
 * `onManifestChange`). Each card's header gets a chevron that
 * toggles `collapsed`; when collapsed, the body is hidden but the
 * card keeps its declared grid footprint so neighbour rows don't
 * reflow.
 */
function CollapseChevronSection(): React.ReactElement {
  const [manifest, setManifest] = useState<readonly MagpieCardManifestEntry[]>([
    { id: 'collapse-b', collapsed: true },
  ])
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-foreground text-sm">
        5. Collapse chevron
      </h3>
      <p className="text-muted-foreground text-xs">
        Cards inside a grid with `onManifestChange` get a chevron in their
        header. Click to collapse — the card shrinks to its header height. A row
        containing only collapsed cards shrinks too; a row mixing expanded and
        collapsed cards keeps the expanded card's height and collapsed cards
        align to the top of their cell. Card B starts collapsed via manifest
        seed.
      </p>
      <MagpieCardGrid manifest={manifest} onManifestChange={setManifest}>
        <MagpieCard id="collapse-a" title="A" subtitle="starts expanded">
          <DemoBody label="A body" />
        </MagpieCard>
        <MagpieCard id="collapse-b" title="B" subtitle="starts collapsed">
          <DemoBody label="B body (hidden when collapsed)" />
        </MagpieCard>
        <MagpieCard id="collapse-c" title="C" subtitle="starts expanded">
          <DemoBody label="C body" />
        </MagpieCard>
      </MagpieCardGrid>
    </section>
  )
}

/**
 * Section 6: hide button + restore pill. Each card gets an `X`
 * button in the header (because the grid supplies
 * `onManifestChange`); clicking hides the card. The grid surfaces a
 * "N cards hidden · Show" pill below the rows when any are hidden;
 * the pill's restore button puts the card back.
 */
function HideAndRestoreSection(): React.ReactElement {
  const [manifest, setManifest] = useState<readonly MagpieCardManifestEntry[]>(
    [],
  )
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-foreground text-sm">
        6. Hide button + restore pill
      </h3>
      <p className="text-muted-foreground text-xs">
        Click the `×` on any card header to hide it. The "N cards hidden · Show"
        pill appears below the grid; expand it and restore individual cards. The
        pill is the in-page restore affordance — operators don't need to leave
        the page to undo a hide.
      </p>
      <MagpieCardGrid manifest={manifest} onManifestChange={setManifest}>
        <MagpieCard id="hideable-a" title="A">
          <DemoBody label="A" />
        </MagpieCard>
        <MagpieCard id="hideable-b" title="B">
          <DemoBody label="B" />
        </MagpieCard>
        <MagpieCard id="hideable-c" title="C">
          <DemoBody label="C" />
        </MagpieCard>
        <MagpieCard id="hideable-d" title="D">
          <DemoBody label="D" />
        </MagpieCard>
      </MagpieCardGrid>
    </section>
  )
}

/**
 * Section 7: localStorage persistence. Same UX as sections 5 and 6
 * but the state is held by {@link useManifestState} — refresh the
 * page and the collapsed/hidden state persists. The storage key is
 * scoped to this demo (`/dev/magpie-grid/persistence`) so it can't
 * collide with real dashboard manifests.
 */
function PersistenceSection(): React.ReactElement {
  const [manifest, setManifest] = useManifestState({
    storageKey: 'dev-magpie-grid-demo',
    defaultManifest: [],
  })
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-foreground text-sm">
        7. localStorage persistence
      </h3>
      <p className="text-muted-foreground text-xs">
        Same chevron + hide controls as sections 5 and 6, but the manifest is
        held by{' '}
        <code className="font-mono">
          useManifestState({'{'} storageKey: 'dev-magpie-grid-demo' {'}'})
        </code>
        . Collapse or hide a card, then refresh the page — the state survives.
        Stored at{' '}
        <code className="font-mono">
          localStorage["cc:magpie-grid:dev-magpie-grid-demo"]
        </code>
        .
      </p>
      <MagpieCardGrid manifest={manifest} onManifestChange={setManifest}>
        <MagpieCard
          id="persist-tokens"
          title="Tokens"
          subtitle="collapse + refresh to test"
        >
          <DemoBody label="tokens content" />
        </MagpieCard>
        <MagpieCard id="persist-cache" title="Cache leverage">
          <DemoBody label="cache content" />
        </MagpieCard>
        <MagpieCard id="persist-sessions" title="Recent sessions">
          <DemoBody label="sessions content" />
        </MagpieCard>
        <MagpieCard id="persist-errors" title="Errors">
          <DemoBody label="errors content" />
        </MagpieCard>
      </MagpieCardGrid>
      <button
        type="button"
        onClick={(): void => setManifest([])}
        className="rounded-lg border border-border bg-card px-3 py-1 font-mono text-xs hover:bg-muted"
      >
        Reset persisted manifest
      </button>
    </section>
  )
}

/**
 * Top-level demo page. Stitches the four sections together with
 * spacing and a header note.
 */
function MagpieCardGridDemoPage(): React.ReactElement {
  return (
    <div className="space-y-6">
      <HeaderNote />
      <PropSpansSection />
      <ManifestOverrideSection />
      <HideViaManifestSection />
      <AnchorLinkSection />
      <CollapseChevronSection />
      <HideAndRestoreSection />
      <PersistenceSection />
    </div>
  )
}
