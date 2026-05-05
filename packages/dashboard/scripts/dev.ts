import { watch } from 'node:fs'
import { resolve } from 'node:path'

type WsProxyData = { upstreamUrl: string; upstream: WebSocket | null }

const rootDir = resolve(import.meta.dir, '..')
const distDir = resolve(rootDir, 'dist')
const DEV_PORT = 5173
const API_ORIGIN = 'http://127.0.0.1:8765'

let buildVersion = 0
let buildPending = false

const buildSubscribers = new Set<ReadableStreamDefaultController<Uint8Array>>()

function notifyBuildSubscribers(): void {
  const payload = new TextEncoder().encode(`data: ${buildVersion}\n\n`)
  for (const controller of buildSubscribers) {
    try {
      controller.enqueue(payload)
    } catch {
      buildSubscribers.delete(controller)
    }
  }
}

async function runBuild(): Promise<void> {
  if (buildPending) return
  buildPending = true
  try {
    const proc = Bun.spawn([process.execPath, 'scripts/build-once.ts'], {
      cwd: rootDir,
      stdout: 'inherit',
      stderr: 'pipe',
    })
    const [stderrText] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    if (proc.exitCode === 0) {
      buildVersion++
      console.log(`[dev] Built (v${buildVersion})`)
      notifyBuildSubscribers()
    } else {
      process.stderr.write(stderrText)
      console.error('[dev] Build failed — check output above')
    }
  } finally {
    buildPending = false
  }
}

function debounce(fn: () => void, delayMs: number): () => void {
  let timer: ReturnType<typeof setTimeout>
  return () => {
    clearTimeout(timer)
    timer = setTimeout(fn, delayMs)
  }
}

// Generate route tree before first build
console.log('[dev] Generating routes...')
const generateProc = Bun.spawn([process.execPath, 'x', 'tsr', 'generate'], {
  cwd: rootDir,
  stdout: 'inherit',
  stderr: 'inherit',
})
await generateProc.exited

await runBuild()

// Keep route tree up to date while developing
const tsrProc = Bun.spawn([process.execPath, 'x', 'tsr', 'watch'], {
  cwd: rootDir,
  stdout: 'inherit',
  stderr: 'inherit',
})

const debouncedBuild = debounce(() => {
  void runBuild()
}, 200)

// Watch source files — exclude routeTree.gen.ts to avoid a rebuild loop
watch(resolve(rootDir, 'src'), { recursive: true }, (_event, filename) => {
  if (typeof filename === 'string' && filename.endsWith('routeTree.gen.ts'))
    return
  debouncedBuild()
})
watch(resolve(rootDir, 'index.html'), () => debouncedBuild())
watch(resolve(rootDir, 'tailwind.config.ts'), () => debouncedBuild())

const DEV_RELOAD_SCRIPT = `<script>
!(function(){
  let knownBuildId=null;
  function connect(){
    const es=new EventSource('/.build-updates');
    es.onmessage=function(e){
      const buildId=e.data.trim();
      if(knownBuildId===null){knownBuildId=buildId;return;}
      if(buildId!==knownBuildId){location.reload();}
    };
    es.onerror=function(){
      es.close();
      setTimeout(connect,2000);
    };
  }
  connect();
})();
</script>`

const server = Bun.serve<WsProxyData>({
  port: DEV_PORT,
  websocket: {
    open(ws) {
      const upstream = new WebSocket(ws.data.upstreamUrl)
      upstream.binaryType = 'arraybuffer'
      ws.data.upstream = upstream
      upstream.onmessage = (event) => {
        try {
          ws.send(
            event.data instanceof ArrayBuffer
              ? new Uint8Array(event.data)
              : (event.data as string),
          )
        } catch {
          /* client gone */
        }
      }
      upstream.onclose = (event) => {
        try {
          ws.close(event.code, event.reason)
        } catch {
          /* ignore */
        }
      }
      upstream.onerror = () => {
        try {
          ws.close(1011, 'upstream error')
        } catch {
          /* ignore */
        }
      }
    },
    message(ws, msg) {
      const upstream = ws.data.upstream
      if (upstream?.readyState === WebSocket.OPEN) {
        upstream.send(msg)
      }
    },
    close(ws) {
      try {
        ws.data.upstream?.close()
      } catch {
        /* ignore */
      }
    },
  },
  async fetch(request) {
    const url = new URL(request.url)

    // SSE build-reload — pushes one event per successful build, eliminating polling
    if (url.pathname === '/.build-updates') {
      let controller!: ReadableStreamDefaultController<Uint8Array>
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c
          buildSubscribers.add(controller)
          controller.enqueue(
            new TextEncoder().encode(`data: ${buildVersion}\n\n`),
          )
        },
        cancel() {
          buildSubscribers.delete(controller)
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      })
    }

    // API proxy — body is streamed so SSE endpoints (/api/firehose, session streams) work
    if (url.pathname.startsWith('/api') || url.pathname.startsWith('/v1')) {
      const upstream = await fetch(
        `${API_ORIGIN}${url.pathname}${url.search}`,
        {
          method: request.method,
          headers: request.headers,
          body:
            request.method !== 'GET' && request.method !== 'HEAD'
              ? request.body
              : undefined,
        },
      )
      return new Response(upstream.body, {
        status: upstream.status,
        headers: upstream.headers,
      })
    }

    // WebSocket proxy — forward /ws/terminal to the backend
    if (url.pathname === '/ws/terminal') {
      const upstreamUrl = `ws://127.0.0.1:8765${url.pathname}${url.search}`
      const upgraded = server.upgrade(request, {
        data: { upstreamUrl, upstream: null },
      })
      if (upgraded) return undefined
      return new Response('WebSocket upgrade failed', { status: 426 })
    }

    // Static files from dist/ (public/ assets were copied there during build)
    const pathname = url.pathname === '/' ? '/index.html' : url.pathname
    const file = Bun.file(resolve(distDir, pathname.slice(1)))
    if (await file.exists()) {
      if (pathname === '/index.html') {
        const html = await file.text()
        return new Response(
          html.replace('</body>', `${DEV_RELOAD_SCRIPT}</body>`),
          {
            headers: { 'Content-Type': 'text/html' },
          },
        )
      }
      return new Response(file)
    }

    // SPA fallback — let TanStack Router handle client-side routing
    const indexFile = Bun.file(resolve(distDir, 'index.html'))
    const html = await indexFile.text()
    return new Response(
      html.replace('</body>', `${DEV_RELOAD_SCRIPT}</body>`),
      {
        headers: { 'Content-Type': 'text/html' },
      },
    )
  },
})

console.log(`[dev] Dashboard  http://localhost:${server.port}`)
console.log(`[dev] API proxy  ${API_ORIGIN}`)

process.on('SIGINT', () => {
  tsrProc.kill()
  server.stop()
  process.exit(0)
})
