import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ExternalLink, Plus, Search } from "lucide-react";
import { api, type DiaryEntrySummary } from "@/lib/api";
import { QuickCaptureModal } from "@/components/diary/QuickCaptureModal";
import { MOD_KEY } from "@/lib/platform";

export const Route = createFileRoute("/diary")({ component: DiaryPage });

function fmtRelDate(date: string): string {
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  if (date === todayStr) return "Today";
  const yest = new Date(today);
  yest.setDate(yest.getDate() - 1);
  const yStr = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;
  if (date === yStr) return "Yesterday";
  // Format as "Mon, Apr 30"
  const [yr, mo, da] = date.split("-").map(Number) as [number, number, number];
  const d = new Date(yr, mo - 1, da);
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function DiaryPage() {
  const queryClient = useQueryClient();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [captureOpen, setCaptureOpen] = useState(false);
  const [openingEditor, setOpeningEditor] = useState(false);

  const { data: list, isLoading: listLoading, isError: listError, error: listErrorVal } = useQuery({
    queryKey: ["diary-entries"],
    queryFn: () => api.diaryEntries(),
    staleTime: 30_000,
  });

  // Auto-select most recent on first load
  const entries = list?.entries ?? [];
  const effectiveDate = selectedDate ?? entries[0]?.date ?? null;

  const { data: entry, isLoading: entryLoading, isError: entryError, error: entryErrorVal } = useQuery({
    queryKey: ["diary-entry", effectiveDate],
    queryFn: () => api.diaryEntry(effectiveDate!),
    staleTime: 30_000,
    enabled: !!effectiveDate,
  });

  const filtered = useMemo<DiaryEntrySummary[]>(() => {
    if (!search.trim()) return entries;
    const q = search.trim().toLowerCase();
    return entries.filter((e) =>
      e.date.includes(q) || e.preview.toLowerCase().includes(q),
    );
  }, [entries, search]);

  async function handleOpenInEditor() {
    if (!effectiveDate) return;
    setOpeningEditor(true);
    try {
      await api.diaryOpenInEditor(effectiveDate);
    } catch (err) {
      console.error("[diary] open-in-editor failed:", err);
    } finally {
      setOpeningEditor(false);
    }
  }

  function handleCaptureSaved() {
    // Refresh list + currently-shown entry. The new entry lands in today's
    // file; jump to it if it's not what we're looking at.
    queryClient.invalidateQueries({ queryKey: ["diary-entries"] });
    queryClient.invalidateQueries({ queryKey: ["diary-entry"] });
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    setSelectedDate(todayStr);
  }

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
        {/* Sidebar */}
        <aside className="border border-border rounded-xl bg-surface p-3 flex flex-col gap-3 min-h-[60vh] lg:min-h-[80vh]">
          <button
            onClick={() => setCaptureOpen(true)}
            className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-accent/15 border border-accent/40 text-accent hover:bg-accent/20 text-sm font-mono transition-colors"
            title={`Quick capture (${MOD_KEY}+D)`}
          >
            <Plus size={14} /> Quick capture
          </button>

          <div className="relative">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-subtle pointer-events-none" />
            <input
              type="search"
              placeholder="filter dates / preview"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-7 pr-2 py-1.5 text-xs font-mono bg-surface-2 border border-border rounded-lg text-text placeholder:text-text-subtle focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex-1 overflow-y-auto -mx-1 px-1 space-y-1">
            {listLoading && (
              <p className="text-text-dim font-mono text-xs">Loading…</p>
            )}
            {listError && (
              <p className="text-status-red font-mono text-xs">
                Failed: {listErrorVal instanceof Error ? listErrorVal.message : String(listErrorVal)}
              </p>
            )}
            {!listLoading && filtered.length === 0 && (
              <p className="text-text-subtle font-mono text-xs italic">
                No entries yet. Use Quick capture to write your first one.
              </p>
            )}
            {filtered.map((e) => {
              const active = e.date === effectiveDate;
              return (
                <button
                  key={e.date}
                  onClick={() => setSelectedDate(e.date)}
                  className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors ${
                    active ? "bg-surface-2 border border-accent/40" : "hover:bg-surface-2 border border-transparent"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-xs font-mono ${active ? "text-accent" : "text-text"}`}>
                      {fmtRelDate(e.date)}
                    </span>
                    <span className="text-[10px] font-mono text-text-subtle">
                      {e.entry_count} {e.entry_count === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-text-dim truncate mt-0.5" title={e.date}>
                    {e.date}
                  </div>
                  {e.preview && (
                    <div className="text-[11px] text-text-dim line-clamp-2 mt-1">
                      {e.preview}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Entry pane */}
        <main className="border border-border rounded-xl bg-surface p-4 min-h-[60vh] lg:min-h-[80vh]">
          {!effectiveDate && !listLoading && (
            <p className="text-text-subtle font-mono text-sm">
              Select a date from the sidebar, or click Quick capture ({MOD_KEY}+D) to write a new entry.
            </p>
          )}

          {effectiveDate && (
            <>
              <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                <div>
                  <div className="text-xs font-mono text-text-subtle">
                    {fmtRelDate(effectiveDate)}
                  </div>
                  <div className="text-sm font-mono text-text">{effectiveDate}</div>
                </div>
                <button
                  onClick={handleOpenInEditor}
                  disabled={openingEditor}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono text-text-subtle hover:text-text border border-border rounded-lg hover:bg-surface-2 disabled:opacity-50 transition-colors"
                  title="Open this file in your default markdown editor"
                >
                  <ExternalLink size={12} />
                  Open in editor
                </button>
              </div>

              {entryLoading && (
                <p className="text-text-dim font-mono text-sm">Loading…</p>
              )}
              {entryError && (
                <p className="text-status-red font-mono text-sm">
                  Failed: {entryErrorVal instanceof Error ? entryErrorVal.message : String(entryErrorVal)}
                </p>
              )}
              {entry && (
                <article className="prose prose-invert prose-sm max-w-none font-mono">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{entry.content}</ReactMarkdown>
                </article>
              )}
            </>
          )}
        </main>
      </div>

      <QuickCaptureModal
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onSaved={handleCaptureSaved}
      />
    </>
  );
}
