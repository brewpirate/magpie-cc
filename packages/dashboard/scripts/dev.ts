import { watch } from 'node:fs'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')
const distDir = resolve(rootDir, 'dist')
const DEV_PORT = 5173
const API_ORIGIN = 'http://127.0.0.1:8765'

let buildVersion = 0
let buildPending = false

async function runBuild(): Promise<void> {
  if (buildPending) return
  buildPending = true
  try {
    const proc = Bun.spawn([process.execPath, 'scripts/build-once.ts'], {
      cwd: rootDir,
      stdout: 'inherit',
      stderr: 'inherit',
    })
    await proc.exited
    if (proc.exitCode === 0) {
      buildVersion++
      console.log(`[dev] Built (v${buildVersion})`)
    } else {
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
!(function(){let v=null;setInterval(async()=>{try{
  const r=await fetch('/.build-id',{cache:'no-store'});
  const n=await r.text();
  if(v===null){v=n}else if(v!==n){location.reload()}
}catch(_){}},500)})();
</script>`

const server = Bun.serve({
  port: DEV_PORT,
  async fetch(request) {
    const url = new URL(request.url)

    // Live-reload version check
    if (url.pathname === '/.build-id') {
      return new Response(String(buildVersion), {
        headers: { 'Cache-Control': 'no-store' },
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
