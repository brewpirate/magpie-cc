import React, { useState, useEffect, useCallback } from "react";
import { Nav } from "./Nav";
import { CommandPalette } from "./CommandPalette";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      setPaletteOpen((v) => !v);
    }
    if (e.key === "Escape") setPaletteOpen(false);
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);

  return (
    <div className="flex flex-col min-h-screen bg-bg">
      <Nav onOpenPalette={() => setPaletteOpen(true)} />
      <main className="flex-1 max-w-screen-2xl mx-auto w-full px-6 py-6 animate-fade-in">
        {children}
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
