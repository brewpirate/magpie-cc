import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import {
  INTERVAL_MIN_MS,
  OpsConfigSchema,
  REFRESH_BUCKET_DEFAULTS_MS,
  SERVER_TASK_DEFAULTS_MS,
} from '@magpie/core'
import type { OpenAPIHono } from '@hono/zod-openapi'
import { newMemoryDb } from '../db'
import { createOpsConfig } from '../lib/config/ops-config'
import { writeSystemStateValue } from '../lib/system-state'
import { configRouter } from '../routes/config'

let db: Database

beforeEach(() => {
  db = newMemoryDb()
})

describe('createOpsConfig — resolution & precedence', () => {
  test('fresh db resolves to the core defaults', () => {
    const opsConfig = createOpsConfig(db)
    const resolved = opsConfig.read()
    expect(resolved.refreshBuckets).toEqual(REFRESH_BUCKET_DEFAULTS_MS)
    // sync's default flows through config.syncIntervalMs, which equals the
    // core default when CC_SYNC_INTERVAL is unset.
    expect(resolved.serverTasks.scheduleMaterialize).toBe(
      SERVER_TASK_DEFAULTS_MS.scheduleMaterialize,
    )
    expect(resolved.serverTasks.sync).toBe(SERVER_TASK_DEFAULTS_MS.sync)
  })

  test('a system_state override wins over the default', () => {
    const opsConfig = createOpsConfig(db)
    opsConfig.write({ refreshBuckets: { live: 7000 } })
    expect(opsConfig.read().refreshBuckets.live).toBe(7000)
    // unaffected buckets keep their defaults
    expect(opsConfig.read().refreshBuckets.dashboards).toBe(
      REFRESH_BUCKET_DEFAULTS_MS.dashboards,
    )
  })

  test('an override is durable — a fresh store reads it back from system_state', () => {
    createOpsConfig(db).write({ serverTasks: { retention: 3_600_000 } })
    const reopened = createOpsConfig(db)
    expect(reopened.read().serverTasks.retention).toBe(3_600_000)
  })

  test('env (CC_SYNC_INTERVAL) sits between override and default for sync', () => {
    const originalEnv = process.env.CC_SYNC_INTERVAL
    try {
      // env value (seconds) → 90_000 ms beats the 120_000 core default
      process.env.CC_SYNC_INTERVAL = '90'
      expect(createOpsConfig(db).read().serverTasks.sync).toBe(90_000)

      // a stored override then beats env
      const opsConfig = createOpsConfig(db)
      opsConfig.write({ serverTasks: { sync: 200_000 } })
      expect(opsConfig.read().serverTasks.sync).toBe(200_000)
    } finally {
      if (originalEnv === undefined) delete process.env.CC_SYNC_INTERVAL
      else process.env.CC_SYNC_INTERVAL = originalEnv
    }
  })

  test('a non-integer stored value falls back to the default', () => {
    // writeSystemStateValue bypasses the bounded PUT schema, so this is the
    // only way a garbage value lands — readIntSetting must tolerate it.
    writeSystemStateValue(db, 'ops_config:refresh_lists', 'not-a-number')
    expect(createOpsConfig(db).read().refreshBuckets.lists).toBe(
      REFRESH_BUCKET_DEFAULTS_MS.lists,
    )
  })
})

describe('GET/PUT /config/ops', () => {
  let app: OpenAPIHono

  beforeEach(() => {
    app = configRouter(db, createOpsConfig(db))
  })

  function getOps(): Promise<Response> {
    return Promise.resolve(app.fetch(new Request('http://localhost/ops')))
  }

  function putOps(body: unknown): Promise<Response> {
    return Promise.resolve(
      app.fetch(
        new Request('http://localhost/ops', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      ),
    )
  }

  test('GET returns the resolved config matching the schema', async () => {
    const res = await getOps()
    expect(res.status).toBe(200)
    const parsed = OpsConfigSchema.parse(await res.json())
    expect(parsed.refreshBuckets.live).toBe(REFRESH_BUCKET_DEFAULTS_MS.live)
  })

  test('PUT persists and returns the full resolved config', async () => {
    const res = await putOps({ anthropic: { rateLimitPerMin: 25 } })
    expect(res.status).toBe(200)
    const parsed = OpsConfigSchema.parse(await res.json())
    expect(parsed.anthropic.rateLimitPerMin).toBe(25)
    // GET on the same router reflects the persisted change
    const after = OpsConfigSchema.parse(await (await getOps()).json())
    expect(after.anthropic.rateLimitPerMin).toBe(25)
  })

  test('PUT rejects an out-of-bounds interval with 400', async () => {
    const res = await putOps({ refreshBuckets: { live: INTERVAL_MIN_MS - 1 } })
    expect(res.status).toBe(400)
  })
})
