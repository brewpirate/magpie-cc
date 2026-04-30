import { cn } from "./utils";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse bg-surface-2 rounded", className)} />;
}

export function SkeletonCard() {
  return (
    <div className="bg-surface border border-border rounded-card p-6 space-y-3">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-8 w-16" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-3/4" />
    </div>
  );
}

export function EmptyState({ message, detail }: { message: string; detail?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <p className="text-sm text-text-dim">{message}</p>
      {detail && <p className="mt-1 text-xs text-text-subtle max-w-xs">{detail}</p>}
    </div>
  );
}
