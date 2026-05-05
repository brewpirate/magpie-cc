import { watch } from 'node:fs'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')
const distDir = resolve(rootDir, 'dist')
const DEV_PORT = 5173
const API_ORIGIN = 'http://127.0.0.1:8765'

let buildVersion = 0
let buildPending = false
let lastBuildErrors = ''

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
      lastBuildErrors = ''
      buildVersion++
      console.log(`[dev] Built (v${buildVersion})`)
    } else {
      lastBuildErrors = stderrText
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
// watch(resolve(rootDir, 'tailwind.config.ts'), () => debouncedBuild())

const DEV_RELOAD_SCRIPT = `<script>
!(function(){
  let buildId=null;
  const overlay=document.createElement('div');
  overlay.id='__dev_error_overlay__';
  Object.assign(overlay.style,{
    display:'none',position:'fixed',inset:'0',zIndex:'99999',
    background:'rgba(10,0,0,0.92)',color:'#ff6b6b',
    fontFamily:'monospace',fontSize:'13px',
    padding:'24px',overflowY:'auto',whiteSpace:'pre-wrap',
  });
  document.body.appendChild(overlay);
  setInterval(async()=>{
    try{
      const[idRes,statusRes]=await Promise.all([
        fetch('/.build-id',{cache:'no-store'}),
        fetch('/.build-status',{cache:'no-store'}),
      ]);
      const newId=await idRes.text();
      const status=await statusRes.json();
      if(status.success){
        overlay.style.display='none';
        if(buildId!==null&&buildId!==newId)location.reload();
      }else{
        overlay.style.display='block';
        overlay.textContent='[Build Error]\\n\\n'+status.errors;
      }
      buildId=newId;
    }catch(_){}
  },500);
})();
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

    // Build error status for the browser overlay
    if (url.pathname === '/.build-status') {
      return new Response(
        JSON.stringify({
          success: lastBuildErrors === '',
          errors: lastBuildErrors,
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        },
      )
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
