/// <reference types="bun" />
// @ts-expect-error — Bun resolves HTML imports for fullstack routes; tsc lacks declaration

import * as nodeHttp from 'node:http'
import indexHtml from '../index.html'

const rootDir = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const DEV_PORT = 5173
const API_ORIGIN = 'http://127.0.0.1:8765'
const BUN_EXECUTABLE: string = process.execPath

console.log('[dev] Generating routes...')
const generateProc = Bun.spawn([BUN_EXECUTABLE, 'x', 'tsr', 'generate'], {
  cwd: rootDir,
  stdout: 'inherit',
  stderr: 'inherit',
})
await generateProc.exited

const tsrProc = Bun.spawn([BUN_EXECUTABLE, 'x', 'tsr', 'watch'], {
  cwd: rootDir,
  stdout: 'inherit',
  stderr: 'inherit',
})

function proxySSE(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const upstreamUrl = new URL(`${API_ORIGIN}${url.pathname}${url.search}`)

  // Bun's fetch() buffers SSE responses; use node:http to get true streaming
  return new Promise((resolve, reject) => {
    const nodeRequest = nodeHttp.request(
      {
        hostname: upstreamUrl.hostname,
        port: Number(upstreamUrl.port),
        path: upstreamUrl.pathname + upstreamUrl.search,
        method: request.method,
        headers: Object.fromEntries(request.headers.entries()),
      },
      (nodeResponse) => {
        const stream = new ReadableStream({
          start(controller: ReadableStreamDefaultController): void {
            nodeResponse.on('data', (chunk: Buffer) =>
              controller.enqueue(chunk),
            )
            nodeResponse.on('end', () => controller.close())
            nodeResponse.on('error', (error) => controller.error(error))
          },
          cancel(): void {
            nodeResponse.destroy()
          },
        })
        const headers = new Headers()
        for (const [key, value] of Object.entries(nodeResponse.headers)) {
          if (value !== undefined) {
            headers.set(key, Array.isArray(value) ? value.join(', ') : value)
          }
        }
        resolve(
          new Response(stream, {
            status: nodeResponse.statusCode ?? 200,
            headers,
          }),
        )
      },
    )
    nodeRequest.on('error', reject)
    nodeRequest.end()
  })
}

async function proxyToApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const contentTypeHint = request.headers.get('accept') ?? ''

  // Route SSE requests through node:http to avoid Bun fetch buffering
  if (contentTypeHint.includes('text/event-stream')) {
    return proxySSE(request)
  }

  const upstream = await fetch(`${API_ORIGIN}${url.pathname}${url.search}`, {
    method: request.method,
    headers: request.headers,
    body:
      request.method !== 'GET' && request.method !== 'HEAD'
        ? request.body
        : undefined,
  })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: upstream.headers,
  })
}

const server = Bun.serve({
  port: DEV_PORT,
  idleTimeout: 0,
  routes: {
    '/api/*': proxyToApi,
    '/v1/*': proxyToApi,
    '/*': indexHtml,
  },
  development: { hmr: true, console: true },
})

console.log(`[dev] Dashboard  http://localhost:${server.port}`)
console.log(`[dev] API proxy  ${API_ORIGIN}`)

process.on('SIGINT', () => {
  tsrProc.kill()
  server.stop()
  process.exit(0)
})
