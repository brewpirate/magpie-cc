import { AlertCircle } from "lucide-react";

export function PanelError({ error, label }: { error: unknown; label?: string }) {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Request failed";
  return (
    <div className="flex items-start gap-2 p-3 rounded-lg bg-status-red/10 border border-status-red/30 text-xs text-status-red">
      <AlertCircle size={14} className="shrink-0 mt-0.5" />
      <div className="font-mono break-all">
        {label ? `${label}: ` : ""}
        {msg}
      </div>
    </div>
  );
}
