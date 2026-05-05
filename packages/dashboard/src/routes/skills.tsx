import { createFileRoute } from '@tanstack/react-router'
import { MCPPanel } from '@/components/panels/skills/MCPPanel'
import { ContextHealthCard } from '@/components/panels/skills/ContextHealthCard'
import { McpUsageTreemap } from '@/components/panels/skills/McpUsageTreemap'
import { SkillCostCard } from '@/components/panels/skills/SkillCostCard'
import { SkillHealthCard } from '@/components/panels/skills/SkillHealthCard'
import { SkillsRegistry } from '@/components/panels/skills/SkillsRegistry'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'

export const Route = createFileRoute('/skills')({
  component: SkillsPage,
})

function SkillsPage() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SkillCostCard />
        <ContextHealthCard />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SkillHealthCard />
        <McpUsageTreemap />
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
