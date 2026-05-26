import { useState } from 'react'
import { dashboardTheme } from '@/lib/storage-keys'

/**
 * Discriminator for the dashboard's color scheme. Persisted in
 * localStorage via {@link dashboardTheme}; applied to `<html>` as a
 * `dark` class so Tailwind's `dark:` variants take effect.
 */
export type Theme = 'light' | 'dark'

function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

/** Reads and persists the active theme. Defaults to dark if no preference is saved. */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setThemeState] = useState<Theme>(
    () => dashboardTheme.get() ?? 'dark',
  )

  function toggleTheme(): void {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    dashboardTheme.set(next)
    applyTheme(next)
    setThemeState(next)
  }

  return { theme, toggleTheme }
}
