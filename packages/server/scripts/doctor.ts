#!/usr/bin/env bun
import { spawnSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

const SECONDS_PER_HOUR = 3600
const MS_PER_SECOND = 1000

const PORT: string = process.env.PORT ?? '8765'
const CC_DIR: string = process.env.CC_DIR ?? join(homedir(), '.claude')
const DB_PATH: string =
  process.env.DB_PATH ?? join(homedir(), '.claude', 'command-centre.db')

let ok = true
function pass(_msg: string): void {}
function fail(_msg: string): void {
  ok = false
}
function warn(_msg: string): void {}

// 1. Bun version
const bunVer: string = Bun.version
const [majorVersion = 0, minorVersion = 0] = bunVer.split('.').map(Number)
if (majorVersion > 1 || (majorVersion === 1 && minorVersion >= 1)) {
  pass(`Bun ${bunVer}`)
} else {
  fail(`Bun ${bunVer} — requires ≥1.1`)
}

// 2. Server reachable
try {
  const response = await fetch(`http://127.0.0.1:${PORT}/api/health`)
  if (response.ok) {
    const _data = (await response.json()) as { ok: boolean }
    pass(`Server reachable at :${PORT}`)
    // 3. System health
    try {
      const health = (await fetch(
        `http://127.0.0.1:${PORT}/api/system/health`,
      ).then((healthResponse) => healthResponse.json())) as Record<
        string,
        unknown
      >
      const drops = (health.otel_drops_total as number) ?? 0
      if (drops > 0) warn(`OTEL drops: ${drops} — check attribute schema`)
      else pass('OTEL drops: 0')

      const lastEvent = health.otel_last_event_at as string | null
      if (!lastEvent) {
        warn('No OTEL events yet — is OTEL enabled in ~/.claude/settings.json?')
      } else {
        const age = (Date.now() - new Date(lastEvent).getTime()) / MS_PER_SECOND
        if (age < SECONDS_PER_HOUR)
          pass(`Last OTEL event: ${Math.round(age)}s ago`)
        else
          warn(
            `Last OTEL event: ${Math.round(age / SECONDS_PER_HOUR)}h ago — Claude Code may not be running`,
          )
      }
    } catch {
      warn('Could not fetch /api/system/health')
    }
  } else {
    fail(`Server returned ${response.status}`)
  }
} catch {
  fail(`Server not reachable at :${PORT} — run: ./cc start`)
}

// 4. DB file
if (existsSync(DB_PATH)) {
  pass(`Database exists: ${DB_PATH}`)
} else {
  warn(`Database not found at ${DB_PATH} — will be created on first start`)
}

// 5. OTEL in settings
const settingsPath = join(CC_DIR, 'settings.json')
if (existsSync(settingsPath)) {
  try {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<
      string,
      unknown
    >
    const otel = (
      settings as Record<string, Record<string, string> | undefined>
    ).env
    if (otel?.OTEL_EXPORTER_OTLP_ENDPOINT) {
      pass(`OTEL endpoint: ${otel.OTEL_EXPORTER_OTLP_ENDPOINT}`)
    } else {
      warn('OTEL not configured in settings.json — run: ./cc setup-otel')
    }
  } catch {
    warn(`Could not parse ${settingsPath}`)
  }
} else {
  warn(`~/.claude/settings.json not found`)
}

// 6. Session count
try {
  const sessRes = await fetch(`http://127.0.0.1:${PORT}/api/sessions`)
  if (sessRes.ok) {
    const data = (await sessRes.json()) as { total: number }
    if (data.total > 0) pass(`Sessions in DB: ${data.total}`)
    else warn('No sessions in DB yet — run: ./cc sync')
  }
} catch {
  /* server already flagged */
}

// 7. Dispatcher: check for stale PID file
const PID_DIR = join(homedir(), '.claude', 'command-centre-pids')
try {
  const pidFile = join(PID_DIR, 'mission-control.pid')
  if (existsSync(pidFile)) {
    const pid = parseInt(readFileSync(pidFile, 'utf8').trim(), 10)
    try {
      process.kill(pid, 0) // signal 0 = existence check
      pass(`Dispatcher running (PID ${pid})`)
    } catch {
      warn(
        `Stale dispatcher PID file (${pid} not running) — safe to delete: ${pidFile}`,
      )
    }
  } else {
    warn(
      'Dispatcher not running — tasks will queue but not execute until started',
    )
  }
} catch {
  /* PID dir may not exist yet */
}

// 8. claude CLI on PATH
{
  const which = spawnSync('which', ['claude'], { encoding: 'utf8' })
  if (which.status === 0 && which.stdout.trim()) {
    pass(`claude CLI on PATH: ${which.stdout.trim()}`)
  } else {
    warn(
      'claude CLI not on PATH — dispatcher cannot spawn tasks. Install from https://claude.com/claude-code',
    )
  }
}

// 9. systemd user services
if (spawnSync('which', ['systemctl'], { encoding: 'utf8' }).status === 0) {
  const unit = 'com.commandcentre.dashboard'
  const probe = spawnSync(
    'systemctl',
    ['--user', 'is-active', `${unit}.service`],
    { encoding: 'utf8' },
  )
  const state = probe.stdout.trim()
  if (state === 'active') pass(`systemd: ${unit} active`)
  else if (state === 'inactive')
    warn(
      `systemd: ${unit} inactive — start with: systemctl --user start ${unit}`,
    )
  else if (state === 'failed')
    fail(`systemd: ${unit} failed — see: journalctl --user -u ${unit}`)
  else warn(`systemd: ${unit} not installed (state: ${state || 'unknown'})`)
} else {
  warn(
    'systemctl not available — skipping service checks (manual start via ./cc start)',
  )
}

process.exit(ok ? 0 : 1)
