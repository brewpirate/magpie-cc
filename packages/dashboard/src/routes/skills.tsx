import { createFileRoute } from '@tanstack/react-router'
import type React from 'react'
import { ContextHealthCard } from '@/components/panels/skills/ContextHealthCard'
import { MCPPanel } from '@/components/panels/skills/MCPPanel'
import { SkillCostCard } from '@/components/panels/skills/SkillCostCard'
import { SkillsRegistry } from '@/components/panels/skills/SkillsRegistry'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'

export const Route = createFileRoute('/skills')({
  component: SkillsPage,
})

/**
 * Renders the /skills screen: skill cost and context-health summaries up top,
 * with collapsible sections for the MCP server inventory and the skills
 * registry below.
 */
function SkillsPage(): React.ReactElement {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SkillCostCard />
        <ContextHealthCard />
      </div>

      <CollapsibleSection id="mcp-servers" title="MCP Servers">
        <MCPPanel />
      </CollapsibleSection>

      <CollapsibleSection id="skills-registry" title="Skills Registry">
        <SkillsRegistry />
      </CollapsibleSection>
    </div>
  )
}
