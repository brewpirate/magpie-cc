import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { useManifestState } from '@/hooks/useManifestState'

export const Route = createFileRoute('/skills')({
  component: SkillsPage,
})

/**
 * Default per-section layouts for the `/skills` grids (#338 — one of the
 * final route conversions). Each section is a {@link RegistryCardGrid} that
 * looks its ids up in `CARD_REGISTRY`; the manifest carries the ids in order
 * and each card's span comes from its own MagpieCard declaration. Seeded (not
 * empty) so a first-time visitor sees the full page; {@link useManifestState}
 * persists the user's resize / hide / reorder edits over the top, per section.
 */
const SKILLS_SUMMARY_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'skills-cost' },
  { id: 'skills-context-health' },
]
/** MCP section: the MCP server inventory. */
const SKILLS_MCP_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'skills-mcp-servers' },
]
/** Registry section: the skills registry. */
const SKILLS_REGISTRY_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'skills-registry' },
]

/**
 * Renders the /skills screen: skill-autonomy + context-health summaries on
 * top, then the MCP server inventory and the skills registry below. Every
 * panel is now a registry/library card with the full grid chrome (resize,
 * hide, collapse, drag-to-reorder in edit mode), reached via a single
 * page-level "Edit layout" toggle (#338). No `PageProvider`: these cards take
 * no page-level inputs (range / account / entity id) — they're id-only.
 */
function SkillsPage(): React.ReactElement {
  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible across all section grids. Mirrors the other converted routes.
  const [isEditMode, setIsEditMode] = useState(false)

  // Per-section manifest state. Each section gets its own localStorage key
  // (`skills-<slug>`) so layout state doesn't bleed across sections.
  const [summaryManifest, setSummaryManifest] = useManifestState({
    storageKey: 'skills-summary',
    defaultManifest: SKILLS_SUMMARY_DEFAULT_MANIFEST,
  })
  const [mcpManifest, setMcpManifest] = useManifestState({
    storageKey: 'skills-mcp',
    defaultManifest: SKILLS_MCP_DEFAULT_MANIFEST,
  })
  const [registryManifest, setRegistryManifest] = useManifestState({
    storageKey: 'skills-registry',
    defaultManifest: SKILLS_REGISTRY_DEFAULT_MANIFEST,
  })

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={(): void => setIsEditMode((previous) => !previous)}
          aria-pressed={isEditMode}
          className="shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
        >
          {isEditMode ? 'Done' : 'Edit layout'}
        </button>
      </div>

      <RegistryCardGrid
        manifest={summaryManifest}
        onManifestChange={setSummaryManifest}
        isEditMode={isEditMode}
      />

      <RegistryCardGrid
        manifest={mcpManifest}
        onManifestChange={setMcpManifest}
        isEditMode={isEditMode}
      />

      <RegistryCardGrid
        manifest={registryManifest}
        onManifestChange={setRegistryManifest}
        isEditMode={isEditMode}
      />
    </div>
  )
}
