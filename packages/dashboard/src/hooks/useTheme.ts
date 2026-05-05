import { useState } from 'react'

export type Theme = 'light' | 'dark'

const THEME_KEY = 'cc-theme'

function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

/** Reads and persists the active theme. Defaults to dark if no preference is saved. */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setThemeState] = useState<Theme>(() => {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  })

  function toggleTheme(): void {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem(THEME_KEY, next)
    applyTheme(next)
    setThemeState(next)
  }

  return { theme, toggleTheme }
}
