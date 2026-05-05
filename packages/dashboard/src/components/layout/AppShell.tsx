import { useQueryClient } from '@tanstack/react-query'
import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { QuickCaptureModal } from '@/components/diary/QuickCaptureModal'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { CommandPalette } from './CommandPalette'
import { Nav } from './Nav'

export function AppShell({ children }: { children: React.ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [captureOpen, setCaptureOpen] = useState(false)
  const queryClient = useQueryClient()

  // ⌘K opens the command palette; ⌘D opens diary Quick capture.
  // Skip ⌘D when the active element is a textarea/input/contentEditable so
  // typing in a form field stays normal. Browser intercepts ⌘D for bookmarks
  // by default — preventDefault wins because we attach a keydown listener
  // before the browser's bookmark binding fires.
  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault()
      setPaletteOpen((v) => !v)
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'd') {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      const editable = target?.isContentEditable
      if (tag === 'TEXTAREA' || tag === 'INPUT' || editable) return
      e.preventDefault()
      setCaptureOpen(true)
      return
    }
    if (e.key === 'Escape') {
      setPaletteOpen(false)
    }
  }, [])

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onKeyDown])

  // Pages emit `diary:open-capture` when they want to surface the global
  // capture modal (e.g., the /diary page's "Quick capture" button). Keeps
  // the modal a single AppShell-level singleton with no prop drilling.
  useEffect(() => {
    const handler = () => setCaptureOpen(true)
    window.addEventListener('diary:open-capture', handler)
    return () => window.removeEventListener('diary:open-capture', handler)
  }, [])

  return (
    <TooltipProvider>
      <div className="flex min-h-screen flex-col bg-background">
        <Nav
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenCapture={() => setCaptureOpen(true)}
        />
        <main className="mx-auto w-full max-w-screen-2xl flex-1 animate-fade-in px-6 py-6">
          {children}
        </main>
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
        />
        <QuickCaptureModal
          open={captureOpen}
          onClose={() => setCaptureOpen(false)}
          onSaved={(result) => {
            // Refresh diary data so /diary picks up the new entry without manual reload
            queryClient.invalidateQueries({ queryKey: ['diary-entries'] })
            queryClient.invalidateQueries({ queryKey: ['diary-entry'] })
            // Notify /diary (if mounted) so it can jump to today's entry. Listener
            // lives in routes/diary.tsx; window-level dispatch keeps AppShell
            // ignorant of who's listening.
            window.dispatchEvent(
              new CustomEvent('diary:saved', { detail: result }),
            )
          }}
        />
      </div>
    </TooltipProvider>
  )
}
