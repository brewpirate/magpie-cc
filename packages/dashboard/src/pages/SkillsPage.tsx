import { MCPPanel } from '@/components/panels/MCPPanel'
import {
  ContextHealthCard,
  SkillCostCard,
  SkillsRegistry,
} from '@/components/panels/SkillsPanels'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'

export function SkillsPage() {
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
