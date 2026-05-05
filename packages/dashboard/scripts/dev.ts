/// <reference types="bun" />
// @ts-expect-error — Bun resolves HTML imports for fullstack routes; tsc lacks declaration
import indexHtml from '../index.html'

const rootDir = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const DEV_PORT = 5173
const API_ORIGIN = 'http://127.0.0.1:8765'
const BUN_EXECUTABLE = process.execPath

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

async function proxyToApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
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
