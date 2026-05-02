// Client-side cron helper — mirrors src/lib/scheduler.ts (same grammar: M H * * DOW)
const CRON_RE = /^(\d+)\s+(\d+)\s+\*\s+\*\s+([\d,]+)$/

export function parseCron(cron: string) {
  const m = CRON_RE.exec(cron.trim())
  if (!m) return null
  const minute = parseInt(m[1], 10)
  const hour = parseInt(m[2], 10)
  const dows = m[3].split(',').map(Number)
  if (minute > 59 || hour > 23 || dows.some((d) => d > 6)) return null
  return { minute, hour, dows }
}

export function nextFireAt(cron: string, from: Date = new Date()): Date | null {
  const parsed = parseCron(cron)
  if (!parsed) return null
  const { minute, hour, dows } = parsed
  const candidate = new Date(from)
  candidate.setSeconds(0, 0)
  candidate.setMinutes(candidate.getMinutes() + 1)
  for (let i = 0; i < 8 * 24 * 60; i++) {
    if (
      dows.includes(candidate.getDay()) &&
      candidate.getHours() === hour &&
      candidate.getMinutes() === minute
    ) {
      return candidate
    }
    candidate.setMinutes(candidate.getMinutes() + 1)
  }
  return null
}
