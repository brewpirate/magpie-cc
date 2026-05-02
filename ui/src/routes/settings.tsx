import { createFileRoute } from "@tanstack/react-router";
import { ClaudeSettingsPage } from "@/components/panels/ClaudeSettingsPage";

export const Route = createFileRoute("/settings")({
  component: ClaudeSettingsPage,
});
