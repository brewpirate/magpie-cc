import { createFileRoute } from '@tanstack/react-router'
import { ClaudeSettingsPage } from '@/pages/ClaudeSettingsPage'

export const Route = createFileRoute('/cc-settings')({
  component: ClaudeSettingsPage,
})
