import { useAttention } from "@/hooks/useQueries";
import { AlertTriangle } from "lucide-react";

export function AttentionBar() {
  const { data } = useAttention();
  if (!data || data.all_clear) return null;
  return (
    <div className="mb-6 flex items-start gap-3 px-4 py-3 rounded-xl border border-status-red/30 bg-status-red/10 text-status-red animate-fade-in">
      <AlertTriangle size={16} className="shrink-0 mt-0.5" />
      <div className="flex flex-col gap-1">
        {data.issues.map((issue, i) => (
          <span key={i} className="text-sm">{issue.message}</span>
        ))}
      </div>
    </div>
  );
}
