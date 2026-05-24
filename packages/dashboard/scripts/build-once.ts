import { cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import tailwindPlugin from 'bun-plugin-tailwind'

const rootDir = resolve(import.meta.dir, '..')
const isProduction = process.env.NODE_ENV === 'production'

const result: Awaited<ReturnType<typeof Bun.build>> = await Bun.build({
  entrypoints: [resolve(rootDir, 'index.html')],
  outdir: resolve(rootDir, 'dist'),
  plugins: [tailwindPlugin],
  minify: isProduction,
  target: 'browser',
  define: {
    'process.env.NODE_ENV': isProduction ? '"production"' : '"development"',
  },
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

await cp(resolve(rootDir, 'public'), resolve(rootDir, 'dist'), {
  recursive: true,
  force: true,
})
