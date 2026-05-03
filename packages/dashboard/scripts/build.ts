import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')

// Generate route tree first
const generateProc = Bun.spawn([process.execPath, 'x', 'tsr', 'generate'], {
  cwd: rootDir,
  stdout: 'inherit',
  stderr: 'inherit',
})
await generateProc.exited
if (generateProc.exitCode !== 0) process.exit(generateProc.exitCode ?? 1)

// Production build
const buildProc = Bun.spawn([process.execPath, 'scripts/build-once.ts'], {
  cwd: rootDir,
  env: { ...process.env, NODE_ENV: 'production' },
  stdout: 'inherit',
  stderr: 'inherit',
})
await buildProc.exited
process.exit(buildProc.exitCode ?? 0)
