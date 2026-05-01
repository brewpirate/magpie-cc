import React, { useState, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Nav } from "./Nav";
import { CommandPalette } from "./CommandPalette";
import { QuickCaptureModal } from "@/components/diary/QuickCaptureModal";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const queryClient = useQueryClient();

  // ⌘K opens the command palette; ⌘D opens diary Quick capture.
  // Skip ⌘D when the active element is a textarea/input/contentEditable so
  // typing in a form field stays normal. Browser intercepts ⌘D for bookmarks
  // by default — preventDefault wins because we attach a keydown listener
  // before the browser's bookmark binding fires.
  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      setPaletteOpen((v) => !v);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "d") {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const editable = target?.isContentEditable;
      if (tag === "TEXTAREA" || tag === "INPUT" || editable) return;
      e.preventDefault();
      setCaptureOpen(true);
      return;
    }
    if (e.key === "Escape") {
      setPaletteOpen(false);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);

  return (
    <div className="flex flex-col min-h-screen bg-bg">
      <Nav
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenCapture={() => setCaptureOpen(true)}
      />
      <main className="flex-1 max-w-screen-2xl mx-auto w-full px-6 py-6 animate-fade-in">
        {children}
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <QuickCaptureModal
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onSaved={() => {
          // Refresh diary data so /diary picks up the new entry without manual reload
          queryClient.invalidateQueries({ queryKey: ["diary-entries"] });
          queryClient.invalidateQueries({ queryKey: ["diary-entry"] });
        }}
      />
    </div>
  );
}
