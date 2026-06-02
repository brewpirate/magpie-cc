import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { TerminalAuthModeSchema, TotpSessionSchema } from '@helios/core'
import type { OpenAPIHono } from '@hono/zod-openapi'
import { newMemoryDb } from '../db'
import { setTotpSecret } from '../lib/totp'
import { terminalRouter } from '../routes/terminal'

let db: Database
let app: OpenAPIHono

beforeEach(() => {
  db = newMemoryDb()
  app = terminalRouter(db)
})

function get(path: string): Promise<Response> {
  return Promise.resolve(app.fetch(new Request(`http://localhost${path}`)))
}

function postJson(path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    ),
  )
}

describe('GET /terminal/config', () => {
  test("auth 'none' when no secret, 'totp' once configured", async () => {
    const before = await get('/terminal/config')
    expect(before.status).toBe(200)
    expect(TerminalAuthModeSchema.parse(await before.json()).authMode).toBe('none')

    setTotpSecret(db, 'JBSWY3DPEHPK3PXP')
    const after = await get('/terminal/config')
    expect(TerminalAuthModeSchema.parse(await after.json()).authMode).toBe('totp')
  })
})

describe('GET /terminal/totp/status', () => {
  test('reports configured flag', async () => {
    const before = await get('/terminal/totp/status')
    expect(((await before.json()) as { configured: boolean }).configured).toBe(
      false,
    )
    setTotpSecret(db, 'JBSWY3DPEHPK3PXP')
    const after = await get('/terminal/totp/status')
    expect(((await after.json()) as { configured: boolean }).configured).toBe(
      true,
    )
  })
})

describe('POST /terminal/totp/setup', () => {
  test('returns a secret + provisioning uri without persisting', async () => {
    const res = await app.fetch(
      new Request('http://localhost/terminal/totp/setup', { method: 'POST' }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { secret: string; uri: string }
    expect(body.secret.length).toBeGreaterThan(0)
    expect(body.uri).toContain('otpauth://')
    // setup must NOT persist — status stays unconfigured.
    const status = await get('/terminal/totp/status')
    expect(((await status.json()) as { configured: boolean }).configured).toBe(
      false,
    )
  })
})

describe('POST /terminal/totp/confirm', () => {
  test('400 when the code does not verify against the secret', async () => {
    const res = await postJson('/terminal/totp/confirm', {
      secret: 'JBSWY3DPEHPK3PXP',
      code: '000000',
    })
    expect(res.status).toBe(400)
  })

  test('400 (request validation) when body is missing fields', async () => {
    const res = await postJson('/terminal/totp/confirm', { secret: 'x' })
    expect(res.status).toBe(400)
  })
})

describe('POST /terminal/totp/disable', () => {
  test('clears the secret and returns ok', async () => {
    setTotpSecret(db, 'JBSWY3DPEHPK3PXP')
    const res = await app.fetch(
      new Request('http://localhost/terminal/totp/disable', { method: 'POST' }),
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true)
    const status = await get('/terminal/totp/status')
    expect(((await status.json()) as { configured: boolean }).configured).toBe(
      false,
    )
  })
})

describe('POST /terminal/totp/verify', () => {
  test('401 when no secret is configured', async () => {
    const res = await postJson('/terminal/totp/verify', { code: '000000' })
    expect(res.status).toBe(401)
  })

  test('401 when the code is invalid for the configured secret', async () => {
    setTotpSecret(db, 'JBSWY3DPEHPK3PXP')
    const res = await postJson('/terminal/totp/verify', { code: '000000' })
    expect(res.status).toBe(401)
  })

  test('400 (request validation) when body is missing the code field', async () => {
    const res = await postJson('/terminal/totp/verify', {})
    expect(res.status).toBe(400)
  })

  // The 200 path issues a TotpSession; asserting its shape requires a valid
  // live code (no code-generator is exported), so this documents the contract
  // the route now references rather than driving it end-to-end.
  test('TotpSessionSchema is the documented 200 contract', () => {
    const parsed = TotpSessionSchema.safeParse({
      token: 'abc',
      expiresAt: new Date().toISOString(),
    })
    expect(parsed.success).toBe(true)
  })
})
