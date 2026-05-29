import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { MagpieCardGrid } from '@/components/magpie/MagpieCardGrid'
import { ContextHealthCard } from '@/components/panels/skills/ContextHealthCard'
import { MCPPanel } from '@/components/panels/skills/MCPPanel'
import { SkillCostCard } from '@/components/panels/skills/SkillCostCard'
import { SkillsRegistry } from '@/components/panels/skills/SkillsRegistry'
import { useManifestState } from '@/hooks/useManifestState'

export const Route = createFileRoute('/skills')({
  component: SkillsPage,
})

/**
 * Empty default manifest shared by every Magpie section on `/skills`.
 * Each migrated panel declares its own `defaultColSpan` so the grid
 * renders them in JSX order with declared spans until the user
 * mutates something via the chrome controls.
 */
const SKILLS_EMPTY_DEFAULT_MANIFEST = [] as const

/**
 * Renders the /skills screen: skill-autonomy + context-health
 * summaries on top, then the MCP server inventory and the skills
 * registry below. The MCP and Registry sections used to wrap in a
 * `CollapsibleSection` for the chrome-level collapse; that affordance
 * now comes from {@link MagpieCard}'s built-in collapse control in
 * the chrome's actions cluster.
 */
function SkillsPage(): React.ReactElement {
  // Per-section manifest state. Each section gets its own
  // localStorage key (`skills-<slug>`) so layout state doesn't bleed
  // across sections; the chrome's collapse control replaces the
  // previous CollapsibleSection wrapper for the MCP / Registry rows.
  const [summaryManifest, setSummaryManifest] = useManifestState({
    storageKey: 'skills-summary',
    defaultManifest: SKILLS_EMPTY_DEFAULT_MANIFEST,
  })
  const [mcpManifest, setMcpManifest] = useManifestState({
    storageKey: 'skills-mcp',
    defaultManifest: SKILLS_EMPTY_DEFAULT_MANIFEST,
  })
  const [registryManifest, setRegistryManifest] = useManifestState({
    storageKey: 'skills-registry',
    defaultManifest: SKILLS_EMPTY_DEFAULT_MANIFEST,
  })

  return (
    <div className="space-y-6">
      <MagpieCardGrid
        manifest={summaryManifest}
        onManifestChange={setSummaryManifest}
      >
        <SkillCostCard id="skills-cost" />
        <ContextHealthCard id="skills-context-health" />
      </MagpieCardGrid>

      <MagpieCardGrid manifest={mcpManifest} onManifestChange={setMcpManifest}>
        <MCPPanel id="skills-mcp-servers" />
      </MagpieCardGrid>

      <MagpieCardGrid
        manifest={registryManifest}
        onManifestChange={setRegistryManifest}
      >
        <SkillsRegistry id="skills-registry" />
      </MagpieCardGrid>
    </div>
  )
}
