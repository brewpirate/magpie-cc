import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0a0a0f',
        surface: '#12121a',
        'surface-2': '#1a1a27',
        border: '#2a2a3d',
        'border-glow': '#3d3d5c',
        text: '#e8e8f0',
        'text-dim': '#8888a0',
        'text-subtle': '#5a5a70',
        accent: '#4d7cff',
        'accent-purple': '#8b5cf6',
        'status-green': '#10b981',
        'status-amber': '#f59e0b',
        'status-red': '#ef4444',
        'status-cyan': '#06b6d4',
        'status-orange': '#f97316',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      borderRadius: {
        card: '14px',
      },
      backgroundImage: {
        'accent-gradient': 'linear-gradient(135deg, #4d7cff, #8b5cf6)',
      },
      animation: {
        'fade-in': 'fadeIn 300ms ease-out',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
} satisfies Config
