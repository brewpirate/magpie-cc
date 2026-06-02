import { useQueryClient } from '@tanstack/react-query'
import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { QuickCaptureModal } from '@/components/field-notes/QuickCaptureModal'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { CommandPalette } from './CommandPalette'
import { FilterBarProvider } from './FilterBarContext'
import { Sidebar } from './Sidebar'

/**
 * Root layout shell wrapping every page. Owns the global keyboard shortcuts
 * (⌘/Ctrl-K command palette, ⌘/Ctrl-D quick capture — suppressed while typing
 * in inputs) and the `field-notes:open-capture` event bridge, and nests the app in
 * the tooltip and filter-bar providers alongside the Sidebar, CommandPalette,
 * and QuickCaptureModal so each page renders only its own content.
 */
export function AppShell({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [captureOpen, setCaptureOpen] = useState(false)
  const queryClient = useQueryClient()

  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault()
      setPaletteOpen((open) => !open)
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
    return (): void => window.removeEventListener('keydown', onKeyDown)
  }, [onKeyDown])

  useEffect(() => {
    const handler = (): void => setCaptureOpen(true)
    window.addEventListener('field-notes:open-capture', handler)
    return (): void =>
      window.removeEventListener('field-notes:open-capture', handler)
  }, [])

  return (
    <TooltipProvider>
      <div className="flex min-h-screen bg-background">
        <Sidebar
          onOpenPalette={(): void => setPaletteOpen(true)}
          onOpenCapture={(): void => setCaptureOpen(true)}
        />
        {/* Content column offset by sidebar width */}
        {/* min-w-0 lets this flex child shrink below its content's intrinsic
            width — without it, routes containing a fixed-width child (e.g. the
            projects master list) push the column past the viewport. */}
        <div className="flex min-h-screen min-w-0 flex-1 flex-col pl-[200px]">
          <FilterBarProvider>
            <main className="mx-auto w-full max-w-screen-2xl flex-1 animate-fade-in px-6 py-6">
              {children}
            </main>
          </FilterBarProvider>
        </div>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={(): void => setPaletteOpen(false)}
      />
      <QuickCaptureModal
        open={captureOpen}
        onClose={(): void => setCaptureOpen(false)}
        onSaved={(result: { date: string; time: string }): void => {
          queryClient.invalidateQueries({ queryKey: ['field-notes-entries'] })
          queryClient.invalidateQueries({ queryKey: ['field-notes-entry'] })
          window.dispatchEvent(
            new CustomEvent('field-notes:saved', { detail: result }),
          )
        }}
      />
    </TooltipProvider>
  )
}
