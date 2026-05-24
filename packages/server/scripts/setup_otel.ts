#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

const CC_DIR: string = process.env.CC_DIR ?? join(homedir(), '.claude')
const PORT: string = process.env.PORT ?? '8765'
const SETTINGS_PATH = join(CC_DIR, 'settings.json')
const ENDPOINT = `http://127.0.0.1:${PORT}`

// Load existing settings
let settings: Record<string, unknown> = {}
if (existsSync(SETTINGS_PATH)) {
  try {
    settings = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8')) as Record<
      string,
      unknown
    >
  } catch {
    process.exit(1)
  }
} else {
  mkdirSync(CC_DIR, { recursive: true })
}

// Check for existing OTEL config
const env = (settings.env as Record<string, string> | undefined) ?? {}
if (env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  const proceed = prompt('Overwrite? (y/N): ')
  if (proceed?.toLowerCase() !== 'y') {
    process.exit(0)
  }
}

const confirm = prompt(`Add OTEL config pointing to ${ENDPOINT}? (Y/n): `)
if (confirm?.toLowerCase() === 'n') {
  process.exit(0)
}

settings.env = {
  ...env,
  OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
  OTEL_SERVICE_NAME: 'claude-code',
}

writeFileSync(SETTINGS_PATH, `${JSON.stringify(settings, null, 2)}\n`)
